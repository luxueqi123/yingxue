package paymentplugins

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

type paypalTestTransport func(*http.Request) (*http.Response, error)

func (roundTrip paypalTestTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	return roundTrip(r)
}

var paypalTestConfig = Config{"clientId": "test-client", "clientSecret": "fixture", "merchantId": "SHOP123", "webhookId": "HOOK123", "settlementCurrency": "USD", "publicBaseUrl": "https://studio.example"}

func testPayPal(t *testing.T, handler func(*http.Request) (int, any)) *PayPalProvider {
	t.Helper()
	client := &http.Client{Transport: paypalTestTransport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host != "api-m.paypal.com" || r.URL.Scheme != "https" {
			t.Fatalf("unexpected destination %v", r.URL)
		}
		var status int
		var data any
		if r.URL.Path == "/v1/oauth2/token" {
			id, secret, ok := r.BasicAuth()
			if !ok || id != "test-client" || secret != "fixture" {
				t.Fatal("invalid OAuth request")
			}
			body, _ := io.ReadAll(r.Body)
			if string(body) != "grant_type=client_credentials" {
				t.Fatal(string(body))
			}
			status, data = 200, map[string]string{"access_token": "fixture-token", "token_type": "Bearer"}
		} else {
			if r.Header.Get("Authorization") != "Bearer fixture-token" {
				t.Fatal("missing merchant authorization")
			}
			status, data = handler(r)
		}
		raw, err := json.Marshal(data)
		if err != nil {
			t.Fatal(err)
		}
		return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(string(raw))), Header: http.Header{}}, nil
	})}
	return NewPayPalProvider(client)
}

func paypalOrderData(status string) map[string]any {
	amount := map[string]string{"value": "2.86", "currency_code": "USD"}
	unit := map[string]any{"invoice_id": "merchant-order", "custom_id": paypalTag(paypalTestConfig) + "merchant-order", "amount": amount, "payee": map[string]string{"merchant_id": "SHOP123"}}
	if status == "COMPLETED" {
		unit["payments"] = map[string]any{"captures": []any{map[string]any{"id": "CAPTURE123", "status": "COMPLETED", "amount": amount, "update_time": "2026-12-02T12:34:56Z"}}}
	}
	return map[string]any{"id": "ORDER123", "status": status, "intent": "CAPTURE", "purchase_units": []any{unit}, "links": []map[string]string{{"rel": "payer-action", "href": "https://www.paypal.com/checkoutnow?token=ORDER123"}}}
}

func TestPayPalCheckoutAndCapture(t *testing.T) {
	ctx := context.Background()
	captured := false
	creates := []string{}
	p := testPayPal(t, func(r *http.Request) (int, any) {
		switch r.URL.Path {
		case "/v2/checkout/orders":
			var payload struct {
				Intent string       `json:"intent"`
				Units  []paypalUnit `json:"purchase_units"`
			}
			if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
				t.Fatal(err)
			}
			if payload.Intent != "CAPTURE" || len(payload.Units) != 1 || payload.Units[0].Amount.Value != "2.86" ||
				payload.Units[0].Custom != paypalTag(paypalTestConfig)+"merchant-order" || payload.Units[0].Payee != nil {
				t.Fatalf("unexpected PayPal create payload: %+v", payload)
			}
			creates = append(creates, r.Header.Get("PayPal-Request-Id"))
			return 201, paypalOrderData("PAYER_ACTION_REQUIRED")
		case "/v2/checkout/orders/ORDER123":
			if captured {
				return 200, paypalOrderData("COMPLETED")
			}
			return 200, paypalOrderData("APPROVED")
		case "/v2/checkout/orders/ORDER123/capture":
			if captured || r.Method != "POST" || r.Header.Get("PayPal-Request-Id") == "" {
				t.Fatal("capture replayed or missing idempotency key")
			}
			captured = true
			return 201, paypalOrderData("COMPLETED")
		default:
			t.Fatalf("unexpected %s", r.URL.Path)
			return 0, nil
		}
	})
	create := CreateRequest{MerchantOrderNo: "merchant-order", AmountFen: 286, Currency: "USD", ReturnURL: "https://studio.example/payments/return", Description: "Video", ExpiresAt: time.Now().Add(time.Hour)}
	for i := 0; i < 2; i++ {
		out, err := p.CreateOrder(ctx, paypalTestConfig, create)
		if err != nil || out.ProviderOrderID != "ORDER123" || out.Mode != "redirect" {
			t.Fatalf("%+v %v", out, err)
		}
	}
	if creates[0] == "" || creates[0] != creates[1] {
		t.Fatalf("unstable idempotency: %v", creates)
	}
	query := QueryRequest{MerchantOrderNo: "merchant-order", ProviderOrderID: "ORDER123", AmountFen: 286, Currency: "USD"}
	result, err := p.QueryOrder(ctx, paypalTestConfig, query)
	if err != nil || result.Paid || captured || result.ProviderStatus != "APPROVED" {
		t.Fatal(result, err)
	}
	if _, err := p.CloseOrder(ctx, paypalTestConfig, CloseRequest{MerchantOrderNo: query.MerchantOrderNo, ProviderOrderID: query.ProviderOrderID}); err == nil || captured {
		t.Fatal("reported false closure or captured on close")
	}
	query.CaptureApproved = true
	query.AmountFen++
	if _, err := p.QueryOrder(ctx, paypalTestConfig, query); err == nil || captured {
		t.Fatal("captured a different amount")
	}
	query.AmountFen = 286
	for i := 0; i < 2; i++ {
		result, err = p.QueryOrder(ctx, paypalTestConfig, query)
		if err != nil || !result.Paid || result.ProviderTradeNo != "CAPTURE123" || result.ProviderOrderID != "ORDER123" {
			t.Fatal(result, err)
		}
	}
}

