package app

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os/exec"
	"strings"
	"testing"
	"time"

	"infinite-canvas/backend/internal/model"
)

const directorOpeningPlan = `{"schemaVersion":2,"sceneTemplateId":"subway-platform-v1","fps":24,"actors":[{"id":"lead","name":"小雨"}],"actions":[],"segments":[{"id":"opening","targetIds":["lead"],"move":"fixed","framing":"half","range":[0,48],"transitionIn":"cut"}],"warnings":[]}`

func TestDirectorTaskQuoteDeliveryAndRefund(t *testing.T) {
	t.Setenv("CANVAS_ALLOWED_PRIVATE_UPSTREAM_HOSTS", "127.0.0.1")
	s, db := newTeamTextTestService(t)
	reply := directorOpeningPlan
	calls := 0
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		var body struct {
			Model    string
			Messages []struct{ Role, Content string }
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Model != "text-test" || !strings.Contains(r.URL.Path, "chat/completions") {
			t.Errorf("unexpected text request: %v", err)
		}
		visible := false
		for _, msg := range body.Messages {
			visible = visible || strings.Contains(msg.Content, "sceneTemplateId")
		}
		if !visible {
			t.Error("director instructions missing from actual model input")
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": map[string]string{"role": "assistant", "content": reply}}}, "usage": map[string]any{"prompt_tokens": 10, "completion_tokens": 50}})
	}))
	defer upstream.Close()
	key, err := s.encryptSettingSecret("director-test-only")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.ModelChannel{}).Where("id = ?", "channel").Updates(map[string]any{"base_url": upstream.URL + "/v1", "api_key": key}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.CanvasProject{ID: "director-canvas", UserID: "user", PayloadJSON: `{"nodes":[],"previsScenes":[]}`}).Error; err != nil {
		t.Fatal(err)
	}
	req := CreateTaskRequest{Type: "canvas_text", Operation: directorCreate, ProjectID: "director-canvas", Prompt: "小雨站在站台", Model: "text-test", Input: map[string]any{"mode": "text", "protocol": "previs-v2", "actors": []any{map[string]any{"id": "lead", "name": "小雨"}}, "config": map[string]any{"channelId": "channel", "model": "text-test"}}}
	if _, err := s.QuoteDirectorTask("other", req); err == nil {
		t.Fatal("foreign canvas accepted")
	}
	quote, err := s.QuoteDirectorTask("user", req)
	if err != nil || quote.AmountMicrocredits != 100 {
		t.Fatalf("unexpected quote: %+v %v", quote, err)
	}
	var count int64
	db.Model(&model.Task{}).Count(&count)
	if count != 0 || calls != 0 {
		t.Fatal("quotation created a task or called provider")
	}
	maximum := int64(99)
	req.MaxChargeMicrocredits = &maximum
	if _, err := s.CreateTask("user", req); err == nil {
		t.Fatal("underquoted director task admitted")
	}
	maximum = quote.AmountMicrocredits
	for _, valid := range []bool{true, false} {
		if !valid {
			reply = strings.Replace(directorOpeningPlan, `"targetIds":["lead"]`, `"targetIds":["missing"]`, 1)
		}
		task, err := s.CreateTask("user", req)
		if err != nil {
			t.Fatal(err)
		}
		claimed, err := s.repo.ClaimNextTask("director-test", time.Minute)
		if err != nil || claimed == nil || claimed.ID != task.ID {
			t.Fatalf("claim: %v", err)
		}
		runErr := s.taskWorker().processClaimedTask(claimed, nil)
		current, err := s.repo.Task(task.ID)
		if err != nil {
			t.Fatal(err)
		}
		bill, err := s.repo.BillingOrder(task.BillingOrderID)
		if err != nil {
			t.Fatal(err)
		}
		if !bill.ChargeLimitSet || bill.ChargeLimitMicrocredits != maximum {
			t.Fatal("confirmed price cap missing")
		}
		if valid {
			var result struct {
				SceneID string
				Plan    json.RawMessage
				Text    string
			}
			if runErr != nil || current.Status != model.TaskStatusSucceeded || bill.Status != model.BillingStatusSettled {
				t.Fatalf("delivery: %s / %s: %v", current.Status, bill.Status, runErr)
			}
			if err := json.Unmarshal([]byte(current.ResultJSON), &result); err != nil || result.SceneID == "" || len(result.Plan) == 0 || result.Text != "" {
				t.Fatalf("invalid director receipt %v", err)
			}
		} else if runErr == nil || current.Status != model.TaskStatusFailed || bill.Status != model.BillingStatusRefunded {
			t.Fatalf("invalid plan did not refund: %s / %s: %v", current.Status, bill.Status, runErr)
		}
	}
	if calls != 2 {
		t.Fatalf("expected two model calls, got %d", calls)
	}
	req.Input["protocol"] = "legacy"
	if _, err := s.QuoteDirectorTask("user", req); err == nil {
		t.Fatal("unsupported director protocol admitted")
	}
}

