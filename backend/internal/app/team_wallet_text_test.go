package app

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"gorm.io/gorm"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/platform"
)

func newTeamTextTestService(t *testing.T) (*Service, *gorm.DB) {
	t.Helper()
	allowLoopbackProviderTest(t)
	svc, db, _, _ := creationTestService(t)
	t.Setenv("REDIS_URL", "")
	coordinator, err := platform.NewCoordinator("sqlite")
	if err != nil {
		t.Fatal(err)
	}
	svc.coordinator = coordinator
	svc.activeCancels = make(map[string]context.CancelFunc)
	svc.platform = platform.New(svc.repo, coordinator, platformHost{svc: svc})
	if err := svc.EnsureDefaultUserGroup(); err != nil {
		t.Fatal(err)
	}
	for _, item := range []any{
		&model.User{ID: "worker", Username: "worker", Role: model.UserRoleUser, Status: model.UserStatusActive, UserGroup: "worker"},
		&model.UserGroup{ID: "worker-group", Code: "worker", Name: "成员分组", RatioBasisPoints: 5000, AllChannels: true, PointsPerUSD: 7 * CreditScale, PointsPerCNY: CreditScale, ModelOverridesJSON: "[]"},
		&model.CreditAccount{UserID: "worker", AvailableMicrocredits: 1234},
		&model.Team{ID: "team", Name: "文本团队", OwnerUserID: "user", Status: model.TeamActive},
		&model.TeamMembership{ID: "owner-member", TeamID: "team", UserID: "user", Role: model.TeamOwner, Status: model.TeamActive},
		&model.TeamMembership{ID: "worker-member", TeamID: "team", UserID: "worker", Role: model.TeamMember, Status: model.TeamActive},
	} {
		if err := db.Create(item).Error; err != nil {
			t.Fatal(err)
		}
	}
	svc.invalidateUserGroups()
	if _, err := svc.UpdateFeatureAvailability(&model.User{ID: "admin", Role: model.UserRoleAdmin}, FeatureAvailability{TeamsEnabled: true, CreditsEnabled: true, TaskCenterEnabled: true}); err != nil {
		t.Fatal(err)
	}
	if err := svc.repo.OpenTeamWallets("team", "owner-member", true); err != nil {
		t.Fatal(err)
	}
	if err := svc.repo.OpenTeamWallets("team", "worker-member", false); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.repo.TransferTeamCredits("user", "team", "", "fund", 2000, "fund"); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.repo.TransferTeamCredits("user", "team", "worker-member", "allocate", 2000, "allocate"); err != nil {
		t.Fatal(err)
	}
	return svc, db
}

