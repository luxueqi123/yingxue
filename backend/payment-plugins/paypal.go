package paymentplugins

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

const (
	ProviderPayPalCheckout = "paypal-checkout"
	PluginPayPal           = "yingxue-payment-paypal"
	paypalAPI              = "https://api-m.paypal.com"
)

var paypalID = regexp.MustCompile(`^[A-Za-z0-9]{1,50}$`)

type PayPalProvider struct {
	client *http.Client
	now    func() time.Time
}

func NewPayPalProvider(client *http.Client) *PayPalProvider {
	if client == nil {
		client = http.DefaultClient
	}
	httpClient := *client
	httpClient.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return &PayPalProvider{client: &httpClient, now: time.Now}
}

func (p *PayPalProvider) Descriptor() Descriptor {
	return Descriptor{ID: ProviderPayPalCheckout, PluginID: PluginPayPal, PluginVersion: "1.1.0",
		Name: "PayPal", Icon: "brand:paypal", CheckoutMode: "redirect", IdentityFields: []string{"merchantId", "clientId"},
		NotificationSuccess: NotificationResponse{Status: 200, ContentType: "text/plain; charset=utf-8", Body: "ok"},
		NotificationFailure: NotificationResponse{Status: 400, ContentType: "text/plain; charset=utf-8", Body: "invalid notification"}}
}

func validatePayPalFields(c Config) error {
	if strings.TrimSpace(c["clientId"]) == "" || strings.TrimSpace(c["clientSecret"]) == "" ||
		!paypalID.MatchString(c["merchantId"]) || !paypalID.MatchString(c["webhookId"]) {
		return errors.New("PayPal 需要商户 ID、Live 应用的 Client ID、Client Secret 和 Webhook ID")
	}
	u, err := url.Parse(c["publicBaseUrl"])
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" || u.RawQuery != "" || c["settlementCurrency"] != "USD" {
		return errors.New("PayPal 配置需要 HTTPS 公网地址和 USD 结算货币")
	}
	return nil
}

func (p *PayPalProvider) ValidateConfig(c Config) error {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	token, err := p.token(ctx, c)
	if err != nil {
		return fmt.Errorf("PayPal Live 应用凭据校验失败：%w", err)
	}
	base := strings.TrimRight(c["publicBaseUrl"], "/") + "/api/payments/notify/"
	if err := p.validateWebhook(ctx, token, c["webhookId"], base+ProviderPayPalCheckout, []string{"CHECKOUT.ORDER.APPROVED", "PAYMENT.CAPTURE.COMPLETED"}); err != nil {
		return err
	}
	if c["subscriptionsEnabled"] == "true" {
		if !paypalID.MatchString(c["subscriptionWebhookId"]) || c["subscriptionWebhookId"] == c["webhookId"] {
			return errors.New("自动续费需要独立的订阅 Webhook ID")
		}
		return p.validateWebhook(ctx, token, c["subscriptionWebhookId"], base+"paypal-subscriptions", subscriptionWebhookEvents)
	}
	return nil
}

func (p *PayPalProvider) validateWebhook(ctx context.Context, token, id, wantURL string, required []string) error {
	var webhook struct {
		ID     string `json:"id"`
		URL    string `json:"url"`
		Events []struct {
			Name   string `json:"name"`
			Status string `json:"status"`
		} `json:"event_types"`
	}
	if err := p.api(ctx, token, http.MethodGet, "/v1/notifications/webhooks/"+id, "", nil, &webhook); err != nil {
		return fmt.Errorf("PayPal Live 应用无法读取这个 Webhook：%w", err)
	}
	if webhook.ID != id || webhook.URL != wantURL {
		return errors.New("PayPal Live 应用中的 Webhook ID 或通知地址与站点配置不一致")
	}
	events := make(map[string]bool)
	for _, event := range webhook.Events {
		if event.Status == "" || event.Status == "ENABLED" {
			events[event.Name] = true
		}
	}
	for _, name := range required {
		if !events["*"] && !events[name] {
			return fmt.Errorf("PayPal Webhook 尚未订阅 %s", name)
		}
	}
	return nil
}