func TestPayPalValidateLiveAppAndWebhook(t *testing.T) {
	const callback = "https://studio.example/api/payments/notify/paypal-checkout"
	for _, tc := range []struct {
		name, url, hook string
		events          []string
		ok              bool
	}{
		{"events", callback, "HOOK123", []string{"CHECKOUT.ORDER.APPROVED", "PAYMENT.CAPTURE.COMPLETED"}, true},
		{"wildcard", callback, "HOOK123", []string{"*"}, true},
		{"wrong URL", callback + "/old", "HOOK123", []string{"*"}, false},
		{"wrong hook", callback, "OTHER", []string{"*"}, false},
		{"missing event", callback, "HOOK123", []string{"CHECKOUT.ORDER.APPROVED"}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			p := testPayPal(t, func(r *http.Request) (int, any) {
				calls++
				if r.Method != http.MethodGet || r.URL.Path != "/v1/notifications/webhooks/HOOK123" {
					t.Fatalf("unexpected validation request %s %v", r.Method, r.URL)
				}
				var events []map[string]string
				for _, event := range tc.events {
					events = append(events, map[string]string{"name": event, "status": "ENABLED"})
				}
				return 200, map[string]any{"url": tc.url, "id": tc.hook, "event_types": events}
			})
			err := p.ValidateConfig(paypalTestConfig)
			if calls != 1 || (err == nil) != tc.ok {
				t.Fatal(calls, err)
			}
		})
	}
	t.Run("sandbox credentials cannot enable live checkout", func(t *testing.T) {
		calls := 0
		p := NewPayPalProvider(&http.Client{Transport: paypalTestTransport(func(r *http.Request) (*http.Response, error) {
			calls++
			if r.URL.String() != paypalAPI+"/v1/oauth2/token" {
				t.Fatal(r.URL)
			}
			return &http.Response{StatusCode: 401, Body: io.NopCloser(strings.NewReader(`{"error":"invalid_client"}`)), Header: http.Header{}}, nil
		})})
		if err := p.ValidateConfig(paypalTestConfig); err == nil || calls != 1 {
			t.Fatal(calls, err)
		}
	})
}

func TestPayPalCaptureEvidence(t *testing.T) {
	for _, tc := range []string{"merchant", "currency", "invoice", "captureAmount", "captureID", "multiple", "pending", "refunded"} {
		t.Run(tc, func(t *testing.T) {
			data := paypalOrderData("COMPLETED")
			unit := data["purchase_units"].([]any)[0].(map[string]any)
			captures := unit["payments"].(map[string]any)["captures"].([]any)
			cap := captures[0].(map[string]any)
			switch tc {
			case "merchant":
				unit["payee"] = map[string]string{"merchant_id": "ANOTHER"}
			case "currency":
				unit["amount"] = map[string]string{"currency_code": "EUR", "value": "2.86"}
			case "invoice":
				unit["invoice_id"] = "different"
			case "captureAmount":
				cap["amount"] = map[string]string{"currency_code": "USD", "value": "2.85"}
			case "captureID":
				cap["id"] = ""
			case "multiple":
				unit["payments"] = map[string]any{"captures": append(captures, cap)}
			case "pending":
				cap["status"] = "PENDING"
			case "refunded":
				cap["status"] = "REFUNDED"
			}
			p := testPayPal(t, func(*http.Request) (int, any) { return 200, data })
			result, err := p.QueryOrder(context.Background(), paypalTestConfig, QueryRequest{MerchantOrderNo: "merchant-order", ProviderOrderID: "ORDER123"})
			if result.Paid || (tc != "pending" && err == nil) {
				t.Fatal(result, err)
			}
		})
	}
}

