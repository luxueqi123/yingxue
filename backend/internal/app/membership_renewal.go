package app

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"

	"gorm.io/gorm"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/repository"
	sdk "infinite-canvas/backend/payment-sdk"
)

const renewalProviderID = "paypal-checkout"

type RenewalQuote struct {
	AmountFen             int64  `json:"amountFen"`
	Currency              string `json:"currency"`
	SettlementAmountMinor int64  `json:"settlementAmountMinor"`
	SettlementCurrency    string `json:"settlementCurrency"`
	Months                int    `json:"months"`
}
type RenewalRequest struct {
	ProductID                     string `json:"productId"`
	ExpectedAmountFen             int64  `json:"expectedAmountFen"`
	ExpectedSettlementAmountMinor int64  `json:"expectedSettlementAmountMinor"`
	Currency                      string `json:"currency"`
	IdempotencyKey                string `json:"idempotencyKey"`
}

type renewalChannel struct {
	provider sdk.SubscriptionProvider
	config   *model.PaymentProviderConfig
	values   sdk.Config
}

// Existing signed agreements retain their exact configuration after merchant rotation.
func (s *Service) renewalChannel(configID string) (*renewalChannel, error) {
	provider, exists := s.paymentRegistry.Get(renewalProviderID)
	if !exists {
		return nil, nil
	}
	runtime, ok := provider.(sdk.SubscriptionProvider)
	if !ok {
		return nil, nil
	}
	var config *model.PaymentProviderConfig
	var err error
	if configID == "" {
		view, current, err := s.paymentProviderView(provider.Descriptor())
		if err != nil {
			return nil, err
		}
		if !view.Enabled || !view.Configured {
			return nil, nil
		}
		config = current
	} else {
		config, err = s.repo.PaymentProviderConfig(configID)
		if err != nil {
			return nil, err
		}
		if config.ProviderID != renewalProviderID {
			return nil, repository.ErrPaymentEvidenceMismatch
		}
	}
	values, err := s.decryptPaymentConfig(config)
	if err != nil {
		return nil, err
	}
	if values["subscriptionsEnabled"] != "true" || strings.TrimSpace(values["subscriptionWebhookId"]) == "" {
		return nil, nil
	}
	return &renewalChannel{runtime, config, values}, nil
}

func (s *Service) renewalOffer(actor *model.User, productID string) (*model.TopupProduct, *renewalChannel, *RenewalQuote, int64, error) {
	if actor == nil || actor.ID == "" {
		return nil, nil, nil, 0, Unauthorized("请先登录")
	}
	if err := s.RequireFeature(FeatureCredits); err != nil {
		return nil, nil, nil, 0, err
	}
	product, err := s.repo.TopupProduct(productID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil, nil, 0, NotFound("会员套餐不存在")
	}
	if err != nil {
		return nil, nil, nil, 0, err
	}
	if product.Kind != model.TopupProductKindMembership || !product.Enabled || product.AmountFen <= 0 {
		return nil, nil, nil, 0, BadAuthRequest("请选择已上架的创作会员套餐")
	}
	channel, err := s.renewalChannel("")
	if err != nil {
		return nil, nil, nil, 0, err
	}
	if channel == nil {
		return nil, nil, nil, 0, Forbidden("当前没有已开通的自动续费渠道")
	}
	rate, err := s.paymentRateMicros()
	if err != nil {
		return nil, nil, nil, 0, err
	}
	charge, applied, err := convertPaymentAmount(product.AmountFen, product.Currency, "USD", rate)
	if err != nil {
		return nil, nil, nil, 0, err
	}
	return product, channel, &RenewalQuote{product.AmountFen, product.Currency, charge, "USD", product.MembershipMonths}, applied, nil
}

func (s *Service) MembershipRenewalQuote(actor *model.User, productID string) (*RenewalQuote, error) {
	_, _, quote, _, err := s.renewalOffer(actor, productID)
	return quote, err
}