type paypalFailure struct {
	name   string
	issue  string
	status int
}

func (e *paypalFailure) Error() string {
	return fmt.Sprintf("PayPal 请求失败（HTTP %d，%s %s）", e.status, e.name, e.issue)
}
func (e *paypalFailure) Is(target error) bool {
	return target == ErrOrderNotFound && e.status == 404 && e.name == "RESOURCE_NOT_FOUND"
}

// The live REST origin is fixed. Neither a merchant setting nor a callback link supplies a request destination.
func (p *PayPalProvider) send(req *http.Request, output any) error {
	resp, err := p.client.Do(req)
	if err != nil {
		return &ProviderError{Code: "paypal_transport_error", Message: "连接 PayPal 失败", Temporary: true, Cause: err}
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, (4<<20)+1))
	if err != nil {
		return err
	}
	if len(raw) > 4<<20 {
		return errors.New("PayPal 响应超过大小限制")
	}
	if resp.StatusCode == http.StatusNoContent && output == nil {
		return nil
	}
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		var envelope struct {
			Name    string `json:"name"`
			Details []struct {
				Issue string `json:"issue"`
			} `json:"details"`
		}
		_ = json.Unmarshal(raw, &envelope)
		failure := &paypalFailure{name: envelope.Name, status: resp.StatusCode}
		if len(envelope.Details) > 0 {
			failure.issue = envelope.Details[0].Issue
		}
		return failure
	}
	return json.Unmarshal(raw, output)
}

func (p *PayPalProvider) token(ctx context.Context, c Config) (string, error) {
	if err := validatePayPalFields(c); err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, paypalAPI+"/v1/oauth2/token", strings.NewReader("grant_type=client_credentials"))
	if err != nil {
		return "", err
	}
	req.SetBasicAuth(c["clientId"], c["clientSecret"])
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	var t struct {
		Token string `json:"access_token"`
		Kind  string `json:"token_type"`
	}
	if err := p.send(req, &t); err != nil {
		return "", err
	}
	if t.Token == "" || !strings.EqualFold(t.Kind, "Bearer") {
		return "", errors.New("PayPal 未颁发访问令牌")
	}
	return t.Token, nil
}

func (p *PayPalProvider) api(ctx context.Context, token, method, path, requestID string, body, result any) error {
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return err
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, paypalAPI+path, reader)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if requestID != "" {
		req.Header.Set("PayPal-Request-Id", requestID)
		req.Header.Set("Prefer", "return=representation")
	}
	return p.send(req, result)
}

type paypalMoney struct {
	Currency string `json:"currency_code"`
	Value    string `json:"value"`
}
type paypalCapture struct {
	ID      string      `json:"id"`
	Status  string      `json:"status"`
	Invoice string      `json:"invoice_id"`
	Amount  paypalMoney `json:"amount"`
	Updated time.Time   `json:"update_time"`
}
type paypalUnit struct {
	Invoice     string      `json:"invoice_id"`
	Custom      string      `json:"custom_id"`
	Description string      `json:"description,omitempty"`
	Amount      paypalMoney `json:"amount"`
	Payee       *struct {
		Merchant string `json:"merchant_id"`
	} `json:"payee,omitempty"`
	Payments *struct {
		Captures []paypalCapture `json:"captures"`
	} `json:"payments,omitempty"`
}
type paypalOrder struct {
	ID     string       `json:"id"`
	Intent string       `json:"intent"`
	Status string       `json:"status"`
	Units  []paypalUnit `json:"purchase_units"`
	Links  []struct {
		Href string `json:"href"`
		Rel  string `json:"rel"`
	} `json:"links"`
}

func paypalTag(c Config) string {
	digest := sha256.Sum256([]byte(strings.TrimRight(c["publicBaseUrl"], "/")))
	return fmt.Sprintf("yingxue:%x:", digest[:8])
}

func paypalRequestID(operation, merchant string) string {
	digest := sha256.Sum256([]byte(operation + "\x00" + merchant))
	return fmt.Sprintf("%x", digest[:16])
}

