package handler

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"infinite-canvas/backend/internal/auth"
	"infinite-canvas/backend/internal/database"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/repository"
	"infinite-canvas/backend/internal/service"
	"infinite-canvas/backend/internal/workbench"

	"github.com/gin-gonic/gin"
)

func TestToolboxWorkflowHTTPUsesPublishedContract(t *testing.T) {
	f := newCommunityHTTPFixture(t, "")
	call := func(who, method, path string, body any, status int, out any) {
		t.Helper()
		communityHTTPData(t, f.request(t, method, "/api"+path, body, who, nil), status, out)
	}
	tool := model.WorkbenchTool{ID: "native-scene", Kind: "image", Name: "场景基准", Enabled: true, GuideJSON: "{}", CapabilityJSON: `{"inputContract":{"promptRequired":true,"slots":[{"key":"main","name":"参考图","mediaTypes":["image"],"minCount":1,"maxCount":1,"required":true}]}}`}
	if err := f.db.Create(&tool).Error; err != nil {
		t.Fatal(err)
	}
	for _, p := range []model.WorkbenchPreset{
		{ID: "live", ToolID: tool.ID, Name: "标准", Enabled: true, PromptTemplate: "以参考图固定场景。", DefaultParamsJSON: "{}"},
		{ID: "draft", ToolID: tool.ID, Name: "草稿", Enabled: false, PromptTemplate: "未发布", DefaultParamsJSON: "{}"},
	} {
		if err := f.db.Create(&p).Error; err != nil {
			t.Fatal(err)
		}
	}
	path := "/workbench/tools/native-scene/workflow?kind=image"
	call("", "GET", path, nil, 401, nil)
	call("admin", "PATCH", "/admin/settings/features", gin.H{"imageWorkbenchEnabled": false}, 200, nil)
	call("viewer", "GET", path, nil, 403, nil)
	call("admin", "PATCH", "/admin/settings/features", gin.H{"imageWorkbenchEnabled": true, "videoWorkbenchEnabled": true}, 200, nil)
	var result workbench.WorkflowToolView
	call("viewer", "GET", path, nil, 200, &result)
	if result.ID != tool.ID || len(result.Presets) != 1 || result.Presets[0].ID != "live" || len(result.InputContract.Slots) != 1 || result.InputContract.Slots[0].MinCount != 1 {
		t.Fatalf("unexpected workflow: %+v", result)
	}
	call("viewer", "GET", "/workbench/tools/native-scene/workflow?kind=video", nil, 404, nil)
	if err := f.db.Model(&tool).Update("enabled", false).Error; err != nil {
		t.Fatal(err)
	}
	call("viewer", "GET", path, nil, 404, nil)
}

func TestWorkbenchTemplateReferenceHTTPReturnsSelectedMetadata(t *testing.T) {
	f := newCommunityHTTPFixture(t, "../app/testdata/rotation-90.mp4")
	if err := f.db.Save(&model.SystemSetting{Key: "feature_availability", ValueJSON: `{"videoWorkbenchEnabled":true}`}).Error; err != nil {
		t.Fatal(err)
	}
	if err := f.db.Model(&model.Resource{}).Where("id = ?", "fixture-video").Update("user_id", workbench.CatalogOwner).Error; err != nil {
		t.Fatal(err)
	}
	guide := `{"videoTemplate":{"slug":"selected","clips":[{"id":"other","resourceId":"unused"},{"id":"vertical","resourceId":"fixture-video","width":720,"height":1280,"durationMs":9130}]}}`
	tool := model.WorkbenchTool{ID: "selected-template", Name: "参照片", Kind: workbench.KindVideo, CreatedBy: workbench.CatalogOwner, Enabled: true, GuideJSON: guide}
	if err := f.db.Create(&tool).Error; err != nil {
		t.Fatal(err)
	}
	path := "/api/workbench/tools/selected-template/template-reference?clip=vertical"
	var result struct {
		ResourceID string `json:"resourceId"`
		Width      int    `json:"width"`
		Height     int    `json:"height"`
		DurationMs int64  `json:"durationMs"`
	}
	communityHTTPData(t, f.request(t, http.MethodPost, path, nil, "viewer", nil), http.StatusOK, &result)
	if result.ResourceID == "fixture-video" || result.Width != 720 || result.Height != 1280 || result.DurationMs != 9130 {
		t.Fatalf("template reference returned %+v", result)
	}
	if _, err := repository.New(f.db).ResourceForUser("community-viewer", result.ResourceID); err != nil {
		t.Fatal(err)
	}
}

