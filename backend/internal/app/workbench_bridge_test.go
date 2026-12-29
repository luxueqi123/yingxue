package app

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"
	"testing"

	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/repository"
	"infinite-canvas/backend/internal/workbench"
)

func TestWorkbenchCatalogCoversRequireOriginalReadyPublicObject(t *testing.T) {
	svc, db, _, _ := newAdminStorageDeleteTestService(t)
	gate := workbenchAdminGate{svc: svc}
	key := "creator-materials/v1/aa/" + strings.Repeat("a", 64) + ".jpg"
	url := "https://img.tianyayingxue.cn/" + key
	var ids []string
	for _, state := range []string{"valid", "private", "pending", "deleted", "alias", "moved", "size", "url", "shard", "type", "unrequested"} {
		r := model.Resource{
			ID: state, ObjectID: "object-" + state, UserID: workbench.CatalogOwner, Status: model.ResourceStatusReady,
			Kind: "image", Provider: "s3", StorageSettingID: "storage", Endpoint: "https://storage.example", Bucket: "public",
			ObjectKey: key, PublicURL: url, Size: 128,
		}
		o := model.ResourceObject{
			ID: r.ObjectID, ResourceID: r.ID, Status: "ready", Kind: r.Kind, Provider: r.Provider,
			StorageSettingID: r.StorageSettingID, Endpoint: r.Endpoint, Bucket: r.Bucket, ObjectKey: r.ObjectKey, Size: r.Size,
		}
		switch state {
		case "private":
			r.UserID = "personal"
		case "pending":
			r.Status = "pending"
		case "deleted":
			o.Status = "deleting"
		case "alias":
			o.ResourceID = "another"
		case "moved":
			o.StorageSettingID = "replaced"
		case "size":
			o.Size++
		case "url":
			r.PublicURL = "https://img.tianyayingxue.cn.example/" + key
		case "shard":
			r.ObjectKey = strings.Replace(key, "/aa/", "/bb/", 1)
			o.ObjectKey, r.PublicURL = r.ObjectKey, "https://img.tianyayingxue.cn/"+r.ObjectKey
		case "type":
			r.Kind, o.Kind = "video", "video"
		}
		if err := db.Create(&o).Error; err != nil {
			t.Fatal(err)
		}
		if err := db.Create(&r).Error; err != nil {
			t.Fatal(err)
		}
		if state != "unrequested" {
			ids = append(ids, r.ID)
		}
	}
	links, err := gate.WorkbenchCatalogCovers(ids)
	if err != nil || len(links) != 1 || links["valid"] != url {
		t.Fatalf("unexpected public links %v, err %v", links, err)
	}
	// A newly imported catalog image may not have an object record yet.
	imported := model.Resource{ID: "imported", UserID: workbench.CatalogOwner, Status: model.ResourceStatusReady, Kind: "image", PublicURL: url}
	if err := db.Create(&imported).Error; err != nil {
		t.Fatal(err)
	}
	if links, err := gate.WorkbenchCatalogCovers([]string{imported.ID}); err != nil || len(links) != 0 {
		t.Fatalf("unlinked resource passed batch verification %v, err %v", links, err)
	}
	if link, err := gate.WorkbenchResourceAccess(imported.ID); err != nil || link != url {
		t.Fatalf("new import lost existing public URL %q, err %v", link, err)
	}
	tool := model.WorkbenchTool{ID: "public-cover", Name: "Public cover", Kind: workbench.KindImage, Enabled: true, CoverResourceID: "valid"}
	if err := db.Create(&tool).Error; err != nil {
		t.Fatal(err)
	}
	domain := svc.workbenchDomain()
	cards, err := domain.Showcase(workbench.KindImage, false)
	if err != nil || len(cards) != 1 || cards[0].CoverURL != url {
		t.Fatalf("unexpected showcase %+v, err %v", cards, err)
	}
	rows, err := domain.PublicTools(workbench.KindImage, tool.ID)
	if err != nil || len(rows) != 1 || rows[0].CoverURL != url {
		t.Fatalf("unexpected tools %+v, err %v", rows, err)
	}
	if err := db.Model(&model.ResourceObject{}).Where("id = ?", "object-valid").Update("status", "deleting").Error; err != nil {
		t.Fatal(err)
	}
	if _, err := domain.Showcase(workbench.KindImage, false); err == nil {
		t.Fatal("showcase reused a cover after its object was removed")
	}
	if _, err := domain.PublicTools(workbench.KindImage, tool.ID); err == nil {
		t.Fatal("workbench reused a cover after its object was removed")
	}
}