func (s *Service) StartMembershipRenewal(ctx context.Context, actor *model.User, req RenewalRequest) (*model.MembershipRenewal, error) {
	product, channel, quote, rate, err := s.renewalOffer(actor, req.ProductID)
	if err != nil {
		return nil, err
	}
	key := strings.TrimSpace(req.IdempotencyKey)
	if len(key) == 0 || len(key) > 120 {
		return nil, BadAuthRequest("续费授权请求标识无效")
	}
	if req.ExpectedAmountFen != quote.AmountFen || req.ExpectedSettlementAmountMinor != quote.SettlementAmountMinor || req.Currency != quote.SettlementCurrency {
		return nil, NewAppError(http.StatusConflict, "续费价格已更新，请重新确认")
	}
	now := time.Now().UTC()
	row, err := s.repo.ReserveMembershipRenewal(&model.MembershipRenewal{ID: newID(), UserID: actor.ID, IdempotencyKey: key, ActiveUser: &actor.ID, ProductID: product.ID, PlanName: product.Name, Months: product.MembershipMonths, PlanSnapshot: product.MembershipSnapshotJSON, CreditsMicrocredits: product.CreditsMicrocredits, AmountFen: quote.AmountFen, Currency: quote.Currency, SettlementAmountMinor: quote.SettlementAmountMinor, SettlementCurrency: quote.SettlementCurrency, ExchangeRateMicros: rate, ConfigID: channel.config.ID, ConfigVersion: channel.config.Version, PluginVersion: channel.config.PluginVersion, Status: "CREATING", CreatedAt: now, SyncAfter: now})
	if errors.Is(err, repository.ErrMembershipRenewalConflict) {
		return nil, NewAppError(http.StatusConflict, err.Error())
	}
	if err != nil || row.SubscriptionID != nil || row.Status != "CREATING" {
		return row, err
	}
	return s.createRemoteRenewal(ctx, row)
}

func (s *Service) createRemoteRenewal(ctx context.Context, row *model.MembershipRenewal) (*model.MembershipRenewal, error) {
	channel, err := s.renewalChannel(row.ConfigID)
	if err != nil {
		return nil, err
	}
	if channel == nil {
		return nil, Forbidden("签约渠道不可用")
	}
	base, err := url.Parse(channel.values["publicBaseUrl"])
	if err != nil || base.Scheme != "https" || base.Host == "" || base.User != nil {
		return nil, BadAuthRequest("PayPal 公网回站地址无效")
	}
	base.Path, base.RawPath, base.Fragment = "/pricing", "", ""
	base.RawQuery = url.Values{"renewal": {row.ID}}.Encode()
	req := sdk.CreateSubscriptionRequest{AgreementID: row.ID, PlanKey: row.ProductID, Name: row.PlanName, Months: row.Months, AmountMinor: row.SettlementAmountMinor, Currency: row.SettlementCurrency, ReturnURL: base.String(), CancelURL: base.String(), StartTime: row.StartsAt}
	result, err := channel.provider.CreateSubscription(ctx, channel.values, req)
	if err != nil {
		return nil, err
	}
	if result.SubscriptionID == "" || result.AgreementID != row.ID || result.PlanID == "" || result.Status != "APPROVAL_PENDING" || result.ApprovalURL == "" {
		return nil, repository.ErrPaymentEvidenceMismatch
	}
	row.SubscriptionID, row.ProviderPlanID, row.Status, row.ApprovalURL, row.NextBillingAt = &result.SubscriptionID, result.PlanID, result.Status, result.ApprovalURL, result.NextBillingAt
	if err := s.repo.AttachRenewalApproval(row); err != nil {
		return nil, err
	}
	return row, nil
}