func TestWorkbenchAPIRoutesEnforceSessionFeatureAndTaskOwnership(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db, err := database.Open(database.Config{Driver: "sqlite", DSN: ":memory:"})
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = sqlDB.Close() })
	if err := database.MigrateSchema(db); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	for _, record := range []any{
		&model.User{ID: "workbench-user", Username: "workbench-user", Role: model.UserRoleUser, Status: model.UserStatusActive},
		&model.AuthSession{ID: "workbench-session", UserID: "workbench-user", TokenHash: auth.HashToken("test-token"), ExpiresAt: now.Add(time.Hour)},
		&model.Task{ID: "workbench-user-task", UserID: "workbench-user", Type: "canvas_image", WorkbenchKind: model.WorkbenchKindImage, Status: model.TaskStatusQueued, Prompt: "own task", CreatedAt: now},
		&model.Task{ID: "foreign-workbench-task", UserID: "other-user", Type: "canvas_image", WorkbenchKind: model.WorkbenchKindImage, Status: model.TaskStatusQueued, Prompt: "foreign task", CreatedAt: now.Add(time.Second)},
	} {
		if err := db.Create(record).Error; err != nil {
			t.Fatal(err)
		}
	}
	svc := service.New(repository.New(db), t.TempDir())
	router := gin.New()
	RegisterCanvasAPI(router.Group("/api"), svc)
	request := func(path string, authenticated bool) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		if authenticated {
			req.AddCookie(&http.Cookie{Name: service.SessionCookieName, Value: "workbench-session.test-token"})
		}
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, req)
		return recorder
	}

	if response := request("/api/workbench/tools?kind=image", false); response.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous tool request while disabled: %d %s", response.Code, response.Body.String())
	}
	if response := request("/api/workbench/tools?kind=image", true); response.Code != http.StatusForbidden {
		t.Fatalf("disabled image workbench: %d %s", response.Code, response.Body.String())
	}
	if response := request("/api/workbench/tasks?kind=image", true); response.Code != http.StatusOK || !strings.Contains(response.Body.String(), "workbench-user-task") || strings.Contains(response.Body.String(), "foreign-workbench-task") {
		t.Fatalf("disabled image workbench must retain only owned history: %d %s", response.Code, response.Body.String())
	}
	if response := request("/api/admin/workbench/tools", false); response.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous admin request: %d %s", response.Code, response.Body.String())
	}
	if response := request("/api/admin/workbench/tools", true); response.Code != http.StatusForbidden {
		t.Fatalf("regular user admin request: %d %s", response.Code, response.Body.String())
	}

	if err := db.Create(&model.SystemSetting{Key: "feature_availability", ValueJSON: `{"imageWorkbenchEnabled":true}`}).Error; err != nil {
		t.Fatal(err)
	}
	response := request("/api/workbench/tasks?kind=image", true)
	if response.Code != http.StatusOK {
		t.Fatalf("enabled workbench task list: %d %s", response.Code, response.Body.String())
	}
	var payload struct {
		Data []struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if len(payload.Data) != 1 || payload.Data[0].ID != "workbench-user-task" {
		t.Fatalf("workbench task list crossed user boundary: %#v", payload.Data)
	}
}