func TestPayPalOfficialWebhook(t *testing.T) {
	for _, typ := range []string{"CHECKOUT.ORDER.APPROVED", "PAYMENT.CAPTURE.COMPLETED", "FAILURE", "UNRELATED"} {
		t.Run(typ, func(t *testing.T) {
			headers := http.Header{}
			for k, v := range map[string]string{"Paypal-Cert-Url": "https://api.paypal.com/v1/notifications/certs/CERT", "Paypal-Auth-Algo": "SHA256withRSA", "Paypal-Transmission-Id": "id", "Paypal-Transmission-Time": "2026-12-02T12:34:56Z", "Paypal-Transmission-Sig": "signed"} {
				headers.Set(k, v)
			}
			raw := []byte(`{ "id":"WH-77", "event_type":"` + typ + `","resource":{"id":"ORDER123","description":"a&b"}}`)
			if typ == "PAYMENT.CAPTURE.COMPLETED" {
				raw = []byte(`{"id":"WH-77","event_type":"PAYMENT.CAPTURE.COMPLETED","resource":{"id":"CAPTURE123","supplementary_data":{"related_ids":{"order_id":"ORDER123"}}}}`)
			}
			read := false
			p := testPayPal(t, func(r *http.Request) (int, any) {
				switch r.URL.Path {
				case "/v1/notifications/verify-webhook-signature":
					b, _ := io.ReadAll(r.Body)
					if !strings.Contains(string(b), string(raw)) || !strings.Contains(string(b), `"webhook_id":"HOOK123"`) {
						t.Fatal("event or webhook identity changed")
					}
					status := "SUCCESS"
					if typ == "FAILURE" {
						status = "FAILURE"
					}
					return 200, map[string]string{"verification_status": status}
				case "/v2/checkout/orders/ORDER123":
					read = true
					if typ == "PAYMENT.CAPTURE.COMPLETED" {
						return 200, paypalOrderData("COMPLETED")
					}
					return 200, paypalOrderData("APPROVED")
				default:
					t.Fatalf("unexpected request %s", r.URL.Path)
					return 0, nil
				}
			})
			n, err := p.VerifyNotification(context.Background(), paypalTestConfig, headers, raw)
			switch typ {
			case "FAILURE":
				if err == nil || read {
					t.Fatal("invalid signature accepted")
				}
			case "UNRELATED":
				if err != nil || !n.Ignored || read {
					t.Fatal(n, err)
				}
			case "CHECKOUT.ORDER.APPROVED":
				if err != nil || n.Paid || !n.RequiresQuery || !read {
					t.Fatal(n, err)
				}
			case "PAYMENT.CAPTURE.COMPLETED":
				if err != nil || !n.Paid || n.ProviderTradeNo != "CAPTURE123" || !read {
					t.Fatal(n, err)
				}
			}
		})
	}
}

func TestPayPalSettlementReport(t *testing.T) {
	day := time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC)
	p := testPayPal(t, func(r *http.Request) (int, any) {
		if r.URL.Path != "/v1/reporting/transactions" || r.URL.Query().Get("start_date") != "2026-10-31T16:00:00Z" ||
			r.URL.Query().Get("end_date") != "2026-11-01T15:59:59Z" {
			t.Fatal(r.URL)
		}
		record := map[string]any{"transaction_id": "CAPTURE123", "transaction_event_code": "T0006", "custom_field": paypalTag(paypalTestConfig) + "merchant-order", "invoice_id": "merchant-order",
			"transaction_amount": map[string]string{"currency_code": "USD", "value": "2.86"}, "transaction_initiation_date": "2026-11-01T10:00:00Z", "transaction_status": "S"}
		return 200, map[string]any{"transaction_details": []any{map[string]any{"transaction_info": record}, map[string]any{"transaction_info": map[string]string{"custom_field": "another store"}}},
			"page": 1, "total_pages": 1, "total_items": 2, "last_refreshed_datetime": "2026-11-02T00:00:00Z"}
	})
	p.now = func() time.Time { return day.Add(48 * time.Hour) }
	records, err := p.DownloadTradeBill(context.Background(), paypalTestConfig, day)
	if err != nil || len(records) != 1 || records[0].AmountFen != 286 || records[0].ProviderTradeNo != "CAPTURE123" {
		t.Fatal(records, err)
	}
	p.now = func() time.Time { return day.Add(16 * time.Hour) }
	if _, err := p.DownloadTradeBill(context.Background(), paypalTestConfig, day); err == nil {
		t.Fatal("immature settlement period accepted")
	}
}
