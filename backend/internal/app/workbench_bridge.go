package app

import (
	"context"
	"net/http"
	"regexp"
	"strings"

	"infinite-canvas/backend/internal/assets"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/workbench"
)

const (
	WorkbenchKindImage = workbench.KindImage
	WorkbenchKindVideo = workbench.KindVideo
)

type (
	WorkbenchToolInput   = workbench.ToolInput
	WorkbenchPresetInput = workbench.PresetInput
	WorkbenchToolView    = workbench.ToolView
	WorkbenchPresetView  = workbench.PresetView
	WorkbenchTaskInput   = workbench.TaskInput
)

type workbenchAdminGate struct{ svc *Service }

func (g workbenchAdminGate) RequireAdmin(user *model.User) error {
	if g.svc == nil {
		return Unauthorized("请先登录")
	}
	return g.svc.RequireAdmin(user)
}
func (g workbenchAdminGate) AppendAudit(actor *model.User, action, targetType, targetID, summary string, metadata any) error {
	if g.svc == nil {
		return Unauthorized("请先登录")
	}
	return g.svc.appendAdminAudit(actor, action, targetType, targetID, summary, metadata)
}

var catalogCoverKey = regexp.MustCompile(`^creator-materials/v1/([0-9a-f]{2})/([0-9a-f]{64})\.(jpg|jpeg|png|webp)$`)

// Use the published CDN URL only for immutable official covers. All other
// media still go through the normal per-resource access checks and signing.
func (g workbenchAdminGate) WorkbenchCatalogCovers(ids []string) (map[string]string, error) {
	if g.svc == nil {
		return nil, Unauthorized("请先登录")
	}
	rows, err := g.svc.repo.WorkbenchCoverLocations(workbench.CatalogOwner, ids)
	if err != nil {
		return nil, err
	}
	urls := make(map[string]string, len(rows))
	for _, row := range rows {
		key := catalogCoverKey.FindStringSubmatch(row.ObjectKey)
		if key != nil && key[1] == key[2][:2] && row.PublicURL == "https://img.tianyayingxue.cn/"+row.ObjectKey {
			urls[row.ID] = row.PublicURL
		}
	}
	return urls, nil
}

func (g workbenchAdminGate) WorkbenchResourceAccess(resourceID string) (string, error) {
	if g.svc == nil {
		return "", Unauthorized("请先登录")
	}
	resource, err := g.svc.repo.Resource(strings.TrimSpace(resourceID))
	if err != nil {
		return "", NotFound("工具展示资源不存在")
	}
	if resource.Kind != "image" && resource.Kind != "video" && resource.Kind != "audio" || resource.Status != model.ResourceStatusReady {
		return "", BadAuthRequest("工具展示资源不可用")
	}
	if resource.UserID == workbench.CatalogOwner && resource.PublicURL != "" {
		return resource.PublicURL, nil
	}
	access, err := g.svc.resolveResourceAccess(resource, ResourceAccessOptions{Purpose: assets.PurposeDisplay})
	if err != nil {
		return "", err
	}
	return access.URL, nil
}

func (s *Service) workbenchDomain() *workbench.Service {
	if s == nil {
		return workbench.New(nil, nil, nil)
	}
	if s.workbench != nil {
		return s.workbench
	}
	return workbench.New(s.repo, workbenchAdminGate{svc: s}, workbenchAdminGate{svc: s})
}

func (s *Service) EnsureBuiltinWorkbenchCatalog() error {
	return s.workbenchDomain().EnsureBuiltinCatalog()
}

func (s *Service) WorkbenchShowcase() ([]workbench.ShowcaseTool, error) {
	return s.WorkbenchShowcaseForSurface("")
}

func (s *Service) PublicVideoTemplateRankings(ctx context.Context) (workbench.TemplateRankings, error) {
	enabled, err := s.FeatureEnabled(FeatureVideoWorkbench)
	if err != nil {
		return workbench.TemplateRankings{}, err
	}
	if !enabled {
		return workbench.TemplateRankings{}, NotFound("视频工作台未开放")
	}
	rankings, err := workbench.CurrentTemplateRankings(ctx)
	if err != nil {
		return workbench.TemplateRankings{}, NewAppError(http.StatusServiceUnavailable, "暂时无法读取视频模板榜单")
	}
	return rankings, nil
}