func (s *Service) RefreshMembershipRenewal(ctx context.Context, actor *model.User, id string, cancel bool) (*model.MembershipRenewal, error) {
	if actor == nil || actor.ID == "" {
		return nil, Unauthorized("请先登录")
	}
	row, err := s.repo.RenewalForUser(actor.ID, id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, NotFound("续费协议不存在")
	}
	if err != nil {
		return nil, err
	}
	if row.SubscriptionID == nil && cancel {
		abandoned, err := s.repo.CancelUnapprovedRenewal(actor.ID, id)
		if err != nil {
			return nil, err
		}
		if abandoned || row.Status == "CANCELLED" {
			return s.repo.RenewalForUser(actor.ID, id)
		}
		row, err = s.repo.RenewalForUser(actor.ID, id)
		if err != nil {
			return nil, err
		}
	}
	if row.SubscriptionID == nil && row.Status == "CANCELLED" {
		return row, nil
	}
	if row.SubscriptionID == nil {
		if row, err = s.createRemoteRenewal(ctx, row); err != nil {
			return nil, err
		}
	}
	channel, err := s.renewalChannel(row.ConfigID)
	if err != nil {
		return nil, err
	}
	if channel == nil {
		return nil, Forbidden("签约渠道不可用")
	}
	if cancel && row.ActiveUser != nil {
		current, err := channel.provider.QuerySubscription(ctx, channel.values, sdk.SubscriptionRequest{AgreementID: row.ID, SubscriptionID: *row.SubscriptionID})
		if err != nil {
			return nil, err
		}
		if current.SubscriptionID != *row.SubscriptionID || current.AgreementID != row.ID || current.PlanID != row.ProviderPlanID {
			return nil, repository.ErrPaymentEvidenceMismatch
		}
		if current.Status != "CANCELLED" && current.Status != "EXPIRED" {
			if err := channel.provider.CancelSubscription(ctx, channel.values, sdk.SubscriptionRequest{AgreementID: row.ID, SubscriptionID: *row.SubscriptionID}); err != nil {
				return nil, err
			}
		}
	}
	if err := s.syncMembershipRenewal(ctx, row, channel, nil); err != nil {
		return nil, err
	}
	return s.repo.RenewalForUser(actor.ID, id)
}

func (s *Service) syncMembershipRenewal(ctx context.Context, row *model.MembershipRenewal, channel *renewalChannel, notice *sdk.SubscriptionNotification) error {
	checked := time.Now().UTC()
	current, err := channel.provider.QuerySubscription(ctx, channel.values, sdk.SubscriptionRequest{AgreementID: row.ID, SubscriptionID: *row.SubscriptionID})
	if err != nil {
		return err
	}
	if current.SubscriptionID != *row.SubscriptionID || current.AgreementID != row.ID || current.PlanID != row.ProviderPlanID {
		return repository.ErrPaymentEvidenceMismatch
	}
	switch current.Status {
	case "APPROVAL_PENDING", "APPROVED", "ACTIVE", "SUSPENDED", "CANCELLED", "EXPIRED":
	default:
		return repository.ErrPaymentEvidenceMismatch
	}
	start := row.CreatedAt.Add(-time.Minute)
	if row.LastCheckedAt != nil {
		if overlap := row.LastCheckedAt.Add(-30 * 24 * time.Hour); overlap.After(start) {
			start = overlap
		}
	}
	if notice != nil && !notice.PaidAt.IsZero() && notice.PaidAt.Before(start) {
		start = notice.PaidAt.Add(-time.Minute)
	}
	var receipts []repository.MembershipRenewalReceipt
	found := notice == nil || notice.TransactionID == ""
	for start.Before(checked) && current.Status != "APPROVAL_PENDING" {
		end := start.Add(30 * 24 * time.Hour)
		if end.After(checked) {
			end = checked
		}
		list, err := channel.provider.SubscriptionTransactions(ctx, channel.values, sdk.SubscriptionTransactionsRequest{AgreementID: row.ID, SubscriptionID: *row.SubscriptionID, StartTime: start, EndTime: end})
		if err != nil {
			return err
		}
		for _, item := range list.Transactions {
			if item.Status == "REFUNDED" || item.Status == "PARTIALLY_REFUNDED" || item.Status == "REVERSED" {
				if err := s.repo.RecordRenewalReversal(row.ID, item.TransactionID, "query:"+item.Status+":"+item.TransactionID, item.Status); err != nil {
					return err
				}
				if notice != nil && notice.TransactionID == item.TransactionID {
					found = true
				}
				continue
			}
			if item.Status != "COMPLETED" {
				continue
			}
			receipts = append(receipts, repository.MembershipRenewalReceipt{ID: item.TransactionID, Currency: item.Currency, AmountMinor: item.AmountMinor, PaidAt: item.PaidAt})
			if notice != nil && notice.TransactionID == item.TransactionID {
				found = true
			}
		}
		start = end
	}
	if !found {
		return NewAppError(http.StatusServiceUnavailable, "PayPal 实收交易尚未出现在订阅账单中")
	}
	sort.SliceStable(receipts, func(i, j int) bool { return receipts[i].PaidAt.Before(receipts[j].PaidAt) })
	return s.repo.ApplyRenewalReceipts(row.ID, current.SubscriptionID, current.PlanID, current.Status, current.NextBillingAt, receipts, checked)
}