func (o paypalOrder) result(c Config, id, merchant string) (Result, error) {
	if !paypalID.MatchString(o.ID) || (id != "" && o.ID != id) || o.Intent != "CAPTURE" || len(o.Units) != 1 {
		return Result{}, errors.New("PayPal 返回的订单或购买明细不匹配")
	}
	unit := o.Units[0]
	amount, err := parseYuanToFen(unit.Amount.Value)
	if err != nil || amount <= 0 || unit.Amount.Currency != "USD" || unit.Invoice == "" || (merchant != "" && unit.Invoice != merchant) ||
		unit.Payee == nil || unit.Payee.Merchant != c["merchantId"] || unit.Custom != paypalTag(c)+unit.Invoice {
		return Result{}, errors.New("PayPal 收款商户、发票号、金额或货币不匹配")
	}
	result := Result{ProviderOrderID: o.ID, MerchantOrderNo: unit.Invoice, Currency: "USD", AmountFen: amount, ProviderStatus: o.Status}
	var captures []paypalCapture
	if unit.Payments != nil {
		captures = unit.Payments.Captures
	}
	switch o.Status {
	case "CREATED", "SAVED", "PAYER_ACTION_REQUIRED", "APPROVED":
		if len(captures) != 0 {
			return Result{}, errors.New("PayPal 未完成订单包含异常的捕获记录")
		}
	case "VOIDED":
		if len(captures) != 0 {
			return Result{}, errors.New("PayPal 失效订单包含捕获记录")
		}
		result.Closed = true
	case "COMPLETED":
		if len(captures) != 1 {
			return Result{}, errors.New("PayPal 未返回唯一的捕获凭据")
		}
		capture := captures[0]
		paid, err := parseYuanToFen(capture.Amount.Value)
		if err != nil || paid != amount || capture.Amount.Currency != unit.Amount.Currency || !paypalID.MatchString(capture.ID) ||
			(capture.Invoice != "" && capture.Invoice != unit.Invoice) {
			return Result{}, errors.New("PayPal 捕获凭据与订单不符")
		}
		result.ProviderStatus = "CAPTURE_" + capture.Status
		switch capture.Status {
		case "COMPLETED":
			result.Paid = true
			result.ProviderTradeNo = capture.ID
			result.PaidAt = capture.Updated
		case "PENDING":
		case "DECLINED", "DENIED", "FAILED":
			result.Closed = true
		default:
			return Result{}, errors.New("PayPal 捕获状态不支持确认收款")
		}
	default:
		return Result{}, errors.New("PayPal 返回不支持的订单状态")
	}
	return result, nil
}

func (p *PayPalProvider) CreateOrder(ctx context.Context, c Config, r CreateRequest) (Checkout, error) {
	if err := validatePayPalFields(c); err != nil {
		return Checkout{}, err
	}
	base, _ := url.Parse(c["publicBaseUrl"])
	redirect, err := url.Parse(r.ReturnURL)
	if err != nil || redirect.Scheme != "https" || !strings.EqualFold(redirect.Host, base.Host) || redirect.User != nil || redirect.Fragment != "" {
		return Checkout{}, errors.New("PayPal 返回地址与服务器公网地址不匹配")
	}
	if r.Currency != "USD" || r.AmountFen <= 0 || r.MerchantOrderNo == "" || len(r.MerchantOrderNo) > 100 || !r.ExpiresAt.After(p.now()) {
		return Checkout{}, errors.New("PayPal 下单需要有效的 USD 金额、订单号和到期时间")
	}
	description := []rune(strings.TrimSpace(r.Description))
	if len(description) > 127 {
		description = description[:127]
	}
	unit := paypalUnit{Invoice: r.MerchantOrderNo, Custom: paypalTag(c) + r.MerchantOrderNo, Amount: paypalMoney{"USD", formatFen(r.AmountFen)}, Description: string(description)}
	// Single-merchant Checkout pays the REST application's seller. Compare the payee returned by PayPal
	// against our configured merchant instead of directing a customer to a caller-specified recipient.
	body := map[string]any{"intent": "CAPTURE", "purchase_units": []paypalUnit{unit}, "payment_source": map[string]any{"paypal": map[string]any{"experience_context": map[string]string{
		"shipping_preference": "NO_SHIPPING", "user_action": "PAY_NOW", "return_url": r.ReturnURL, "cancel_url": r.ReturnURL,
	}}}}
	token, err := p.token(ctx, c)
	if err != nil {
		return Checkout{}, err
	}
	var o paypalOrder
	if err := p.api(ctx, token, http.MethodPost, "/v2/checkout/orders", paypalRequestID("create", r.MerchantOrderNo), body, &o); err != nil {
		return Checkout{}, err
	}
	result, err := o.result(c, "", r.MerchantOrderNo)
	if err != nil {
		return Checkout{}, err
	}
	if result.AmountFen != r.AmountFen || (o.Status != "CREATED" && o.Status != "PAYER_ACTION_REQUIRED") {
		return Checkout{}, errors.New("PayPal 未返回匹配的待批准收银单")
	}
	for _, link := range o.Links {
		if link.Rel != "payer-action" && link.Rel != "approve" {
			continue
		}
		u, err := url.Parse(link.Href)
		if err == nil && u.Scheme == "https" && (u.Host == "www.paypal.com" || u.Host == "paypal.com") && u.User == nil && u.Query().Get("token") == o.ID {
			return Checkout{Mode: "redirect", Value: link.Href, ExpiresAt: r.ExpiresAt, ProviderOrderID: o.ID}, nil
		}
	}
	return Checkout{}, errors.New("PayPal 未返回此正式订单的付款链接")
}