func TestDirectorPlanUsesSavedSceneAndValidatesEditRevision(t *testing.T) {
	s, db, _, _ := creationTestService(t)
	// Produce the same saved scene the browser creates from a real plan, including its shot and camera IDs.
	compiled := exec.Command("node", "-e", `const {compileDirectorOutput}=require("../director/validator.cjs");process.stdout.write(JSON.stringify(compileDirectorOutput(JSON.parse(require("fs").readFileSync(0,"utf8")))));`)
	compiled.Stdin = strings.NewReader(`{"protocol":"previs-v2","sceneId":"stage","value":` + directorOpeningPlan + `}`)
	output, err := compiled.Output()
	if err != nil {
		t.Fatal(err)
	}
	var scene map[string]any
	if err := json.Unmarshal(output, &scene); err != nil {
		t.Fatal(err)
	}
	rev := scene["previs"].(map[string]any)["revision"].(float64)
	canvas, err := json.Marshal(map[string]any{"nodes": []any{map[string]any{"id": "node", "metadata": map[string]any{"previsSceneId": "stage"}}, map[string]any{"id": "script", "type": "text", "metadata": map[string]any{"content": "女主在站台等候"}}}, "connections": []any{map[string]any{"fromNodeId": "script", "toNodeId": "node"}}, "previsScenes": []any{map[string]any{"id": "stage", "director": scene}}})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.CanvasProject{ID: "canvas", UserID: "user", PayloadJSON: string(canvas)}).Error; err != nil {
		t.Fatal(err)
	}
	req := CreateTaskRequest{Type: "canvas_text", Operation: directorPlan, ProjectID: "canvas", Prompt: "改成全景", Input: map[string]any{"mode": "text", "protocol": "previs-v2-edit", "directorSceneId": "stage", "directorNodeId": "node", "directorSnapshot": scene, "config": map[string]any{"channelId": "channel", "model": "text-test"}}}
	prepared, err := s.prepareDirectorTask("user", req, req.Input)
	if err != nil {
		t.Fatal(err)
	}
	cfg := prepared["config"].(map[string]any)
	if !strings.Contains(stringField(cfg, "systemPrompt"), "女主在站台等候") {
		t.Fatal("connected source text missing")
	}
	spec := prepared["director"].(directorTaskSpec)
	edit := fmt.Sprintf(`{"schemaVersion":2,"kind":"previsEdit","baseRevision":%d,"intents":[{"op":"setCameraIntent","segmentId":"opening","framing":"wide"}],"warnings":[]}`, int(rev))
	task := model.Task{Operation: directorPlan, ProjectID: req.ProjectID, UserID: "user"}
	result, err := s.directorResult(t.Context(), task, &spec, map[string]any{"text": edit})
	if err != nil || result["sceneId"] != "stage" || result["edit"] == nil || result["plan"] != nil {
		t.Fatalf("valid edit: %v", err)
	}
	wrongRevision := strings.Replace(edit, fmt.Sprintf(`"baseRevision":%d`, int(rev)), fmt.Sprintf(`"baseRevision":%d`, int(rev)+1), 1)
	if _, err := s.directorResult(t.Context(), task, &spec, map[string]any{"text": wrongRevision}); err == nil {
		t.Fatal("stale model edit accepted")
	}
	changed := bytes.Replace(canvas, []byte(`"title":"站台预演"`), []byte(`"title":"新布景"`), 1)
	if bytes.Equal(changed, canvas) {
		t.Fatal("fixture scene title not found")
	}
	if err := db.Model(&model.CanvasProject{}).Where("id = ?", "canvas").Update("payload_json", string(changed)).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := s.directorResult(t.Context(), task, &spec, map[string]any{"text": edit}); err == nil {
		t.Fatal("edit delivered after scene changed")
	}
}