func TestTeamWorkspaceMediaUsesTeamResourcesAndWallet(t *testing.T) {
	s, db := newTeamTextTestService(t)
	imageBody := strings.TrimPrefix(testGeminiReferenceImageDataURL, "data:image/png;base64,")
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"data": []any{map[string]any{"b64_json": imageBody}}})
	}))
	defer upstream.Close()
	key, err := s.encryptSettingSecret("isolated-test-channel")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.ModelChannel{}).Where("id = ?", "channel").Updates(map[string]any{"base_url": upstream.URL, "api_key": key}).Error; err != nil {
		t.Fatal(err)
	}
	for _, entry := range []struct {
		name, mode string
		protocol   model.ChannelInterfaceType
	}{{"image-test", "image", model.ChannelInterfaceOpenAIImage}, {"MiniMax-H3", "video", model.ChannelInterfaceMiniMaxVideo}} {
		profile := DefaultModelCapabilityConfigForModel(string(entry.protocol), entry.name)
		if entry.mode == "image" {
			profile.Image.Size = ImageSizeConfig{Parameter: "size", Values: []string{"1024x1024"}, Default: "1024x1024", DefaultTier: "1k", Presets: []ImageSizePreset{{Tier: "1k", Ratio: "1:1", Size: "1024x1024", Width: 1024, Height: 1024}}}
		}
		if entry.mode == "video" {
			profile.Video.Operations = []string{"text_to_video", "image_to_video"}
			profile.Video.References.MaxImages = 2
		}
		for _, row := range []any{
			&model.ChannelModel{ID: entry.mode, ChannelID: "channel", ModelKey: entry.name, Capability: entry.mode, Protocol: entry.protocol, Enabled: true, CapabilityConfigJSON: mustEncodeModelCapabilityConfig(t, profile)},
			&model.ChannelModelPriceTier{ID: entry.mode + "-price", ChannelModelID: entry.mode, SelectorKey: "{}", SelectorJSON: "{}", BillingMode: "fixed_request", UnitPriceMicrocredits: 200, PriceConfigured: true, Enabled: true},
		} {
			if err := db.Create(row).Error; err != nil {
				t.Fatal(err)
			}
		}
	}
	quoteAndSubmit := func(req CreateTaskRequest) *model.Task {
		t.Helper()
		quote, err := s.TeamWorkspaceTask("worker", "team", req, true)
		if err != nil {
			t.Fatal(err)
		}
		cap := quote.(map[string]int64)["maxChargeMicrocredits"]
		if cap != 100 {
			t.Fatalf("team member price %d", cap)
		}
		req.MaxChargeMicrocredits = &cap
		out, err := s.TeamWorkspaceTask("worker", "team", req, false)
		if err != nil {
			t.Fatal(err)
		}
		task := out.(*model.Task)
		bill, err := s.repo.BillingOrder(task.BillingOrderID)
		if err != nil || bill.BillingAccountID != model.TeamMemberCreditAccountID("worker-member") || bill.Scene != "team_"+bill.Capability {
			t.Fatal("unexpected billing account or scene", err)
		}
		return task
	}
	image := CreateTaskRequest{Type: "canvas_image", Operation: "image", Prompt: "湖畔", IdempotencyKey: "team-image", Input: map[string]any{"mode": "image", "config": map[string]any{"channelId": "channel", "model": "image-test", "size": "1024x1024", "count": "1"}}}
	imageTask := quoteAndSubmit(image)
	claimed, err := s.repo.ClaimNextTask("image-worker", time.Minute)
	if err != nil || claimed == nil || claimed.ID != imageTask.ID {
		t.Fatal("image task not queued", err)
	}
	if err := s.taskWorker().processClaimedTask(claimed, nil); err != nil {
		t.Fatal(err)
	}
	saved, err := s.repo.TaskForUser(model.TeamContentKey("team"), imageTask.ID)
	if err != nil || saved.Status != model.TaskStatusSucceeded {
		t.Fatalf("team image outcome %+v %v", saved, err)
	}
	var resource model.Resource
	if err := db.First(&resource, "user_id = ? AND kind = ? AND status = ?", model.TeamContentKey("team"), "image", model.ResourceStatusReady).Error; err != nil {
		t.Fatal(err)
	}
	video := CreateTaskRequest{Type: "canvas_video", Operation: "image_to_video", Prompt: "湖面泛起涟漪", IdempotencyKey: "team-video", Input: map[string]any{"mode": "video", "config": map[string]any{"channelId": "channel", "model": "MiniMax-H3", "videoSeconds": "6"}, "referenceImages": []any{map[string]any{"storageKey": "resource:" + resource.ID}}}}
	task := quoteAndSubmit(video)
	if task.UserID != model.TeamContentKey("team") {
		t.Fatal("video outside workspace")
	}
	if err := db.Create(&model.Resource{ID: "personal-image", UserID: "worker", Kind: "image", Status: model.ResourceStatusReady}).Error; err != nil {
		t.Fatal(err)
	}
	video.Input["referenceImages"] = []any{map[string]any{"storageKey": "resource:personal-image"}}
	if _, err := s.TeamWorkspaceTask("worker", "team", video, true); err == nil {
		t.Fatal("personal resource accepted as a team reference")
	}
	personal, err := s.repo.CreditAccount("worker")
	if err != nil || personal.AvailableMicrocredits != 1234 || personal.ReservedMicrocredits != 0 {
		t.Fatal("personal wallet changed", err)
	}
}

