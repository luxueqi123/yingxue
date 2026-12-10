package app

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"gorm.io/gorm"
	"infinite-canvas/backend/internal/kernel"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/repository"
	"infinite-canvas/backend/internal/workbench"
)

type ImportedTemplateReference struct {
	ResourceID string `json:"resourceId"`
	Width      int    `json:"width,omitempty"`
	Height     int    `json:"height,omitempty"`
	DurationMs int64  `json:"durationMs,omitempty"`
}

func (s *Service) UseVideoTemplateReference(ctx context.Context, userID, toolID, clipID string) (*ImportedTemplateReference, error) {
	if err := s.RequireFeature(FeatureVideoWorkbench); err != nil {
		return nil, err
	}
	tool, err := s.repo.WorkbenchTool(toolID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, NotFound("视频模板不存在")
	}
	if err != nil {
		return nil, err
	}
	ref, err := workbench.PublishedReferenceClip(*tool, clipID)
	if err != nil {
		return nil, err
	}
	if ref == nil {
		return nil, NotFound("模板未发布参考视频")
	}
	var resource *model.Resource
	if ref.ResourceID != "" {
		source, lookupErr := s.repo.Resource(ref.ResourceID)
		if lookupErr != nil {
			return nil, lookupErr
		}
		if source.Kind != "video" || source.Status != model.ResourceStatusReady || (tool.CreatedBy == workbench.CatalogOwner && source.UserID != workbench.CatalogOwner) {
			return nil, BadAuthRequest("同款参考视频尚未就绪")
		}
		if ref.Width <= 0 || ref.Height <= 0 {
			ref.Width, ref.Height = source.Width, source.Height
		}
		if ref.DurationMs <= 0 {
			ref.DurationMs = source.DurationMs
		}
		resource, err = s.importPublishedResource(ctx, userID, source, "video-template:"+source.ID, "template")
	} else {
		resource, err = s.importTemplateFile(userID, ref)
	}
	if err != nil {
		return nil, err
	}
	result := &ImportedTemplateReference{ResourceID: resource.ID, Width: resource.Width, Height: resource.Height, DurationMs: resource.DurationMs}
	// Older imports can lack media metadata. The published selection and the imported bytes refer to the same original.
	if ref.Width > 0 && ref.Height > 0 {
		result.Width, result.Height = ref.Width, ref.Height
		if resource.Width <= 0 || resource.Height <= 0 {
			if _, err := s.repo.UpdateUnknownResourceDimensions(userID, resource.ID, ref.Width, ref.Height); err != nil {
				return nil, err
			}
		}
	}
	if ref.DurationMs > 0 {
		result.DurationMs = ref.DurationMs
		if resource.DurationMs <= 0 {
			if err := s.repo.UpdateUnknownVideoDuration(userID, resource.ID, ref.DurationMs); err != nil {
				return nil, err
			}
		}
	}
	return result, nil
}

func (s *Service) importTemplateFile(userID string, ref *workbench.TemplateReference) (*model.Resource, error) {
	key := normalizedResourceUploadKey([]string{"video-template:" + ref.SHA256})
	existing, err := s.resourceForUploadKey(userID, key)
	if err != nil {
		return nil, err
	}
	if existing != nil && existing.Status == model.ResourceStatusReady {
		return existing, nil
	}
	if existing != nil && existing.Status == model.ResourceStatusPending {
		return nil, resourceUploadInProgress()
	}
	policy, err := s.RuntimePolicy()
	if err != nil {
		return nil, err
	}
	limit := megabytes(policy.Resource.ResourceUploadMB)
	base, err := s.publicResourceBaseURL()
	if err != nil {
		return nil, err
	}
	payload, err := downloadRemoteResource(strings.TrimRight(base.String(), "/")+ref.Path, limit)
	if err != nil {
		return nil, err
	}
	digest := sha256.Sum256(payload.data)
	if int64(len(payload.data)) != ref.Bytes || hex.EncodeToString(digest[:]) != ref.SHA256 {
		return nil, BadAuthRequest("参考视频与已发布成片不一致")
	}
	mimeType, err := detectUploadedMimeType(bytes.NewReader(payload.data))
	if err != nil || uploadedResourceKind(mimeType) != "video" {
		return nil, BadAuthRequest("已发布的参考文件无法识别为视频")
	}
	return s.storeFetchedResource(userID, existing, key, "template.mp4", payload.data, ref.Width, ref.Height, ref.DurationMs)
}

func purchaseFingerprint(req CreatePaymentOrderRequest) (string, error) {
	if req.Template == nil && req.TeamID == "" && req.SeatCount == 0 && req.SeatRenewalID == "" && req.ExpectedAmountFen == 0 && req.CustomCredits == 0 && req.MembershipVersion == "" {
		return "", nil
	}
	req.ClientIP, req.Method, req.PaymentMethod, req.IdempotencyKey = "", "", "", ""
	encoded, err := json.Marshal(req)
	if err != nil {
		return "", err
	}
	digest := sha256.Sum256(encoded)
	return hex.EncodeToString(digest[:]), nil
}

