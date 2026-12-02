package paymentplugins

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	sdk "infinite-canvas/backend/payment-sdk"
)

var (
	paypalSubscriptionID = regexp.MustCompile(`^I-[A-Z0-9]{1,30}$`)
	paypalPlanID         = regexp.MustCompile(`^P-[A-Z0-9]{1,30}$`)
)

const paypalSubscriptionsPath = "/v1/billing/subscriptions"

type paypalLink struct {
	Rel  string `json:"rel"`
	Href string `json:"href"`
}
type recurringCycle struct {
	Tenure      string `json:"tenure_type"`
	Sequence    int    `json:"sequence"`
	TotalCycles int    `json:"total_cycles"`
	Frequency   struct {
		Unit  string `json:"interval_unit"`
		Count int    `json:"interval_count"`
	} `json:"frequency"`
	Pricing struct {
		Price paypalMoney `json:"fixed_price"`
	} `json:"pricing_scheme"`
}
type paypalBillingPlan struct {
	ID          string           `json:"id,omitempty"`
	ProductID   string           `json:"product_id"`
	Name        string           `json:"name"`
	Status      string           `json:"status"`
	Cycles      []recurringCycle `json:"billing_cycles"`
	Preferences struct {
		AutoBill         bool         `json:"auto_bill_outstanding"`
		FailureThreshold int          `json:"payment_failure_threshold"`
		SetupFee         *paypalMoney `json:"setup_fee,omitempty"`
	} `json:"payment_preferences"`
	Taxes *struct {
		Percentage string `json:"percentage"`
	} `json:"taxes,omitempty"`
}

func (plan paypalBillingPlan) matches(product string, r sdk.CreateSubscriptionRequest) bool {
	if !paypalPlanID.MatchString(plan.ID) || plan.ProductID != product || plan.Status != "ACTIVE" || len(plan.Cycles) != 1 || plan.Preferences.AutoBill || plan.Preferences.FailureThreshold != 1 {
		return false
	}
	if fee := plan.Preferences.SetupFee; fee != nil {
		v, err := parseYuanToFen(fee.Value)
		if err != nil || v != 0 {
			return false
		}
	}
	if plan.Taxes != nil {
		v, err := parseYuanToFen(plan.Taxes.Percentage)
		if err != nil || v != 0 {
			return false
		}
	}
	c := plan.Cycles[0]
	amount, err := parseYuanToFen(c.Pricing.Price.Value)
	return c.Sequence == 1 && c.Tenure == "REGULAR" && c.TotalCycles == 0 && c.Frequency.Unit == "MONTH" && c.Frequency.Count == r.Months && c.Pricing.Price.Currency == r.Currency && err == nil && amount == r.AmountMinor
}

// A product for each immutable site quote lets different buyers reuse a billing plan even after the request-id retention window.
func (p *PayPalProvider) billingPlan(ctx context.Context, c Config, token string, r sdk.CreateSubscriptionRequest) (string, error) {
	quote := fmt.Sprintf("%s|%s|%s|%d|%d", paypalTag(c), r.PlanKey, r.Currency, r.Months, r.AmountMinor)
	product := "PROD-" + strings.ToUpper(paypalRequestID("product", quote))
	var item struct {
		ID string `json:"id"`
	}
	path := "/v1/catalogs/products"
	err := p.api(ctx, token, http.MethodGet, path+"/"+product, "", nil, &item)
	var failure *paypalFailure
	if errors.As(err, &failure) && failure.status == 404 {
		err = p.api(ctx, token, http.MethodPost, path, paypalRequestID("create-product", quote), map[string]string{"id": product, "name": r.Name, "type": "SERVICE"}, &item)
	}
	if err != nil {
		return "", err
	}
	if item.ID != product {
		return "", errors.New("PayPal 订阅商品与本站报价不符")
	}
	const plans = "/v1/billing/plans"
	var list struct {
		Plans []struct {
			ID     string `json:"id"`
			Status string `json:"status"`
		} `json:"plans"`
	}
	if err := p.api(ctx, token, http.MethodGet, plans+"?product_id="+product+"&page_size=20", "", nil, &list); err != nil {
		return "", err
	}
	for _, entry := range list.Plans {
		if entry.Status != "ACTIVE" || !paypalPlanID.MatchString(entry.ID) {
			continue
		}
		var existing paypalBillingPlan
		if err := p.api(ctx, token, http.MethodGet, plans+"/"+entry.ID, "", nil, &existing); err != nil {
			return "", err
		}
		if existing.ID == entry.ID && existing.matches(product, r) {
			return existing.ID, nil
		}
	}
	cycle := recurringCycle{Sequence: 1, Tenure: "REGULAR"}
	cycle.Frequency.Unit = "MONTH"
	cycle.Frequency.Count = r.Months
	cycle.Pricing.Price = paypalMoney{Currency: r.Currency, Value: formatFen(r.AmountMinor)}
	plan := paypalBillingPlan{ProductID: product, Name: r.Name, Status: "ACTIVE", Cycles: []recurringCycle{cycle}}
	plan.Preferences.FailureThreshold = 1
	var created paypalBillingPlan
	if err := p.api(ctx, token, http.MethodPost, plans, paypalRequestID("create-plan", quote), plan, &created); err != nil {
		return "", err
	}
	if !created.matches(product, r) {
		return "", errors.New("PayPal 未返回匹配的周期、价格和结算规则")
	}
	return created.ID, nil
}

type paypalSubscription struct {
	ID          string       `json:"id"`
	PlanID      string       `json:"plan_id"`
	Status      string       `json:"status"`
	Custom      string       `json:"custom_id"`
	Links       []paypalLink `json:"links"`
	BillingInfo struct {
		Next *time.Time `json:"next_billing_time"`
	} `json:"billing_info"`
}