func (s *Service) WorkbenchShowcaseForSurface(surface string) ([]workbench.ShowcaseTool, error) {
	if surface != "" && surface != "video-templates" {
		return nil, BadAuthRequest("目录类型无效")
	}
	rows := []workbench.ShowcaseTool{}
	for _, entry := range []struct{ kind, feature string }{{WorkbenchKindImage, FeatureImageWorkbench}, {WorkbenchKindVideo, FeatureVideoWorkbench}} {
		if surface == "video-templates" && entry.kind != WorkbenchKindVideo {
			continue
		}
		enabled, err := s.FeatureEnabled(entry.feature)
		if err != nil {
			return nil, err
		}
		if !enabled {
			continue
		}
		items, err := s.workbenchDomain().Showcase(entry.kind, surface == "video-templates")
		if err != nil {
			return nil, err
		}
		rows = append(rows, items...)
	}
	return rows, nil
}

func (s *Service) PublishedVideoTemplateClips(id string) (*workbench.TemplateLibrary, error) {
	if err := s.RequireFeature(FeatureVideoWorkbench); err != nil {
		return nil, err
	}
	return s.workbenchDomain().PublishedTemplateClips(id)
}

func (s *Service) PublicWorkbenchTools(kind string, selected ...string) ([]WorkbenchToolView, error) {
	if err := s.requireWorkbenchKind(kind); err != nil {
		return nil, err
	}
	return s.workbenchDomain().PublicTools(kind, selected...)
}

func (s *Service) ToolboxWorkflow(kind, id string) (*workbench.WorkflowToolView, error) {
	if err := s.requireWorkbenchKind(kind); err != nil {
		return nil, err
	}
	return s.workbenchDomain().ToolboxWorkflow(kind, id)
}

func (s *Service) requireWorkbenchKind(kind string) error {
	if kind == workbench.KindImage {
		return s.RequireFeature(FeatureImageWorkbench)
	}
	if kind == workbench.KindVideo {
		return s.RequireFeature(FeatureVideoWorkbench)
	}
	return BadAuthRequest("工作台类型无效")
}

func (s *Service) AdminWorkbenchTools(actor *model.User, kind string) ([]WorkbenchToolView, error) {
	return s.workbenchDomain().AdminTools(actor, kind)
}
func (s *Service) CreateWorkbenchTool(actor *model.User, req WorkbenchToolInput) (*WorkbenchToolView, error) {
	return s.workbenchDomain().CreateTool(actor, req)
}
func (s *Service) UpdateWorkbenchTool(actor *model.User, id string, req WorkbenchToolInput) (*WorkbenchToolView, error) {
	return s.workbenchDomain().UpdateTool(actor, id, req)
}
func (s *Service) SetWorkbenchToolEnabled(actor *model.User, id string, enabled bool) error {
	return s.workbenchDomain().SetToolEnabled(actor, id, enabled)
}
func (s *Service) CreateWorkbenchPreset(actor *model.User, req WorkbenchPresetInput) (*WorkbenchPresetView, error) {
	return s.workbenchDomain().CreatePreset(actor, req)
}
func (s *Service) UpdateWorkbenchPreset(actor *model.User, id string, req WorkbenchPresetInput) (*WorkbenchPresetView, error) {
	return s.workbenchDomain().UpdatePreset(actor, id, req)
}
func (s *Service) SetWorkbenchPresetEnabled(actor *model.User, id string, enabled bool) error {
	return s.workbenchDomain().SetPresetEnabled(actor, id, enabled)
}

func (s *Service) CreateWorkbenchTask(userID string, req WorkbenchTaskInput, traceID, requestID string) (*model.Task, error) {
	return s.workbenchTask(userID, req, traceID, requestID, nil)
}