func (s *Service) purchaseProduct(actor *model.User, id string, req CreatePaymentOrderRequest) (*model.TopupProduct, *repository.TemplateTaskSnapshot, error) {
	if id == model.CustomCreditPackID || req.CustomCredits != 0 {
		if id != model.CustomCreditPackID || req.Template != nil || req.TeamID != "" || req.SeatCount != 0 || req.SeatRenewalID != "" {
			return nil, nil, BadAuthRequest("自选积分订单参数无效")
		}
		product, ok := model.CustomCreditPack(req.CustomCredits)
		if !ok {
			return nil, nil, BadAuthRequest("自选积分数量超出可购买范围")
		}
		if req.ExpectedAmountFen != product.AmountFen {
			return nil, nil, NewAppError(http.StatusConflict, "订单金额已变更，请重新确认报价")
		}
		return &product, nil, nil
	}
	if req.Template != nil {
		if req.Template.ToolID != id || req.TeamID != "" || req.SeatCount != 0 || req.SeatRenewalID != "" {
			return nil, nil, BadAuthRequest("模板订单参数无效")
		}
		p, spec, err := s.prepareVideoTemplatePurchase(actor.ID, *req.Template)
		if err != nil {
			return nil, nil, err
		}
		if req.ExpectedAmountFen != p.AmountFen {
			return nil, nil, NewAppError(http.StatusConflict, "单条价格已变更，请重新确认报价")
		}
		return p, spec, nil
	}
	product, err := s.repo.TopupProduct(id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil, BadAuthRequest("商品不存在")
	}
	if err != nil {
		return nil, nil, err
	}
	if !product.Enabled {
		return nil, nil, BadAuthRequest("商品已下架")
	}
	if product.Kind == model.TopupProductKindMembership && product.MembershipDays > 0 {
		if req.TeamID != "" || req.SeatCount != 0 || req.SeatRenewalID != "" {
			return nil, nil, BadAuthRequest("会员卡仅供个人购买")
		}
		if req.MembershipVersion != product.UpdatedAt.Format(time.RFC3339Nano) {
			return nil, nil, BadAuthRequest("会员卡配置已变更，请重新打开钱包查看后购买")
		}
	}
	if req.TeamID != "" {
		if err = s.RequireFeature(FeatureTeams); err != nil {
			return nil, nil, err
		}
		team, err := s.GetTeam(actor.ID, req.TeamID)
		if err != nil {
			return nil, nil, err
		}
		if team.ParentID != "" || team.Role != model.TeamOwner {
			return nil, nil, Forbidden("仅公司空间所有者可以购买团队席位")
		}
		if product.Kind != model.TopupProductKindMembership || req.SeatCount < 1 || req.SeatCount > 1000 {
			return nil, nil, BadAuthRequest("请选择会员套餐及有效席位数")
		}
		var plan model.MembershipPlan
		if err = json.Unmarshal([]byte(product.MembershipSnapshotJSON), &plan); err != nil {
			return nil, nil, err
		}
		if !plan.CreditsAtPurchase {
			return nil, nil, BadAuthRequest("此套餐未开放团队购买")
		}
		usage, err := s.repo.TeamSeatUsage(team.ID, time.Now().UTC())
		if err != nil {
			return nil, nil, err
		}
		if req.SeatRenewalID != "" {
			found := false
			for _, g := range usage.Grants {
				if g.PaymentOrderID == req.SeatRenewalID {
					found = true
					break
				}
			}
			if !found {
				return nil, nil, BadAuthRequest("请选择本团队有效的席位订单")
			}
		} else if usage.Capacity == 0 && int64(req.SeatCount) < max(int64(2), usage.Used) {
			return nil, nil, BadAuthRequest("首次购买至少两席，并须覆盖现有成员")
		}
		if product.AmountFen <= 0 || product.AmountFen > 100_000_000/int64(req.SeatCount) {
			return nil, nil, BadAuthRequest("订单金额超出可支付范围")
		}
		product.Kind = model.TopupProductKindTeamSeats
		product.AmountFen *= int64(req.SeatCount)
		product.CreditsMicrocredits = product.AmountFen * model.MicrocreditsPerCNYFen
		product.Name = fmt.Sprintf("%s · %d 席", product.Name, req.SeatCount)
	} else if req.SeatCount != 0 || req.SeatRenewalID != "" {
		return nil, nil, BadAuthRequest("请选择要购买席位的团队")
	}
	if product.Kind == model.TopupProductKindStudioPass {
		if err := s.RequireFeature(FeatureCustomChannels); err != nil {
			return nil, nil, err
		}
	}
	if (req.TeamID != "" || req.ExpectedAmountFen != 0) && product.AmountFen != req.ExpectedAmountFen {
		return nil, nil, NewAppError(http.StatusConflict, "套餐价格已变更，请重新确认")
	}
	return product, nil, nil
}