func TestWorkbenchImportedMaterialRoundTrip(t *testing.T) {
	svc, db, _, admin := newAdminStorageDeleteTestService(t)
	viewer := &model.User{ID: "catalog-viewer", Username: "catalog-viewer", Status: model.UserStatusActive, Role: model.UserRoleUser}
	if err := db.Create(viewer).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Save(&model.SystemSetting{Key: featureAvailabilitySettingKey, ValueJSON: `{"videoWorkbenchEnabled":true}`}).Error; err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile("testdata/rotation-90.mp4")
	if err != nil {
		t.Fatal(err)
	}
	source, err := svc.UploadResourceFile(admin.ID, "reference.mp4", int64(len(raw)), "video", 0, 0, 1000, bytes.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	guide, err := json.Marshal(map[string]workbench.ResultExample{"resultExample": {VideoResourceID: source.ID}})
	if err != nil {
		t.Fatal(err)
	}
	tool, err := svc.CreateWorkbenchTool(admin, WorkbenchToolInput{Kind: WorkbenchKindVideo, Name: "已发布的参考视频", CategoryID: "ecommerce", Enabled: true, Guide: guide})
	if err != nil {
		t.Fatal(err)
	}
	reference, err := svc.UseVideoTemplateReference(t.Context(), viewer.ID, tool.ID, "")
	if err != nil || reference.ResourceID == source.ID || reference.DurationMs != source.DurationMs || reference.Width != source.Width || reference.Height != source.Height {
		t.Fatalf("选用模板返回的原片信息为 %+v，错误为 %v", reference, err)
	}
	if err := db.Model(&model.Resource{}).Where("id = ?", reference.ResourceID).Updates(map[string]any{"width": 0, "height": 0, "duration_ms": 0}).Error; err != nil {
		t.Fatal(err)
	}
	again, err := svc.UseVideoTemplateReference(t.Context(), viewer.ID, tool.ID, "")
	if err != nil || *again != *reference {
		t.Fatalf("重复选用返回 %+v，期望 %+v，错误为 %v", again, reference, err)
	}
	resource, body, err := svc.OpenResource(viewer.ID, reference.ResourceID)
	if err != nil {
		t.Fatal(err)
	}
	defer body.Close()
	content, err := io.ReadAll(body)
	if err != nil || !bytes.Equal(content, raw) || resource.DurationMs != source.DurationMs {
		t.Fatalf("参考视频读回与原文件不一致，时长 %d，错误为 %v", resource.DurationMs, err)
	}
	if err := svc.SetWorkbenchToolEnabled(admin, tool.ID, false); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UseVideoTemplateReference(t.Context(), viewer.ID, tool.ID, ""); err == nil {
		t.Fatal("已下架的模板仍允许选用")
	}
}

func TestPublishedVideoTemplateSelectsOriginalClip(t *testing.T) {
	svc, db, _, admin := newAdminStorageDeleteTestService(t)
	viewer := &model.User{ID: "clip-viewer", Username: "clip-viewer", Role: model.UserRoleUser, Status: model.UserStatusActive}
	if err := db.Create(viewer).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Save(&model.SystemSetting{Key: featureAvailabilitySettingKey, ValueJSON: `{"videoWorkbenchEnabled":true}`}).Error; err != nil {
		t.Fatal(err)
	}
	first, err := os.ReadFile("testdata/rotation-90.mp4")
	if err != nil {
		t.Fatal(err)
	}
	second := append(bytes.Clone(first), 0, 0, 0, 8, 'f', 'r', 'e', 'e')
	lib := workbench.TemplateLibrary{Slug: "two-clips", Categories: []string{"dance"}}
	for i, original := range [][]byte{first, second} {
		r, err := svc.UploadResourceFile(admin.ID, "clip.mp4", int64(len(original)), "video", 32, 32, 1000, bytes.NewReader(original))
		if err != nil {
			t.Fatal(err)
		}
		if err := db.Model(&model.Resource{}).Where("id = ?", r.ID).Update("user_id", workbench.CatalogOwner).Error; err != nil {
			t.Fatal(err)
		}
		lib.Clips = append(lib.Clips, workbench.TemplateClip{ID: []string{"opening", "ending"}[i], ResourceID: r.ID, VideoURL: "/public/" + r.ID, CoverURL: "/public/cover",
			Width: []int{1080, 1280}[i], Height: []int{1920, 720}[i], DurationMs: []int64{5062, 9130}[i]})
	}
	guide, err := json.Marshal(map[string]any{"videoTemplate": lib, "resultExample": workbench.ResultExample{VideoResourceID: lib.Clips[0].ResourceID}})
	if err != nil {
		t.Fatal(err)
	}
	place := workbench.ReferenceSlot{Key: "source-place", Name: "背景图", MediaTypes: []string{"image"}, Required: true, MinCount: 1, MaxCount: 1}
	capability, err := json.Marshal(map[string]any{
		"templateControls": workbench.TemplateControls{
			Modes:   []workbench.TemplateMode{{ID: "background", Slots: []workbench.ReferenceSlot{place}, Instruction: "Replace only the setting."}},
			Options: []workbench.TemplateOption{{ID: "keep-light", Instruction: "Preserve lighting."}},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	item := model.WorkbenchTool{ID: "library-video", Kind: WorkbenchKindVideo, CategoryID: "short-video", Name: "双片段", CreatedBy: workbench.CatalogOwner, CapabilityJSON: string(capability), GuideJSON: string(guide), Enabled: true, Version: 1}
	if err := db.Create(&item).Error; err != nil {
		t.Fatal(err)
	}
	tools, err := svc.WorkbenchShowcase()
	if err != nil || len(tools) != 0 {
		t.Fatalf("toolbox: %d rows, %v", len(tools), err)
	}
	templates, err := svc.WorkbenchShowcaseForSurface("video-templates")
	if err != nil || len(templates) != 1 || templates[0].ClipCount != 2 {
		t.Fatalf("templates: %#v, %v", templates, err)
	}
	choices, err := svc.PublishedVideoTemplateClips(item.ID)
	if err != nil || len(choices.Clips) != 2 || choices.Clips[1].ResourceID != "" || choices.Clips[1].ID != "ending" {
		t.Fatalf("clip listing: %#v, %v", choices, err)
	}
	if _, err := svc.UseVideoTemplateReference(t.Context(), viewer.ID, item.ID, "from-another-group"); err == nil {
		t.Fatal("unpublished clip accepted")
	}
	opening, err := svc.UseVideoTemplateReference(t.Context(), viewer.ID, item.ID, "")
	if err != nil || opening.Width != 1080 || opening.Height != 1920 || opening.DurationMs != 5062 {
		t.Fatalf("default reference: %+v, %v", opening, err)
	}
	ending, err := svc.UseVideoTemplateReference(t.Context(), viewer.ID, item.ID, "ending")
	if err != nil || opening.ResourceID == ending.ResourceID || ending.Width != 1280 || ending.Height != 720 || ending.DurationMs != 9130 {
		t.Fatalf("selected reference: %+v, %v", ending, err)
	}
	id := ending.ResourceID
	resource, reader, err := svc.OpenResource(viewer.ID, id)
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()
	original, err := io.ReadAll(reader)
	if err != nil || !bytes.Equal(original, second) || resource.UserID != viewer.ID {
		t.Fatalf("wrong clip for viewer: %v", err)
	}
	if resource.ObjectID == "" {
		t.Fatal("expected an imported resource object")
	}
	// Simulate an old import with missing facts in both the viewer row and the canonical object.
	for _, target := range []struct {
		table any
		id    string
	}{{&model.Resource{}, id}, {&model.ResourceObject{}, resource.ObjectID}} {
		result := db.Model(target.table).Where("id = ?", target.id).Updates(map[string]any{"width": 0, "height": 0, "duration_ms": 0})
		if result.Error != nil || result.RowsAffected != 1 {
			t.Fatalf("clear facts for %T: rows=%d err=%v", target.table, result.RowsAffected, result.Error)
		}
	}
	again, err := svc.UseVideoTemplateReference(t.Context(), viewer.ID, item.ID, "ending")
	if err != nil || *again != *ending {
		t.Fatalf("reused clip lost its published metadata: %+v, %v", again, err)
	}
	restored, err := svc.repo.ResourceForUser(viewer.ID, id)
	if err != nil || restored.Width != ending.Width || restored.Height != ending.Height || restored.DurationMs != ending.DurationMs {
		t.Fatalf("missing facts were not restored in the viewer's resource row: %+v, %v", restored, err)
	}
	var stored model.Resource
	if err := db.First(&stored, "id = ?", id).Error; err != nil || stored.Width != ending.Width || stored.Height != ending.Height || stored.DurationMs != ending.DurationMs {
		t.Fatalf("stored viewer facts: %+v, %v", stored, err)
	}
	request := workbench.TaskInput{Kind: WorkbenchKindVideo, ToolID: item.ID, Prompt: "Film", Model: "video", LogicalModelID: "logical",
		TemplateSelection: &workbench.TemplateSelection{Mode: "background", Options: []string{"keep-light"}},
		References:        []workbench.TaskReference{{ResourceID: id, Kind: "video", Role: "reference", SlotKey: workbench.TemplateVideoSlot}},
	}
	if _, err := svc.workbenchDomain().ResolveTask(viewer.ID, request); err == nil {
		t.Fatal("background mode accepted a missing place photo")
	}
	photo := model.Resource{ID: "viewer-photo", UserID: viewer.ID, Kind: "image", Status: model.ResourceStatusReady}
	if err := db.Create(&photo).Error; err != nil {
		t.Fatal(err)
	}
	request.References = append(request.References, workbench.TaskReference{ResourceID: photo.ID, Kind: "image", Role: "reference", SlotKey: place.Key})
	resolved, err := svc.workbenchDomain().ResolveTask(viewer.ID, request)
	if err != nil || resolved.Prompt != "Film\n\nReplace only the setting.\nPreserve lighting." {
		t.Fatalf("template selection was not applied to the generation request: %v", err)
	}
	videos, ok := resolved.Input["referenceVideos"].([]map[string]any)
	if !ok || len(videos) != 1 || videos[0]["resourceId"] != ending.ResourceID || videos[0]["durationMs"] != ending.DurationMs {
		t.Fatalf("selected clip metadata missing in generation request: %v", videos)
	}
	request.TemplateSelection.Mode = "unpublished-mode"
	if _, err := svc.workbenchDomain().ResolveTask(viewer.ID, request); err == nil {
		t.Fatal("unpublished replacement mode accepted")
	}
	if err := svc.SetWorkbenchToolEnabled(admin, item.ID, false); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.PublishedVideoTemplateClips(item.ID); err == nil {
		t.Fatal("disabled template still listed its clips")
	}
}

func TestCreatorPurchasePublishedVideoQuoteAndAdmission(t *testing.T) {
	s, db, _, _ := creationTestService(t)
	if err := s.EnsureBuiltinWorkbenchCatalog(); err != nil {
		t.Fatal(err)
	}
	profile := DefaultModelCapabilityConfigForModel(string(model.ChannelInterfaceMiniMaxVideo), "MiniMax-H3")
	profile.Video.Operations = []string{"text_to_video", "image_to_video", "reference_to_video", "audio_to_video"}
	profile.Video.References.MaxImages = 2
	profile.Video.References.MaxTotalVideoDuration = ptr(15)
	profile.Video.References.MaxTotalAudioDuration = ptr(15)
	profile.Video.Resolutions = []string{"480P"}
	profile.Video.DefaultResolution = "480P"
	price := int64(14_400_000)
	for _, row := range []any{
		&model.SystemSetting{Key: featureAvailabilitySettingKey, ValueJSON: `{"videoWorkbenchEnabled":true,"creditsEnabled":true}`},
		&model.ChannelModel{ID: "clip-model", ChannelID: "channel", ModelKey: "MiniMax-H3", Capability: "video", Protocol: model.ChannelInterfaceMiniMaxVideo, Enabled: true, CapabilityConfigJSON: mustEncodeModelCapabilityConfig(t, profile)},
		&model.ChannelModelPriceTier{ID: "clip-ref", ChannelModelID: "clip-model", SelectorKey: "{}", SelectorJSON: "{}", BillingMode: "per_second", UnitPriceMicrocredits: price / 10, PriceConfigured: true, Enabled: true},
		&model.Resource{ID: "product-photo", UserID: "user", Kind: "image", Status: model.ResourceStatusReady},
		&model.Resource{ID: "sample-movie", UserID: "user", Kind: "video", Status: model.ResourceStatusReady, DurationMs: 5062},
	} {
		if err := db.Create(row).Error; err != nil {
			t.Fatal(err)
		}
	}
	catalog, err := s.WorkbenchShowcase()
	if err != nil {
		t.Fatal(err)
	}
	var template workbench.ShowcaseTool
	for _, card := range catalog {
		if card.Kind == "video" && strings.Contains(card.VideoURL, "911241862b984510a78ba0de6be590e2") {
			template = card
			break
		}
	}
	if template.CoverURL == "" || len(template.Presets) != 3 || template.Presets[0].Direction == "" {
		t.Fatalf("template missing: %+v", template)
	}
	input := WorkbenchTaskInput{Kind: "video", ToolID: template.ID, PresetID: template.Presets[0].ID, Prompt: "Rotate the product.", Model: "MiniMax-H3", ChannelID: "channel", References: []workbench.TaskReference{{ResourceID: "product-photo", Kind: "image", Role: "reference", SlotKey: "reference-main"}, {ResourceID: "sample-movie", Kind: "video", Role: "reference", SlotKey: workbench.TemplateVideoSlot}}}
	input.Parameters = map[string]any{"seconds": 10, "ratio": "9:16", "resolution": "480P"}
	quote, err := s.VideoTemplateQuote("user", input)
	if err != nil || quote["amountFen"] != 15 || quote["microcredits"] != price {
		t.Fatalf("quote=%v err=%v", quote, err)
	}
	product, spec, err := s.prepareVideoTemplatePurchase("user", input)
	if err != nil {
		t.Fatal(err)
	}
	order := model.PaymentOrder{ID: "one-clip", UserID: "user", ProductID: template.ID, ProductKind: product.Kind, TemplateTaskID: spec.Task.ID, MerchantOrderNo: "one-clip", IdempotencyKey: "one-clip", ProviderID: "isolated", Status: model.PaymentOrderPending, AmountFen: product.AmountFen, ChargeAmountFen: product.AmountFen, Currency: "CNY", ChargeCurrency: "CNY", CreditsMicrocredits: product.CreditsMicrocredits, PurchaseFingerprint: "one-clip"}
	if _, created, err := s.repo.ReservePurchase(&order, spec); err != nil || !created {
		t.Fatalf("reserve=%v err=%v", created, err)
	}
	for i := 0; i < 2; i++ {
		saved, first, err := s.settleVerifiedPurchase(&order, repository.PaymentEvidence{ProviderTradeNo: "unique-remittance", AmountFen: 15, Currency: "CNY"})
		if err != nil || first != (i == 0) || saved.TemplateCreditReturned {
			t.Fatalf("delivery %d: %+v %v", i, saved, err)
		}
	}
	var task model.Task
	if err := db.First(&task, "id = ?", spec.Task.ID).Error; err != nil || task.Operation != "reference_to_video" || task.BillingOrderID != spec.Billing.ID || !strings.Contains(task.InputJSON, "sample-movie") {
		t.Fatalf("admitted task=%s err=%v", task.Operation, err)
	}
	var admitted struct {
		Config map[string]any `json:"config"`
	}
	if err := json.Unmarshal([]byte(task.InputJSON), &admitted); err != nil {
		t.Fatal(err)
	}
	if fmt.Sprint(admitted.Config["videoSeconds"]) != "10" || admitted.Config["size"] != "9:16" || !strings.EqualFold(fmt.Sprint(admitted.Config["vquality"]), "480P") || spec.Billing.Quantity != 10 || spec.Billing.AmountMicrocredits != price {
		t.Fatalf("paid task parameters or charge differ from quote: config=%v quantity=%d amount=%d", admitted.Config, spec.Billing.Quantity, spec.Billing.AmountMicrocredits)
	}
}

func TestCreateWorkbenchVideoTaskUsesReferenceModeAndPrice(t *testing.T) {
	s, db, _, _ := creationTestService(t)
	profile := DefaultModelCapabilityConfigForModel(string(model.ChannelInterfaceMiniMaxVideo), "MiniMax-H3")
	profile.Video.Operations = []string{"text_to_video", "image_to_video", "reference_to_video", "audio_to_video"}
	profile.Video.References.MaxImages = 2
	totalVideoLimit := 15
	profile.Video.References.MaxTotalVideoDuration = &totalVideoLimit
	profile.Video.References.MaxTotalAudioDuration = ptr(15)
	profile.Video.Resolutions = []string{"480P"}
	profile.Video.DefaultResolution = "480P"
	capabilityJSON, err := json.Marshal(profile)
	if err != nil {
		t.Fatal(err)
	}
	for _, record := range []any{
		&model.SystemSetting{Key: featureAvailabilitySettingKey, ValueJSON: `{"videoWorkbenchEnabled":true}`},
		&model.ChannelModel{ID: "video-model", ChannelID: "channel", ModelKey: "MiniMax-H3", Capability: "video", Protocol: model.ChannelInterfaceMiniMaxVideo, Enabled: true, CapabilityConfigJSON: string(capabilityJSON)},
		&model.ChannelModelPriceTier{ID: "video-text-price", ChannelModelID: "video-model", SelectorKey: `{"operation":"text_to_video"}`, SelectorJSON: `{"operation":"text_to_video"}`, BillingMode: "fixed_request", UnitPriceMicrocredits: 10, PriceConfigured: true, Enabled: true},
		&model.ChannelModelPriceTier{ID: "video-image-price", ChannelModelID: "video-model", SelectorKey: `{"operation":"image_to_video"}`, SelectorJSON: `{"operation":"image_to_video"}`, BillingMode: "fixed_request", UnitPriceMicrocredits: 20, PriceConfigured: true, Enabled: true},
		&model.Resource{ID: "video-image", UserID: "user", Kind: "image", Status: model.ResourceStatusReady},
		&model.Resource{ID: "video-ref-1", UserID: "user", Kind: "video", Status: model.ResourceStatusReady, DurationMs: 8064},
		&model.Resource{ID: "video-ref-2", UserID: "user", Kind: "video", Status: model.ResourceStatusReady, DurationMs: 8064},
		&model.Resource{ID: "audio-ref-1", UserID: "user", Kind: "audio", Status: model.ResourceStatusReady, DurationMs: 8064},
		&model.Resource{ID: "audio-ref-2", UserID: "user", Kind: "audio", Status: model.ResourceStatusReady, DurationMs: 8064},
	} {
		if err := db.Create(record).Error; err != nil {
			t.Fatal(err)
		}
	}
	for _, tc := range []struct {
		name, role, operation, price string
	}{
		{name: "text", operation: "text_to_video", price: "video-text-price"},
		{name: "first frame", role: "first_frame", operation: "image_to_video", price: "video-image-price"},
		{name: "reference image", role: "reference", operation: "reference_to_video", price: "video-image-price"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			req := WorkbenchTaskInput{Kind: WorkbenchKindVideo, Prompt: "Animate the subject", Model: "MiniMax-H3", ChannelID: "channel", Parameters: map[string]any{"resolution": "480P", "ratio": "16:9", "seconds": 15}}
			if tc.role != "" {
				req.References = []workbench.TaskReference{{ResourceID: "video-image", Kind: "image", Role: tc.role}}
			}
			resolved, err := s.workbenchDomain().ResolveTask("user", req)
			if err != nil {
				t.Fatal(err)
			}
			config, err := s.resolveWorkbenchProviderConfig(testGroupUserID(s), req.Kind, resolved.Operation, resolved.Model, resolved.LogicalModelID, resolved.ChannelID, resolved.Parameters, resolved.Input)
			if err != nil || config["priceTierId"] != tc.price {
				t.Fatalf("pre-admission config = %v, error = %v, want price %q", config, err, tc.price)
			}
			task, err := s.CreateWorkbenchTask("user", req, "", "")
			if err != nil {
				t.Fatal(err)
			}
			var input struct {
				Metadata struct {
					Operation string `json:"videoEditOperation"`
				} `json:"metadata"`
			}
			if err := json.Unmarshal([]byte(task.InputJSON), &input); err != nil {
				t.Fatal(err)
			}
			if task.Operation != tc.operation || input.Metadata.Operation != tc.operation {
				t.Fatalf("task operation = %q, input = %+v", task.Operation, input)
			}
			var execution canvasGenerationInput
			var stored model.Task
			if err := db.First(&stored, "id = ?", task.ID).Error; err != nil {
				t.Fatal(err)
			}
			if err := json.Unmarshal([]byte(stored.InputJSON), &execution); err != nil {
				t.Fatal(err)
			}
			for index := range execution.ReferenceImages {
				execution.ReferenceImages[index].URL = "https://media.example/frame.png"
			}
			providerRequest := protocolRequestFromInput(execution)
			if providerRequest.Operation != tc.operation {
				t.Fatalf("provider operation = %q, want %q", providerRequest.Operation, tc.operation)
			}
			if tc.role != "" {
				wantRole := tc.role
				if tc.role == "reference" {
					wantRole = "reference_image"
				}
				if len(providerRequest.Images) != 1 || providerRequest.Images[0].Role != wantRole {
					t.Fatalf("provider images = %+v, want role %q", providerRequest.Images, wantRole)
				}
			}
			var order model.BillingOrder
			if err := db.First(&order, "id = ?", task.BillingOrderID).Error; err != nil || order.PriceTierID != tc.price {
				t.Fatalf("billing price = %q, error = %v, want %q", order.PriceTierID, err, tc.price)
			}
		})
	}
	referencePrice := &model.ChannelModelPriceTier{
		ID: "video-reference-price", ChannelModelID: "video-model",
		SelectorKey: `{"operation":"video_to_video"}`, SelectorJSON: `{"operation":"video_to_video"}`,
		BillingMode: "fixed_request", UnitPriceMicrocredits: 20, PriceConfigured: true, Enabled: true,
	}
	if err := db.Create(referencePrice).Error; err != nil {
		t.Fatal(err)
	}
	overLimit := WorkbenchTaskInput{
		Kind: WorkbenchKindVideo, Prompt: "Animate the subject", Model: "MiniMax-H3", ChannelID: "channel",
		Parameters: map[string]any{"resolution": "480P", "ratio": "16:9", "seconds": 15},
		References: []workbench.TaskReference{{ResourceID: "video-ref-1", Kind: "video"}, {ResourceID: "video-ref-2", Kind: "video"}},
	}
	if _, err := s.CreateWorkbenchTask("user", overLimit, "", ""); err == nil || err.Error() != "参考视频总时长不能超过 15 秒" {
		t.Fatalf("CreateWorkbenchTask() error = %v, want total reference duration rejection", err)
	}
	overLimit.References = []workbench.TaskReference{{ResourceID: "video-image", Kind: "image"}, {ResourceID: "audio-ref-1", Kind: "audio"}, {ResourceID: "audio-ref-2", Kind: "audio"}}
	if _, err := s.CreateWorkbenchTask("user", overLimit, "", ""); err == nil || err.Error() != "参考音频总时长不能超过 15 秒" {
		t.Fatalf("CreateWorkbenchTask() error = %v, want total audio duration rejection", err)
	}
	// An image-to-video-only model must still reject an ordinary reference image.
	profile.Video.Operations = []string{"image_to_video"}
	capabilityJSON, _ = json.Marshal(profile)
	if err := db.Model(&model.ChannelModel{}).Where("id = ?", "video-model").Update("capability_config_json", string(capabilityJSON)).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := s.CreateWorkbenchTask("user", WorkbenchTaskInput{Kind: WorkbenchKindVideo, Prompt: "Animate", Model: "MiniMax-H3", ChannelID: "channel", References: []workbench.TaskReference{{ResourceID: "video-image", Kind: "image", Role: "reference"}}}, "", ""); err == nil {
		t.Fatal("unsupported reference mode must fail admission")
	}
	var count int64
	if err := db.Model(&model.Task{}).Count(&count).Error; err != nil || count != 3 {
		t.Fatalf("task count = %d, error = %v; rejected input must not create a task", count, err)
	}
	if err := db.Model(&model.BillingOrder{}).Count(&count).Error; err != nil || count != 3 {
		t.Fatalf("order count = %d, error = %v; rejected input must not create a billing order", count, err)
	}
}
func TestResolveWorkbenchProviderConfigMapsWorkbenchParameters(t *testing.T) {
	service := &Service{}
	image, err := service.resolveWorkbenchProviderConfig(testGroupUserID(service), WorkbenchKindImage, "image", "image-model", "logical-image", "", map[string]any{
		"size": "1024x1024", "quality": "high", "count": 2,
	}, map[string]any{})
	if err != nil {
		t.Fatal(err)
	}
	for key, want := range map[string]any{"model": "image-model", "size": "1024x1024", "quality": "high", "count": "2"} {
		if image[key] != want {
			t.Errorf("image config[%q] = %#v, want %#v", key, image[key], want)
		}
	}
	if _, exists := image["imageResolution"]; exists {
		t.Fatalf("undeclared imageResolution was mapped to provider config: %#v", image)
	}
	video, err := service.resolveWorkbenchProviderConfig(testGroupUserID(service), WorkbenchKindVideo, "text_to_video", "video-model", "logical-video", "", map[string]any{
		"seconds": 8, "ratio": "9:16", "resolution": "1080P", "generateAudio": true, "watermark": false,
	}, map[string]any{})
	if err != nil {
		t.Fatal(err)
	}
	for key, want := range map[string]any{
		"model": "video-model", "videoSeconds": "8", "size": "9:16", "vquality": "1080P",
		"videoGenerateAudio": "true", "videoWatermark": "false",
	} {
		if video[key] != want {
			t.Errorf("video config[%q] = %#v, want %#v", key, video[key], want)
		}
	}
}