func TestTeamWorkspaceTaskQuoteExecutionAndReplay(t *testing.T) {
	svc, db := newTeamTextTestService(t)
	var calls atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"镜头一。"}}],"usage":{"prompt_tokens":4,"completion_tokens":3}}`))
	}))
	defer upstream.Close()
	key, err := svc.encryptSettingSecret(newID())
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.ModelChannel{}).Where("id = ?", "channel").Updates(map[string]any{"base_url": upstream.URL, "api_key": key}).Error; err != nil {
		t.Fatal(err)
	}
	req := creationTextRequest()
	req.Operation = "text"
	req.Input["textOptions"] = map[string]any{"stream": false}
	req.IdempotencyKey = "message-one"
	quote, err := svc.TeamWorkspaceTask("worker", "team", req, true)
	if err != nil {
		t.Fatal(err)
	}
	cap := quote.(map[string]int64)["maxChargeMicrocredits"]
	if cap != 50 {
		t.Fatalf("actor price = %d", cap)
	}
	if _, err := svc.TeamWorkspaceTask("worker", "team", req, false); err == nil {
		t.Fatal("missing confirmation accepted")
	}
	lower := cap - 1
	req.MaxChargeMicrocredits = &lower
	if _, err := svc.TeamWorkspaceTask("worker", "team", req, false); err == nil {
		t.Fatal("insufficient cap accepted")
	}
	req.MaxChargeMicrocredits = &cap
	result, err := svc.TeamWorkspaceTask("worker", "team", req, false)
	if err != nil {
		t.Fatal(err)
	}
	task := result.(*model.Task)
	claimed, err := svc.repo.ClaimNextTask("worker-1", time.Minute)
	if err != nil || claimed == nil || claimed.ID != task.ID {
		t.Fatal("team task not queued", err)
	}
	if err := svc.taskWorker().processClaimedTask(claimed, nil); err != nil {
		t.Fatal(err)
	}
	saved, err := svc.repo.TaskForUser(model.TeamContentKey("team"), task.ID)
	if err != nil {
		t.Fatal(err)
	}
	var bound struct {
		AssetID string `json:"assetId"`
	}
	if err := json.Unmarshal([]byte(saved.ResultJSON), &bound); err != nil || bound.AssetID != generationMediaAssetID(task.ID, 0) {
		t.Fatal("missing task result binding", err)
	}
	output, err := svc.repo.AssetForUser(model.TeamContentKey("team"), bound.AssetID)
	if err != nil || !strings.Contains(output.PayloadJSON, "镜头一。") {
		t.Fatal("missing workspace output", err)
	}
	order, err := svc.repo.BillingOrder(task.BillingOrderID)
	if err != nil || order.Status != model.BillingStatusSettled || order.UserID != "worker" || order.BillingAccountID != model.TeamMemberCreditAccountID("worker-member") {
		t.Fatalf("order: %+v, %v", order, err)
	}
	personal, err := svc.repo.CreditAccount("worker")
	if err != nil || personal.AvailableMicrocredits != 1234 || personal.ReservedMicrocredits != 0 {
		t.Fatal("personal balance changed", err)
	}
	account, err := svc.repo.CreditAccountByID(order.BillingAccountID)
	if err != nil || account.AvailableMicrocredits != 1950 || account.ReservedMicrocredits != 0 {
		t.Fatal("wrong team balance", err)
	}
	replayed, err := svc.TeamWorkspaceTask("worker", "team", req, false)
	if err != nil || replayed.(*model.Task).ID != task.ID || calls.Load() != 1 {
		t.Fatal("duplicate submission", err)
	}
	req.Prompt = "different"
	if _, err := svc.TeamWorkspaceTask("worker", "team", req, false); err == nil {
		t.Fatal("idempotent request changed")
	}
}