func (s *Service) prepareVideoTemplatePurchase(userID string, input WorkbenchTaskInput) (*model.TopupProduct, *repository.TemplateTaskSnapshot, error) {
	if input.Kind != WorkbenchKindVideo || strings.TrimSpace(input.ToolID) == "" || input.PresetID == "" || input.Workbench != nil || input.Batch != nil || input.EcommerceProjectID != "" {
		return nil, nil, BadAuthRequest("请选择单条视频模板及预设")
	}
	tool, _, err := s.repo.WorkbenchToolAndPreset(input.ToolID, input.PresetID, true)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil, NotFound("视频模板已下架")
	}
	if err != nil {
		return nil, nil, err
	}
	if tool.Kind != WorkbenchKindVideo {
		return nil, nil, BadAuthRequest("请选择视频模板")
	}
	spec, err := s.preparePricedWorkbenchTask(userID, input)
	if err != nil {
		return nil, nil, err
	}
	fen := (spec.Billing.AmountMicrocredits + model.MicrocreditsPerCNYFen - 1) / model.MicrocreditsPerCNYFen
	product := model.TopupProduct{ID: tool.ID, Name: tool.Name + " · 1 条视频", Kind: model.TopupProductKindTemplateVideo, Enabled: true, Currency: "CNY", AmountFen: fen, CreditsMicrocredits: fen * model.MicrocreditsPerCNYFen}
	return &product, spec, nil
}

func (s *Service) preparePricedWorkbenchTask(userID string, input WorkbenchTaskInput) (*repository.TemplateTaskSnapshot, error) {
	if err := s.RequireStorageWritable(userID); err != nil {
		return nil, err
	}
	prep := &creationTaskPreparation{}
	task, err := s.workbenchTask(userID, input, "", "", prep)
	if err != nil {
		return nil, err
	}
	b := prep.Order
	if b == nil || b.AmountMicrocredits <= 0 || b.AmountMicrocredits > 100_000_000*model.MicrocreditsPerCNYFen {
		return nil, BadAuthRequest("请选择有站内报价的生成模型")
	}
	policy, err := s.RuntimePolicy()
	if err != nil {
		return nil, err
	}
	var config map[string]any
	if err = json.Unmarshal([]byte(task.InputJSON), &config); err != nil {
		return nil, err
	}
	if err = s.protectTaskSecrets(config); err != nil {
		return nil, err
	}
	encoded, err := json.Marshal(config)
	if err != nil {
		return nil, err
	}
	task.InputJSON, task.BillingOrderID, task.AuthorizedChargeMicrocredits = string(encoded), b.ID, b.AmountMicrocredits
	if err := checkTaskStorage(s.repo, task, policy.Resource); err != nil {
		return nil, err
	}
	b.ChargeLimitSet, b.ChargeLimitMicrocredits = true, b.AmountMicrocredits
	return &repository.TemplateTaskSnapshot{Task: *task, Billing: *b}, nil
}

func (s *Service) settleVerifiedPurchase(order *model.PaymentOrder, evidence repository.PaymentEvidence) (*model.PaymentOrder, bool, error) {
	if order.ProductKind != model.TopupProductKindTemplateVideo {
		return s.repo.CompletePaymentOrder(order.ProviderID, order.MerchantOrderNo, evidence)
	}
	policy, err := s.RuntimePolicy()
	if err != nil {
		return nil, false, err
	}
	enabled, err := s.FeatureEnabled(FeatureVideoWorkbench)
	if err != nil {
		return nil, false, err
	}
	if err = s.RequireStorageWritable(order.UserID); err != nil {
		var storage *kernel.AppError
		if !errors.As(err, &storage) || storage.Code != kernel.CodeStorageReadOnly {
			return nil, false, err
		}
		enabled = false
	}
	s.storageMu.Lock()
	completed, granted, err := s.repo.SettleVerifiedPurchase(order.ProviderID, order.MerchantOrderNo, evidence, func(repo *repository.Repository, task *model.Task) (int, bool, error) {
		if !enabled {
			return 0, false, nil
		}
		err := checkTaskStorage(repo, task, policy.Resource)
		var quota *kernel.AppError
		if errors.As(err, &quota) && quota.Code == kernel.CodeQuotaExceeded {
			return 0, false, nil
		}
		return policy.Task.ActiveTaskLimit, err == nil, err
	})
	s.storageMu.Unlock()
	if err == nil && granted && !completed.TemplateCreditReturned {
		s.wakeTaskDispatcher()
	}
	return completed, granted, err
}

func (s *Service) VideoTemplateQuote(userID string, input WorkbenchTaskInput) (map[string]int64, error) {
	p, spec, err := s.prepareVideoTemplatePurchase(userID, input)
	if err != nil {
		return nil, err
	}
	return map[string]int64{"amountFen": p.AmountFen, "microcredits": spec.Billing.AmountMicrocredits}, nil
}

func (s *Service) TeamSeats(userID, teamID string) (*repository.TeamSeatUsage, error) {
	if _, err := s.requireTeamMember(userID, teamID, true); err != nil {
		return nil, err
	}
	return s.repo.TeamSeatUsage(teamID, time.Now().UTC())
}
