package paymentplugins

import (
	"context"
	"encoding/json"
	sdk "infinite-canvas/backend/payment-sdk"
	"io"
	"maps"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestPayPalSubscriptions(t *testing.T) {
	ctx := context.Background()
	config := maps.Clone(paypalTestConfig)
	config["subscriptionsEnabled"] = "true"
	config["subscriptionWebhookId"] = "SUBHOOK"
	input := sdk.CreateSubscriptionRequest{AgreementID: "agreement-1", PlanKey: "membership-quarter", Name: "Studio", AmountMinor: 2550, Currency: "USD", Months: 3, ReturnURL: "https://studio.example/pricing", CancelURL: "https://studio.example/pricing"}
	start := time.Now().UTC().Add(24 * time.Hour).Truncate(time.Second)
	input.StartTime = &start
	var product string
	var plan paypalBillingPlan
	cancelled := false
	approved := false
	p := testPayPal(t, func(r *http.Request) (int, any) {
		path := r.URL.Path
		switch {
		case r.Method == "GET" && strings.HasPrefix(path, "/v1/catalogs/products/"):
			if product == "" {
				return 404, map[string]string{"name": "RESOURCE_NOT_FOUND"}
			}
			return 200, map[string]string{"id": product}
		case r.Method == "POST" && path == "/v1/catalogs/products":
			var body map[string]string
			json.NewDecoder(r.Body).Decode(&body)
			product = body["id"]
			if product == "" || r.Header.Get("PayPal-Request-Id") == "" {
				t.Fatal("product identity missing")
			}
			return 201, body
		case path == "/v1/billing/plans" && r.Method == "GET":
			if r.URL.Query().Get("product_id") != product {
				t.Fatal("wrong product filter")
			}
			if plan.ID != "" {
				return 200, map[string]any{"plans": []any{plan}}
			}
			return 200, map[string]any{"plans": []any{}}
		case path == "/v1/billing/plans" && r.Method == "POST":
			if plan.ID != "" {
				t.Fatal("duplicate billing plan for the same quote")
			}
			if err := json.NewDecoder(r.Body).Decode(&plan); err != nil {
				t.Fatal(err)
			}
			plan.ID = "P-ONE"
			if !plan.matches(product, input) {
				t.Fatal(plan)
			}
			return 201, plan
		case path == "/v1/billing/plans/P-ONE":
			return 200, plan
		case path == paypalSubscriptionsPath:
			var body map[string]any
			json.NewDecoder(r.Body).Decode(&body)
			if body["custom_id"] != paypalTag(config)+input.AgreementID || body["plan_id"] != plan.ID || body["start_time"] != start.Format(time.RFC3339) {
				t.Fatal(body)
			}
			return 201, paypalSubscription{ID: "I-TEST", PlanID: plan.ID, Status: "APPROVAL_PENDING", Custom: paypalTag(config) + input.AgreementID, Links: []paypalLink{{Rel: "approve", Href: "https://www.paypal.com/webapps/billing/subscriptions?ba_token=BA-ABC"}}}
		case path == paypalSubscriptionsPath+"/I-TEST":
			status := "ACTIVE"
			if cancelled {
				status = "CANCELLED"
			}
			return 200, paypalSubscription{ID: "I-TEST", PlanID: plan.ID, Status: status, Custom: paypalTag(config) + input.AgreementID}
		case path == paypalSubscriptionsPath+"/I-TEST/cancel":
			cancelled = true
			return 204, nil
		case path == paypalSubscriptionsPath+"/I-TEST/transactions":
			if r.URL.Query().Get("start_time") == "" {
				t.Fatal("missing period")
			}
			return 200, map[string]any{"transactions": []any{map[string]any{"id": "SALE1", "status": "COMPLETED", "time": start, "amount_with_breakdown": map[string]any{"gross_amount": paypalMoney{"USD", "25.50"}}}}}
		case path == "/v1/notifications/verify-webhook-signature":
			raw, _ := io.ReadAll(r.Body)
			if !strings.Contains(string(raw), `"webhook_id":"SUBHOOK"`) {
				t.Fatalf("checkout hook incorrectly used: %s", raw)
			}
			if approved {
				return 200, map[string]string{"verification_status": "SUCCESS"}
			}
			return 200, map[string]string{"verification_status": "FAILURE"}
		default:
			t.Fatalf("unexpected %s %s", r.Method, path)
		}
		return 500, nil
	})
	for i := 0; i < 2; i++ {
		result, err := p.CreateSubscription(ctx, config, input)
		if err != nil || result.AgreementID != input.AgreementID || result.ApprovalURL == "" {
			t.Fatalf("create: %+v %v", result, err)
		}
	}
	query := sdk.SubscriptionRequest{AgreementID: input.AgreementID, SubscriptionID: "I-TEST"}
	if _, err := p.QuerySubscription(ctx, config, sdk.SubscriptionRequest{AgreementID: "someone-else", SubscriptionID: query.SubscriptionID}); err == nil {
		t.Fatal("foreign agreement accepted")
	}
	list, err := p.SubscriptionTransactions(ctx, config, sdk.SubscriptionTransactionsRequest{SubscriptionID: query.SubscriptionID, AgreementID: input.AgreementID, StartTime: start.Add(-time.Hour), EndTime: start})
	if err != nil || len(list.Transactions) != 1 || list.Transactions[0].AmountMinor != 2550 || list.Transactions[0].TransactionID != "SALE1" {
		t.Fatal(list, err)
	}
	raw := []byte(`{"id":"E-1","event_type":"PAYMENT.SALE.COMPLETED","resource":{"id":"SALE1","billing_agreement_id":"I-TEST"}}`)
	h := http.Header{}
	for k, v := range map[string]string{"Paypal-Cert-Url": "https://api.paypal.com/v1/notifications/certs/CERT", "Paypal-Auth-Algo": "SHA256withRSA", "Paypal-Transmission-Id": "id", "Paypal-Transmission-Time": start.Format(time.RFC3339), "Paypal-Transmission-Sig": "signed"} {
		h.Set(k, v)
	}
	if _, err := p.VerifySubscriptionNotification(ctx, config, h, raw); err == nil {
		t.Fatal("invalid signature accepted")
	}
	approved = true
	notice, err := p.VerifySubscriptionNotification(ctx, config, h, raw)
	if err != nil || notice.SubscriptionID != query.SubscriptionID || notice.TransactionID != "SALE1" {
		t.Fatal(notice, err)
	}
	if err := p.CancelSubscription(ctx, config, query); err != nil || !cancelled {
		t.Fatal(err)
	}
	if err := p.CancelSubscription(ctx, config, query); err != nil {
		t.Fatal(err)
	}
}
func TestPayPalSubscriptionRejectsWrongDestination(t *testing.T) {
	c := maps.Clone(paypalTestConfig)
	s := paypalSubscription{ID: "I-TEST", PlanID: "P-VALID", Status: "APPROVAL_PENDING", Custom: paypalTag(c) + "mine", Links: []paypalLink{{Rel: "approve", Href: "https://example.com/subscribe"}}}
	if _, err := s.result(c, "", "mine"); err == nil {
		t.Fatal("untrusted approval URL accepted")
	}
}