func (s *Service) workbenchTask(userID string, req WorkbenchTaskInput, traceID, requestID string, preparation *creationTaskPreparation) (*model.Task, error) {
	projectID := strings.TrimSpace(req.EcommerceProjectID)
	if err := s.requireTaskGenerationFeatures(userID, "", "canvas_"+req.Kind, "", req.Kind, map[string]any{"metadata": map[string]any{"ecommerceProjectId": projectID}}); err != nil {
		return nil, err
	}
	if req.Kind != WorkbenchKindImage && req.Kind != WorkbenchKindVideo {
		return nil, BadAuthRequest("工作台类型无效")
	}
	resolved, err := s.workbenchDomain().ResolveTask(userID, req)
	if err != nil {
		return nil, err
	}
	providerConfig, err := s.resolveWorkbenchProviderConfig(userID, req.Kind, resolved.Operation, resolved.Model, resolved.LogicalModelID, resolved.ChannelID, resolved.Parameters, resolved.Input)
	if err != nil {
		return nil, err
	}
	resolved.Input["config"] = providerConfig
	if projectID != "" {
		resolved.Input["metadata"].(map[string]any)["ecommerceProjectId"] = projectID
	}
	modelName, ok := providerConfig["model"].(string)
	if !ok || strings.TrimSpace(modelName) == "" {
		return nil, BadAuthRequest("所选系统模型不可用")
	}
	resolved.Model = modelName
	return s.CreateTask(userID, CreateTaskRequest{ProjectID: projectID, Type: resolved.TaskType, Operation: resolved.Operation, Prompt: resolved.Prompt, Model: resolved.Model, LogicalModelID: resolved.LogicalModelID, Input: resolved.Input, TraceID: traceID, RequestID: requestID, workbenchKind: req.Kind, creationPrepare: preparation})
}

func (s *Service) WorkbenchTasks(userID, kind string, activeOnly bool, limit int) ([]TaskSummary, error) {
	if kind != WorkbenchKindImage && kind != WorkbenchKindVideo {
		return nil, BadAuthRequest("工作台类型无效")
	}
	return s.TasksWithOptions(userID, TaskListOptions{Limit: limit, ActiveOnly: activeOnly, WorkbenchKind: kind})
}

func (s *Service) resolveWorkbenchProviderConfig(userID, kind, operation, modelName, logicalModelID, channelID string, parameters map[string]any, input map[string]any) (map[string]any, error) {
	config := map[string]any{"mode": kind}
	if kind == WorkbenchKindImage {
		for _, key := range []string{"size", "quality", "imageResolution", "count"} {
			if value, exists := parameters[key]; exists {
				config[key] = providerConfigOptionValue(value)
			}
		}
	} else if kind == WorkbenchKindVideo {
		for inputKey, configKey := range map[string]string{
			"seconds": "videoSeconds", "ratio": "size", "resolution": "vquality",
			"generateAudio": "videoGenerateAudio", "watermark": "videoWatermark",
		} {
			if value, exists := parameters[inputKey]; exists {
				config[configKey] = providerConfigOptionValue(value)
			}
		}
	} else {
		return nil, BadAuthRequest("工作台类型无效")
	}
	if logicalModelID != "" {
		config["model"] = modelName
		return config, nil
	}
	channelID = strings.TrimSpace(channelID)
	modelName = strings.TrimSpace(modelName)
	if channelID == "" || modelName == "" {
		return nil, BadAuthRequest("所选系统模型不可用")
	}
	config["channelId"] = channelID
	config["model"] = modelName
	input["config"] = config
	// Match CreateTask's JSON shape so reference counts affect admission and pricing.
	normalizedInput, err := normalizeTaskInput(input)
	if err != nil {
		return nil, err
	}
	access, err := s.userGroupAccess(userID)
	if err != nil {
		return nil, err
	}
	resolved, err := s.resolveSystemChannelModelSelection(access, normalizedInput, "canvas_"+kind, operation)
	if err != nil {
		return nil, err
	}
	providerConfig, _ := resolved["config"].(map[string]any)
	if len(providerConfig) == 0 {
		return nil, BadAuthRequest("所选系统模型不可用")
	}
	return providerConfig, nil
}
