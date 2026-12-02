package app

import (
	"errors"
	"regexp"
	"strings"
	"time"

	"gorm.io/gorm"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/repository"
)

var studioChannelIdentifier = regexp.MustCompile(`^[\pL\pN_.:+-]{1,128}$`)
var studioModelIdentifier = regexp.MustCompile(`^[\pL\pN_.:/@+-]{1,255}$`)

func (s *Service) StartStudioTrial(actor *model.User) (repository.StudioHome, error) {
	if actor == nil || actor.ID == "" {
		return repository.StudioHome{}, Unauthorized("请先登录")
	}
	if err := s.RequireFeature(FeatureCustomChannels); err != nil {
		return repository.StudioHome{}, err
	}
	return s.repo.StartStudioTrial(actor.ID, time.Now().UTC())
}

type StudioBindingRequest struct {
	ChannelID string `json:"channelId"`
	ModelID   string `json:"modelId"`
}

func (s *Service) StudioBinding(actor *model.User, projectID string) (*model.StudioProjectBinding, error) {
	if actor == nil || actor.ID == "" {
		return nil, Unauthorized("请先登录")
	}
	link, err := s.repo.StudioBinding(actor.ID, projectID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, NotFound("画布不存在")
	}
	if err != nil {
		return nil, err
	}
	enabled, err := s.FeatureEnabled(FeatureCustomChannels)
	if err != nil || !enabled {
		return nil, err
	}
	return link, nil
}

func (s *Service) SaveStudioBinding(actor *model.User, projectID string, req *StudioBindingRequest) (*model.StudioProjectBinding, error) {
	if actor == nil || actor.ID == "" {
		return nil, Unauthorized("请先登录")
	}
	var link *model.StudioProjectBinding
	if req != nil {
		if err := s.RequireFeature(FeatureCustomChannels); err != nil {
			return nil, err
		}
		if !studioChannelIdentifier.MatchString(req.ChannelID) || !studioModelIdentifier.MatchString(req.ModelID) || strings.Contains(req.ModelID, "://") {
			return nil, BadAuthRequest("渠道或模型标识无效")
		}
		link = &model.StudioProjectBinding{ProjectID: projectID, UserID: actor.ID, ChannelID: req.ChannelID, ModelID: req.ModelID, UpdatedAt: time.Now().UTC()}
	}
	err := s.repo.SaveStudioBinding(actor.ID, projectID, link)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, NotFound("画布不存在")
	}
	if errors.Is(err, repository.ErrStudioPassRequired) {
		return nil, Forbidden(err.Error())
	}
	return link, err
}
