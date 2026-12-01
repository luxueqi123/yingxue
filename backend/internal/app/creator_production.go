package app

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"gorm.io/gorm"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/production"
	"infinite-canvas/backend/internal/repository"
)

type CreatorProjectRequest struct {
	IdempotencyKey string `json:"idempotencyKey"`
	Title          string `json:"title"`
	SourceText     string `json:"sourceText"`
	SourceFormat   string `json:"sourceFormat"`
}

type CreatorRenderRequest struct {
	IdempotencyKey string        `json:"idempotencyKey"`
	ProjectID      string        `json:"projectId"`
	Timeline       renderProject `json:"timeline"`
}

func (s *Service) creatorProduction(key *model.CreatorAccessKey, requestID, kind string, input any, persist func(*repository.Repository) (string, error)) (string, error) {
	if !key.Produce {
		return "", Forbidden("密钥未获制片权限")
	}
	if !creatorRequestID.MatchString(requestID) {
		return "", BadAuthRequest("请提供有效的幂等键")
	}
	if err := s.RequireStorageWritable(key.UserID); err != nil {
		return "", err
	}
	body, err := json.Marshal(input)
	if err != nil {
		return "", err
	}
	id, err := s.repo.CreatorProduction(key, model.CreatorProductionOperation{Kind: kind, RequestID: requestID, Fingerprint: creatorKeyHash(string(body))}, persist)
	switch {
	case errors.Is(err, repository.ErrCreatorKeyUnavailable):
		return "", Forbidden(err.Error())
	case errors.Is(err, repository.ErrPurchaseIdentity):
		return "", NewAppError(http.StatusConflict, "幂等键已用于其他制片请求")
	default:
		return id, err
	}
}

func (s *Service) CreatorProject(key *model.CreatorAccessKey, input CreatorProjectRequest) (string, error) {
	if err := s.RequireFeature(FeatureShortDrama); err != nil {
		return "", err
	}
	return s.creatorProduction(key, input.IdempotencyKey, "project", input, func(tx *repository.Repository) (string, error) {
		if input.SourceFormat != production.SourceNovel && input.SourceFormat != production.SourceScript && input.SourceFormat != production.SourceStoryboard {
			return "", BadAuthRequest("原作类型须为 novel、script 或 storyboard")
		}
		studio := &Service{repo: tx, pluginRuntime: s.pluginRuntime}
		preset, err := studio.RecommendedDramaSettingsPreset(key.UserID)
		if err != nil {
			return "", err
		}
		args := cloudAgentDramaProjectCreateArgs{Title: input.Title, SourceText: input.SourceText, SourceFormat: input.SourceFormat, EpisodeMode: DramaEpisodeModeChapter, ChaptersPerEpisode: 1}
		creation, err := studio.prepareDramaCreation(key.UserID, newID(), cloudAgentDramaProjectCreateRequest(args, preset))
		if err != nil {
			return "", err
		}
		err = tx.CreateDramaProject(&creation.project, creation.chapters, &creation.production, creation.episodes...)
		if errors.Is(err, repository.ErrProjectNameConflict) {
			return "", dramaNameConflict()
		}
		return creation.project.ID, err
	})
}

func (s *Service) CreatorRender(key *model.CreatorAccessKey, input CreatorRenderRequest) (string, error) {
	policy, err := s.RuntimePolicy()
	if err != nil {
		return "", err
	}
	s.storageMu.Lock()
	// Storage totals, the queued render and its idempotency receipt share the same admission.
	id, err := s.creatorProduction(key, input.IdempotencyKey, "render", input, func(tx *repository.Repository) (string, error) {
		projectID := strings.TrimSpace(input.ProjectID)
		_, err := tx.ProjectForUser(key.UserID, projectID)
		if errors.Is(err, gorm.ErrRecordNotFound) {
			_, err = tx.CanvasProjectForUser(key.UserID, projectID)
		}
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return "", NotFound("项目或画布不存在")
		}
		if err != nil {
			return "", err
		}
		resourceKinds := make(map[string]string)
		for _, clip := range input.Timeline.Clips {
			if clip.Kind != "video" && clip.Kind != "image" && clip.Kind != "audio" {
				continue
			}
			resourceID, ok := mediaResourceID(clip)
			if !ok {
				return "", BadAuthRequest("媒体片段缺少已保存的资源")
			}
			kind, seen := resourceKinds[resourceID]
			if !seen {
				resource, err := tx.ResourceForUser(key.UserID, resourceID)
				if errors.Is(err, gorm.ErrRecordNotFound) || (err == nil && resource.Status != model.ResourceStatusReady) {
					return "", NotFound("片段素材不存在或尚未就绪")
				}
				if err != nil {
					return "", err
				}
				kind = resource.Kind
				resourceKinds[resourceID] = kind
			}
			if kind != clip.Kind {
				return "", BadAuthRequest("片段类型与素材类型不一致")
			}
		}
		task, err := s.CreateTimelineRenderTask(key.UserID, TimelineRenderCreateRequest{prepareOnly: true, ProjectID: projectID, Timeline: input.Timeline})
		if err != nil {
			return "", err
		}
		return task.ID, createTaskWithStorageQuotaRepository(tx, task, nil, policy)
	})
	s.storageMu.Unlock()
	if err == nil {
		s.wakeTaskDispatcher()
	}
	return id, err
}

type CreatorAgentRequest struct {
	IdempotencyKey  string `json:"idempotencyKey"`
	CanvasID        string `json:"canvasId"`
	Prompt          string `json:"prompt"`
	LogicalModelID  string `json:"logicalModelId,omitempty"`
	ChannelID       string `json:"channelId,omitempty"`
	ChannelModelKey string `json:"channelModelKey,omitempty"`
	MaxMicrocredits int64  `json:"maxMicrocredits"`
}

func (s *Service) CreatorAgentStart(key *model.CreatorAccessKey, input CreatorAgentRequest) (*CloudAgentRun, error) {
	if !key.Produce || !key.EditCanvas || !key.Generate {
		return nil, Forbidden("委派需要制片、画布编辑和生成权限")
	}
	if input.CanvasID == "" || !creatorRequestID.MatchString(input.IdempotencyKey) || input.MaxMicrocredits <= 0 || input.MaxMicrocredits > 1_000_000*CreditScale {
		return nil, BadAuthRequest("请指定已保存的画布、幂等键和本次最高消费")
	}
	if err := s.RequireStorageWritable(key.UserID); err != nil {
		return nil, err
	}
	req := CloudAgentRequest{CanvasID: input.CanvasID, Prompt: input.Prompt, ContextScope: []string{"canvas"}, LogicalModelID: input.LogicalModelID, ChannelID: input.ChannelID, ChannelModelKey: input.ChannelModelKey, PermissionMode: "request_approval", IdempotencyKey: "mcp-" + creatorKeyHash(key.ID+"/"+input.IdempotencyKey)}
	req.Budget.MaxCredits = float64(input.MaxMicrocredits) / float64(CreditScale)
	return s.createCloudAgentRun(key.UserID, req, "", key.ID)
}

func (s *Service) CreatorAgentStatus(key *model.CreatorAccessKey, id string) (*CloudAgentRun, error) {
	_, stored, err := s.cloudAgentTask(key.UserID, id)
	if err != nil {
		return nil, err
	}
	if stored.Request.CreatorKeyID != key.ID {
		return nil, NotFound("委派记录不存在")
	}
	return s.CloudAgentRun(key.UserID, id)
}