func (p *PayPalProvider) getOrder(ctx context.Context, c Config, token, id, merchant string) (Result, error) {
	if !paypalID.MatchString(id) {
		return Result{}, errors.New("无效的 PayPal 订单号")
	}
	var o paypalOrder
	if err := p.api(ctx, token, http.MethodGet, "/v2/checkout/orders/"+id, "", nil, &o); err != nil {
		return Result{}, err
	}
	return o.result(c, id, merchant)
}

func (p *PayPalProvider) QueryOrder(ctx context.Context, c Config, r QueryRequest) (Result, error) {
	if r.MerchantOrderNo == "" || !paypalID.MatchString(r.ProviderOrderID) {
		return Result{}, errors.New("PayPal 查单需要已保存的渠道订单号和商户订单号")
	}
	token, err := p.token(ctx, c)
	if err != nil {
		return Result{}, err
	}
	result, err := p.getOrder(ctx, c, token, r.ProviderOrderID, r.MerchantOrderNo)
	if err != nil || result.ProviderStatus != "APPROVED" || !r.CaptureApproved {
		return result, err
	}
	if result.AmountFen != r.AmountFen || result.Currency != r.Currency {
		return Result{}, errors.New("PayPal 已批准金额与本地订单快照不一致")
	}
	var captured paypalOrder
	err = p.api(ctx, token, http.MethodPost, "/v2/checkout/orders/"+r.ProviderOrderID+"/capture", paypalRequestID("capture", r.ProviderOrderID), struct{}{}, &captured)
	if err != nil {
		var failure *paypalFailure
		if errors.As(err, &failure) && failure.issue == "ORDER_ALREADY_CAPTURED" {
			return p.getOrder(ctx, c, token, r.ProviderOrderID, r.MerchantOrderNo)
		}
		return Result{}, err
	}
	result, err = captured.result(c, r.ProviderOrderID, r.MerchantOrderNo)
	if err == nil && (result.AmountFen != r.AmountFen || result.Currency != r.Currency) {
		return Result{}, errors.New("PayPal 已捕获金额与本地订单快照不一致")
	}
	return result, err
}

func (p *PayPalProvider) CloseOrder(ctx context.Context, c Config, r CloseRequest) (Result, error) {
	result, err := p.QueryOrder(ctx, c, QueryRequest{MerchantOrderNo: r.MerchantOrderNo, ProviderOrderID: r.ProviderOrderID})
	if err != nil || result.Paid || result.Closed {
		return result, err
	}
	return Result{}, errors.New("PayPal Orders v2 不支持撤销未捕获的 CAPTURE 订单")
}
