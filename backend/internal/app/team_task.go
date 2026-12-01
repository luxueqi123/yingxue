package app

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"

	"gorm.io/gorm"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/repository"
)

func (s *Service) TeamWorkspaceTask(actorID, teamID string, req CreateTaskRequest, quoteOnly bool) (any, error) {
	if err := s.RequireFeature(FeatureTeams); err != nil {
		return nil, err
	}
	if err := s.RequireFeature(FeatureCredits); err != nil {
		return nil, err
	}
	member, err := s.requireTeamMember(actorID, teamID, false)
	if err != nil {
		return nil, err
	}
	mode, _ := req.Input["mode"].(string)
	if req.Type != "canvas_"+mode || !teamGenerationOperation(mode, req.Operation) || taskInputUsesCustomChannel(req.Input) || taskInputUsesWorkflowProvider(req.Input) || req.Input["agentRequests"] != nil {
		return nil, BadAuthRequest("请选择团队可用的系统文本、图片或视频模型")
	}
	storageKey := model.TeamContentKey(teamID)
	canvasID := req.ProjectID
	if canvasID != "" {
		if _, err := s.repo.CanvasProjectMetadataForUser(storageKey, canvasID); err != nil {
			return nil, teamNotFound(err)
		}
	}
	var id, digest string
	if !quoteOnly {
		if strings.TrimSpace(req.IdempotencyKey) == "" || len(req.IdempotencyKey) > 160 || req.MaxChargeMicrocredits == nil || *req.MaxChargeMicrocredits < 0 {
			return nil, BadAuthRequest("请确认积分上限并提供提交标识")
		}
		identity := sha256.Sum256([]byte(member.ID + "\x00" + req.IdempotencyKey))
		id = hex.EncodeToString(identity[:16])
		raw, err := json.Marshal(req)
		if err != nil {
			return nil, err
		}
		hash := sha256.Sum256(raw)
		digest = hex.EncodeToString(hash[:])
		if saved, err := s.repo.TaskForUser(storageKey, id); err == nil {
			if saved.SubmissionHash != digest {
				return nil, BadAuthRequest("同一提交标识不能修改生成参数")
			}
			return taskForOutput(*saved), nil
		} else if !errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, err
		}
	}
	config, _ := req.Input["config"].(map[string]any)
	if req.LogicalModelID == "" && stringValue(config["channelId"]) == "" {
		return nil, BadAuthRequest("请选择系统模型")
	}
	options, _ := req.Input["textOptions"].(map[string]any)
	metadata, _ := req.Input["metadata"].(map[string]any)
	context := make(map[string]any)
	for _, key := range []string{"conversationId", "messageId", "nodeId", "sourceNodeId", "clientOperationId", "attemptGroupId"} {
		if value, ok := metadata[key].(string); ok {
			context[key] = value
		}
	}
	if source, _ := metadata["source"].(string); source == "create-page" {
		context["source"] = source
	}
	const outputBudget = 1024
	trustedConfig := map[string]any{"channelId": stringValue(config["channelId"]), "model": stringValue(config["model"]), "priceTierId": stringValue(config["priceTierId"])}
	taskInput := map[string]any{"mode": mode, "prompt": req.Prompt, "config": trustedConfig, "metadata": context}
	if mode == "text" {
		taskInput["maxOutputTokens"], taskInput["textHistory"] = outputBudget, req.Input["textHistory"]
		taskInput["textOptions"] = map[string]any{"maxOutputTokens": outputBudget, "stream": options["stream"], "thinkingLevel": options["thinkingLevel"]}
	} else {
		for _, field := range []string{"size", "imageResolution", "quality", "transparentBackground", "count", "videoSeconds", "vquality", "videoGenerateAudio", "videoWatermark", "imageParameters"} {
			if value, ok := config[field]; ok {
				trustedConfig[field] = value
			}
		}
		taskInput["capabilityOptions"] = req.Input["capabilityOptions"]
		if mode == "video" {
			context["videoEditOperation"] = req.Operation
		}
	}
	if err := s.teamGenerationReferences(storageKey, mode, req.Input, taskInput); err != nil {
		return nil, err
	}
	req.Input, req.teamContentKey = taskInput, storageKey
	req.ProjectID = ""
	prepared := &creationTaskPreparation{}
	req.creationPrepare = prepared
	task, err := s.CreateTask(actorID, req)
	if err != nil {
		return nil, err
	}
	order := prepared.Order
	if order == nil || order.Capability != mode || !model.TeamSupportsGenerationPrice(mode, order.BillingMode) {
		return nil, BadAuthRequest("模型不支持团队积分封顶")
	}
	if quoteOnly {
		return map[string]int64{"maxChargeMicrocredits": order.AmountMicrocredits}, nil
	}
	if order.AmountMicrocredits > *req.MaxChargeMicrocredits {
		return nil, teamError(409, "team_text_quote_changed", "当前报价超过已确认上限，请重新报价")
	}
	var input map[string]any
	if err := json.Unmarshal([]byte(task.InputJSON), &input); err != nil {
		return nil, err
	}
	if err := s.protectTaskSecrets(input); err != nil {
		return nil, err
	}
	encoded, err := json.Marshal(input)
	if err != nil {
		return nil, err
	}
	task.InputJSON = string(encoded)
	task.ID, task.SubmissionHash, task.UserID, task.ProjectID, task.BillingOrderID = id, digest, storageKey, canvasID, order.ID
	task.AuthorizedChargeMicrocredits = order.AmountMicrocredits
	order.TaskID, order.IdempotencyKey, order.TeamID, order.MembershipID = id, "task:"+id, teamID, member.ID
	order.Scene, order.BillingAccountID, order.ChargeLimitSet, order.ChargeLimitMicrocredits = "team_"+mode, model.TeamMemberCreditAccountID(member.ID), true, order.AmountMicrocredits
	policy, err := s.RuntimePolicy()
	if err != nil {
		return nil, err
	}
	if err := s.createTaskWithinStorageQuota(task, order, policy); err != nil {
		if saved, lookupErr := s.repo.TaskForUser(storageKey, id); lookupErr == nil && saved.SubmissionHash == digest {
			return taskForOutput(*saved), nil
		}
		return nil, teamWalletError(err)
	}
	return taskForOutput(*task), nil
}

