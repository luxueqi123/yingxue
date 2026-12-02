package paymentplugins

import (
	"context"
	"encoding/json"
	"errors"
	sdk "infinite-canvas/backend/payment-sdk"
	"net/http"
	"net/url"
	"strings"
	"time"
)

var subscriptionWebhookEvents = []string{"BILLING.SUBSCRIPTION.ACTIVATED", "BILLING.SUBSCRIPTION.UPDATED", "BILLING.SUBSCRIPTION.CANCELLED", "BILLING.SUBSCRIPTION.SUSPENDED", "BILLING.SUBSCRIPTION.EXPIRED", "BILLING.SUBSCRIPTION.PAYMENT.FAILED", "PAYMENT.SALE.COMPLETED", "PAYMENT.SALE.REFUNDED", "PAYMENT.SALE.REVERSED"}

func (p *PayPalProvider) VerifySubscriptionNotification(ctx context.Context, c Config, headers http.Header, raw []byte) (sdk.SubscriptionNotification, error) {
	var event struct {
		ID       string    `json:"id"`
		Type     string    `json:"event_type"`
		Time     time.Time `json:"create_time"`
		Resource struct {
			ID        string    `json:"id"`
			Agreement string    `json:"billing_agreement_id"`
			Sale      string    `json:"sale_id"`
			Created   time.Time `json:"create_time"`
		} `json:"resource"`
	}
	var zero sdk.SubscriptionNotification
	if err := json.Unmarshal(raw, &event); err != nil || event.ID == "" || event.Type == "" {
		return zero, errors.New("PayPal 订阅通知正文无效")
	}
	token, err := p.verifyWebhookSignature(ctx, c, c["subscriptionWebhookId"], headers, raw)
	if err != nil {
		return zero, err
	}
	res := sdk.SubscriptionNotification{EventID: event.ID, EventType: event.Type, PaidAt: event.Time}
	switch event.Type {
	case "BILLING.SUBSCRIPTION.CREATED", "BILLING.SUBSCRIPTION.ACTIVATED", "BILLING.SUBSCRIPTION.UPDATED", "BILLING.SUBSCRIPTION.CANCELLED", "BILLING.SUBSCRIPTION.SUSPENDED", "BILLING.SUBSCRIPTION.EXPIRED", "BILLING.SUBSCRIPTION.PAYMENT.FAILED":
		res.SubscriptionID = event.Resource.ID
	case "PAYMENT.SALE.COMPLETED", "PAYMENT.SALE.REFUNDED", "PAYMENT.SALE.REVERSED":
		res.TransactionID = event.Resource.ID
		if event.Resource.Sale != "" {
			res.TransactionID = event.Resource.Sale
		}
		if !paypalID.MatchString(res.TransactionID) {
			return zero, errors.New("PayPal 订阅交易编号无效")
		}
		if !event.Resource.Created.IsZero() {
			res.PaidAt = event.Resource.Created
		}
		res.SubscriptionID = event.Resource.Agreement
		if res.SubscriptionID == "" {
			var sale struct {
				ID        string    `json:"id"`
				Agreement string    `json:"billing_agreement_id"`
				Created   time.Time `json:"create_time"`
			}
			if err := p.api(ctx, token, http.MethodGet, "/v1/payments/sale/"+res.TransactionID, "", nil, &sale); err != nil {
				return zero, err
			}
			if sale.ID != res.TransactionID {
				return zero, errors.New("PayPal 交易记录与订阅通知不符")
			}
			if sale.Agreement == "" {
				res.Ignored = true
				return res, nil
			}
			res.SubscriptionID = sale.Agreement
			if !sale.Created.IsZero() {
				res.PaidAt = sale.Created
			}
		}
	default:
		res.Ignored = true
		return res, nil
	}
	if !paypalSubscriptionID.MatchString(res.SubscriptionID) {
		return zero, errors.New("通知缺少有效订阅编号")
	}
	return res, nil
}

func (p *PayPalProvider) SubscriptionTransactions(ctx context.Context, c Config, r sdk.SubscriptionTransactionsRequest) (sdk.SubscriptionTransactionsResult, error) {
	var result sdk.SubscriptionTransactionsResult
	if !paypalSubscriptionID.MatchString(r.SubscriptionID) || r.StartTime.IsZero() || !r.EndTime.After(r.StartTime) || r.EndTime.Sub(r.StartTime) > 31*24*time.Hour {
		return result, errors.New("PayPal 订阅交易查询需要有效订阅和至多 31 天的区间")
	}
	token, err := p.token(ctx, c)
	if err != nil {
		return result, err
	}
	if _, err := p.getSubscription(ctx, c, token, sdk.SubscriptionRequest{AgreementID: r.AgreementID, SubscriptionID: r.SubscriptionID}); err != nil {
		return result, err
	}
	path := paypalSubscriptionsPath + "/" + r.SubscriptionID + "/transactions"
	filter := url.Values{"start_time": {r.StartTime.UTC().Format(time.RFC3339)}, "end_time": {r.EndTime.UTC().Format(time.RFC3339)}}
	next := path + "?" + filter.Encode()
	seen := map[string]bool{}
	for next != "" {
		if seen[next] || len(seen) >= 100 {
			return sdk.SubscriptionTransactionsResult{}, errors.New("PayPal 交易分页无效")
		}
		seen[next] = true
		var page struct {
			Transactions []struct {
				ID     string    `json:"id"`
				Status string    `json:"status"`
				Time   time.Time `json:"time"`
				Amount struct {
					Gross paypalMoney `json:"gross_amount"`
				} `json:"amount_with_breakdown"`
			} `json:"transactions"`
			Links []paypalLink `json:"links"`
		}
		if err := p.api(ctx, token, http.MethodGet, next, "", nil, &page); err != nil {
			return sdk.SubscriptionTransactionsResult{}, err
		}
		for _, txn := range page.Transactions {
			amount, err := parseYuanToFen(txn.Amount.Gross.Value)
			if err != nil || amount < 0 || txn.Amount.Gross.Currency != "USD" || !paypalID.MatchString(txn.ID) || txn.Time.IsZero() || txn.Status == "" {
				return sdk.SubscriptionTransactionsResult{}, errors.New("PayPal 订阅交易明细无效")
			}
			result.Transactions = append(result.Transactions, sdk.SubscriptionTransaction{TransactionID: txn.ID, Status: txn.Status, PaidAt: txn.Time, AmountMinor: amount, Currency: txn.Amount.Gross.Currency})
		}
		next = ""
		for _, link := range page.Links {
			if !strings.EqualFold(link.Rel, "next") {
				continue
			}
			u, err := url.Parse(link.Href)
			if err != nil || u.Scheme != "https" || u.Host != "api-m.paypal.com" || u.User != nil || u.EscapedPath() != path || u.Fragment != "" || u.Query().Get("start_time") != filter.Get("start_time") || u.Query().Get("end_time") != filter.Get("end_time") {
				return sdk.SubscriptionTransactionsResult{}, errors.New("PayPal 交易分页偏离原查询")
			}
			next = path + "?" + u.RawQuery
			break
		}
	}
	return result, nil
}