func (s *Service) AcceptMembershipRenewalNotification(ctx context.Context, headers http.Header, raw []byte) error {
	var envelope struct {
		EventType string `json:"event_type"`
		Resource  struct {
			ID                 string `json:"id"`
			SaleID             string `json:"sale_id"`
			BillingAgreementID string `json:"billing_agreement_id"`
		} `json:"resource"`
	}
	if err := json.Unmarshal(raw, &envelope); err != nil {
		return BadAuthRequest("订阅通知格式无效")
	}
	id := envelope.Resource.BillingAgreementID
	if strings.HasPrefix(envelope.EventType, "BILLING.SUBSCRIPTION.") {
		id = envelope.Resource.ID
	}
	var row *model.MembershipRenewal
	var err error
	if id != "" {
		row, err = s.repo.RenewalByProviderID(id)
	} else if strings.HasPrefix(envelope.EventType, "PAYMENT.SALE.") {
		row, err = s.repo.RenewalForSale(firstNonEmpty(envelope.Resource.SaleID, envelope.Resource.ID))
	}
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	configID := ""
	if err == nil && row != nil {
		configID = row.ConfigID
	}
	channel, err := s.renewalChannel(configID)
	if err != nil {
		return err
	}
	if channel == nil {
		return Forbidden("签约渠道不可用")
	}
	notice, err := channel.provider.VerifySubscriptionNotification(ctx, channel.values, headers, raw)
	if err != nil || notice.EventID == "" || notice.EventType != envelope.EventType {
		return BadAuthRequest("PayPal 订阅通知验签失败")
	}
	if notice.Ignored {
		return nil
	}
	if id != "" && notice.SubscriptionID != id {
		return repository.ErrPaymentEvidenceMismatch
	}
	row, err = s.repo.RenewalByProviderID(notice.SubscriptionID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return NotFound("订阅尚未绑定")
	}
	if err != nil {
		return err
	}
	if row.ConfigID != channel.config.ID {
		return repository.ErrPaymentEvidenceMismatch
	}
	switch notice.EventType {
	case "PAYMENT.SALE.REFUNDED", "PAYMENT.SALE.REVERSED":
		return s.repo.RecordRenewalReversal(row.ID, notice.TransactionID, notice.EventID, strings.TrimPrefix(notice.EventType, "PAYMENT.SALE."))
	}
	return s.syncMembershipRenewal(ctx, row, channel, &notice)
}

func (s *Service) syncDueMembershipRenewals(ctx context.Context) {
	after := ""
	for ctx.Err() == nil {
		rows, err := s.repo.DueMembershipRenewals(time.Now().UTC(), after)
		if err != nil {
			slog.Error("membership renewal scan failed", "error", err)
			return
		}
		for i := range rows {
			row := &rows[i]
			channel, err := s.renewalChannel(row.ConfigID)
			if err == nil && channel != nil {
				err = s.syncMembershipRenewal(ctx, row, channel, nil)
			}
			if err != nil {
				slog.Error("membership renewal reconciliation failed", "agreement", row.ID, "error", err)
			}
		}
		if len(rows) < 50 {
			return
		}
		after = rows[len(rows)-1].ID
	}
}