func teamGenerationOperation(mode, operation string) bool {
	switch mode {
	case "text", "image":
		return operation == mode
	case "video":
		switch operation {
		case "text_to_video", "image_to_video", "reference_to_video", "audio_to_video", "extend":
			return true
		}
	}
	return false
}

func (s *Service) teamGenerationReferences(owner, mode string, source, dest map[string]any) error {
	for _, field := range []struct{ name, kind string }{{"referenceImages", "image"}, {"referenceVideos", "video"}, {"referenceAudios", "audio"}, {"mask", "image"}} {
		value := source[field.name]
		if value == nil {
			continue
		}
		items, ok := value.([]any)
		if field.name == "mask" {
			items, ok = []any{value}, true
		}
		if !ok || (len(items) > 0 && mode == "text") {
			return BadAuthRequest("团队文本任务仅接收文本，媒体任务须使用当前团队素材")
		}
		refs := make([]any, 0, len(items))
		for _, item := range items {
			raw, _ := item.(map[string]any)
			key, _ := raw["storageKey"].(string)
			id, found := strings.CutPrefix(key, "resource:")
			if !found || id == "" {
				return BadAuthRequest("请先把参考素材保存到当前团队空间")
			}
			resource, err := s.repo.ResourceForUser(owner, id)
			if err != nil {
				return teamNotFound(err)
			}
			if resource.Status != model.ResourceStatusReady || resource.Kind != field.kind {
				return BadAuthRequest("团队参考素材尚未就绪或类型不符")
			}
			ref := map[string]any{"id": id, "resourceId": id, "storageKey": key, "mimeType": resource.MimeType, "bytes": resource.Size, "width": resource.Width, "height": resource.Height, "durationMs": resource.DurationMs}
			for _, attr := range []string{"role", "slotKey", "name"} {
				if val, ok := raw[attr].(string); ok {
					ref[attr] = val
				}
			}
			refs = append(refs, ref)
		}
		if field.name == "mask" {
			dest[field.name] = refs[0]
		} else {
			dest[field.name] = refs
		}
	}
	return nil
}

func (s *Service) taskModelActor(task *model.Task) (string, error) {
	teamID, team := model.TeamIDFromContentKey(task.UserID)
	if !team {
		return task.UserID, nil
	}
	order, err := s.repo.BillingOrder(task.BillingOrderID)
	if err != nil {
		return "", err
	}
	if order.TaskID != task.ID || order.TeamID != teamID || order.UserID == "" {
		return "", repository.ErrTeamWalletForbidden
	}
	return order.UserID, nil
}

func (s *Service) authorizeQueuedTeamTask(task *model.Task, teamID string) error {
	if err := s.RequireFeature(FeatureTeams); err != nil {
		return err
	}
	if err := s.RequireFeature(FeatureCredits); err != nil {
		return err
	}
	order, err := s.repo.BillingOrder(task.BillingOrderID)
	if err != nil {
		return err
	}
	member, err := s.requireTeamMember(order.UserID, teamID, false)
	if err != nil {
		return err
	}
	if order.TeamID != teamID || member.ID != order.MembershipID {
		return repository.ErrTeamWalletForbidden
	}
	return nil
}