func (s paypalSubscription) result(c Config, id, agreement string) (sdk.SubscriptionResult, error) {
	if !paypalSubscriptionID.MatchString(s.ID) || (id != "" && id != s.ID) || !paypalPlanID.MatchString(s.PlanID) || agreement == "" || s.Custom != paypalTag(c)+agreement {
		return sdk.SubscriptionResult{}, errors.New("PayPal 订阅身份与本站签约记录不符")
	}
	result := sdk.SubscriptionResult{SubscriptionID: s.ID, PlanID: s.PlanID, Status: s.Status, AgreementID: agreement, NextBillingAt: s.BillingInfo.Next}
	switch s.Status {
	case "APPROVAL_PENDING":
		for _, link := range s.Links {
			u, err := url.Parse(link.Href)
			if link.Rel == "approve" && err == nil && u.Scheme == "https" && u.User == nil && (u.Host == "www.paypal.com" || u.Host == "paypal.com") && u.Fragment == "" {
				result.ApprovalURL = link.Href
				break
			}
		}
		if result.ApprovalURL == "" {
			return sdk.SubscriptionResult{}, errors.New("PayPal 未返回商户所属正式签约链接")
		}
	case "APPROVED", "ACTIVE", "SUSPENDED", "CANCELLED", "EXPIRED":
	default:
		return sdk.SubscriptionResult{}, errors.New("未知的 PayPal 订阅状态")
	}
	return result, nil
}
func (p *PayPalProvider) CreateSubscription(ctx context.Context, c Config, r sdk.CreateSubscriptionRequest) (sdk.SubscriptionResult, error) {
	var zero sdk.SubscriptionResult
	if c["subscriptionsEnabled"] != "true" || !paypalID.MatchString(c["subscriptionWebhookId"]) || c["subscriptionWebhookId"] == c["webhookId"] {
		return zero, errors.New("商户尚未启用周期收款")
	}
	if strings.TrimSpace(r.AgreementID) == "" || len(paypalTag(c)+r.AgreementID) > 127 || r.PlanKey == "" || strings.TrimSpace(r.Name) == "" || len([]rune(r.Name)) > 127 || r.Currency != "USD" || r.AmountMinor <= 0 || r.Months < 1 || r.Months > 12 {
		return zero, errors.New("PayPal 签约报价缺少产品、有效美元金额或计费周期")
	}
	base, err := url.Parse(c["publicBaseUrl"])
	if err != nil {
		return zero, err
	}
	for _, raw := range []string{r.ReturnURL, r.CancelURL} {
		u, err := url.Parse(raw)
		if err != nil || u.Scheme != "https" || u.User != nil || !strings.EqualFold(u.Host, base.Host) || u.Fragment != "" {
			return zero, errors.New("PayPal 订阅返回地址与本站不符")
		}
	}
	token, err := p.token(ctx, c)
	if err != nil {
		return zero, err
	}
	planID, err := p.billingPlan(ctx, c, token, r)
	if err != nil {
		return zero, err
	}
	body := map[string]any{"plan_id": planID, "custom_id": paypalTag(c) + r.AgreementID, "application_context": map[string]string{"shipping_preference": "NO_SHIPPING", "user_action": "SUBSCRIBE_NOW", "return_url": r.ReturnURL, "cancel_url": r.CancelURL}}
	if r.StartTime != nil {
		body["start_time"] = r.StartTime.UTC().Format(time.RFC3339)
	}
	var response paypalSubscription
	if err := p.api(ctx, token, http.MethodPost, paypalSubscriptionsPath, paypalRequestID("subscribe", paypalTag(c)+r.AgreementID), body, &response); err != nil {
		return zero, err
	}
	if response.PlanID != planID {
		return zero, errors.New("PayPal 签约计费方案不符")
	}
	return response.result(c, "", r.AgreementID)
}
func (p *PayPalProvider) getSubscription(ctx context.Context, c Config, token string, r sdk.SubscriptionRequest) (sdk.SubscriptionResult, error) {
	if r.AgreementID == "" || !paypalSubscriptionID.MatchString(r.SubscriptionID) {
		return sdk.SubscriptionResult{}, errors.New("PayPal 签约编号无效")
	}
	var s paypalSubscription
	if err := p.api(ctx, token, http.MethodGet, paypalSubscriptionsPath+"/"+r.SubscriptionID, "", nil, &s); err != nil {
		return sdk.SubscriptionResult{}, err
	}
	return s.result(c, r.SubscriptionID, r.AgreementID)
}
func (p *PayPalProvider) QuerySubscription(ctx context.Context, c Config, r sdk.SubscriptionRequest) (sdk.SubscriptionResult, error) {
	token, err := p.token(ctx, c)
	if err != nil {
		return sdk.SubscriptionResult{}, err
	}
	return p.getSubscription(ctx, c, token, r)
}
func (p *PayPalProvider) CancelSubscription(ctx context.Context, c Config, r sdk.SubscriptionRequest) error {
	token, err := p.token(ctx, c)
	if err != nil {
		return err
	}
	existing, err := p.getSubscription(ctx, c, token, r)
	if err != nil {
		return err
	}
	if existing.Status == "CANCELLED" || existing.Status == "EXPIRED" {
		return nil
	}
	return p.api(ctx, token, http.MethodPost, paypalSubscriptionsPath+"/"+r.SubscriptionID+"/cancel", paypalRequestID("cancel-subscription", r.SubscriptionID), map[string]string{"reason": "Customer cancelled automatic renewal"}, nil)
}
