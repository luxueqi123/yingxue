package paymentplugins

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
)

type paypalWebhookResource struct {
	ID            string `json:"id"`
	Invoice       string `json:"invoice_id"`
	Supplementary struct {
		Related struct {
			Order string `json:"order_id"`
		} `json:"related_ids"`
	} `json:"supplementary_data"`
}

func (p *PayPalProvider) VerifyNotification(ctx context.Context, c Config, headers http.Header, raw []byte) (Notification, error) {
	var event struct {
		ID       string                `json:"id"`
		Type     string                `json:"event_type"`
		Resource paypalWebhookResource `json:"resource"`
	}
	if err := json.Unmarshal(raw, &event); err != nil || event.ID == "" || event.Type == "" {
		return Notification{}, errors.New("PayPal 回调正文无效")
	}
	token, err := p.verifyWebhookSignature(ctx, c, c["webhookId"], headers, raw)
	if err != nil {
		return Notification{}, err
	}
	var orderID string
	switch event.Type {
	case "CHECKOUT.ORDER.APPROVED":
		orderID = event.Resource.ID
	case "PAYMENT.CAPTURE.COMPLETED":
		if !paypalID.MatchString(event.Resource.ID) {
			return Notification{}, errors.New("PayPal 回调缺少捕获凭据")
		}
		orderID = event.Resource.Supplementary.Related.Order
		if orderID == "" {
			var capture paypalWebhookResource
			if err := p.api(ctx, token, http.MethodGet, "/v2/payments/captures/"+event.Resource.ID, "", nil, &capture); err != nil {
				return Notification{}, err
			}
			if capture.ID != event.Resource.ID {
				return Notification{}, errors.New("PayPal 捕获凭据身份不匹配")
			}
			orderID = capture.Supplementary.Related.Order
		}
	default:
		return Notification{EventID: event.ID, Ignored: true}, nil
	}
	result, err := p.getOrder(ctx, c, token, orderID, event.Resource.Invoice)
	if err != nil {
		return Notification{}, err
	}
	if event.Type == "PAYMENT.CAPTURE.COMPLETED" && (!result.Paid || result.ProviderTradeNo != event.Resource.ID) {
		return Notification{}, errors.New("PayPal 回调与正式订单的成功捕获凭据不一致")
	}
	if !result.Paid && result.ProviderStatus != "APPROVED" {
		return Notification{}, errors.New("PayPal 订单尚未确认批准或完成捕获")
	}
	return Notification{EventID: event.ID, Result: result, RequiresQuery: !result.Paid}, nil
}

func (p *PayPalProvider) verifyWebhookSignature(ctx context.Context, c Config, hookID string, headers http.Header, raw []byte) (string, error) {
	if !paypalID.MatchString(hookID) {
		return "", errors.New("PayPal 回调未登记")
	}
	fields := map[string]string{"webhook_id": hookID}
	for field, header := range map[string]string{"auth_algo": "Paypal-Auth-Algo", "cert_url": "Paypal-Cert-Url",
		"transmission_id": "Paypal-Transmission-Id", "transmission_time": "Paypal-Transmission-Time", "transmission_sig": "Paypal-Transmission-Sig"} {
		values := headers.Values(header)
		if len(values) != 1 || strings.TrimSpace(values[0]) == "" {
			return "", errors.New("PayPal 回调验签请求头无效")
		}
		fields[field] = values[0]
	}
	cert, err := url.Parse(fields["cert_url"])
	if err != nil || cert.Scheme != "https" || (cert.Host != "api.paypal.com" && cert.Host != "api-m.paypal.com") ||
		cert.User != nil || !strings.HasPrefix(cert.Path, "/v1/notifications/certs/") {
		return "", errors.New("PayPal 回调证书地址不属于正式环境")
	}
	token, err := p.token(ctx, c)
	if err != nil {
		return "", err
	}
	// Post the original event bytes inside the verifier envelope. Reserializing can change PayPal's signed JSON.
	wrapper, err := json.Marshal(fields)
	if err != nil {
		return "", err
	}
	body := append(wrapper[:len(wrapper)-1], `,"webhook_event":`...)
	body = append(body, raw...)
	body = append(body, '}')
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, paypalAPI+"/v1/notifications/verify-webhook-signature", bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	var verified struct {
		Status string `json:"verification_status"`
	}
	if err := p.send(req, &verified); err != nil {
		return "", err
	}
	if verified.Status != "SUCCESS" {
		return "", errors.New("PayPal 官方验签失败")
	}
	return token, nil
}
