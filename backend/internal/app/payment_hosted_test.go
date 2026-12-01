package app

import (
	"context"
	"errors"
	"net/http"
	"testing"
	"time"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/payment"
	"infinite-canvas/backend/internal/platform"
	"infinite-canvas/backend/internal/repository"
)

type hostedPaymentFixture struct {
	payment.Provider
	checkout     payment.Checkout
	notification payment.Notification
	result       payment.Result
	queries      []payment.QueryRequest
	creates      int
}

func (p *hostedPaymentFixture) Descriptor() payment.Descriptor {
	return payment.Descriptor{ID: "paypal-checkout", PluginID: "test-hosted", CheckoutMode: "redirect"}
}
func (p *hostedPaymentFixture) QueryOrder(_ context.Context, _ payment.Config, q payment.QueryRequest) (payment.Result, error) {
	p.queries = append(p.queries, q)
	return p.result, nil
}
func (p *hostedPaymentFixture) CloseOrder(context.Context, payment.Config, payment.CloseRequest) (payment.Result, error) {
	return payment.Result{}, errors.New("provider has not confirmed closure")
}
func (p *hostedPaymentFixture) CreateOrder(context.Context, payment.Config, payment.CreateRequest) (payment.Checkout, error) {
	p.creates++
	return p.checkout, nil
}
func (p *hostedPaymentFixture) VerifyNotification(_ context.Context, _ payment.Config, h http.Header, _ []byte) (payment.Notification, error) {
	if h.Get("Fixture-Signature") != "valid" {
		return payment.Notification{}, errors.New("invalid signature")
	}
	return p.notification, nil
}

func TestHostedPaymentIdentityRefreshCallbacksAndClose(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file:hosted-payments?mode=memory&cache=shared"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	rawDB, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = rawDB.Close() })
	if err := db.AutoMigrate(&model.PaymentOrder{}, &model.PaymentProviderConfig{}, &model.PaymentNotification{}, &model.CreditAccount{}, &model.CreditLedgerEntry{}); err != nil {
		t.Fatal(err)
	}
	order := model.PaymentOrder{
		ID: "purchase", UserID: "buyer", ProviderID: "paypal-checkout", PluginID: "test-hosted",
		ProviderConfigID: "original", ProviderConfigVersion: 1, IdempotencyKey: "intent", MerchantOrderNo: "merchant",
		Status: model.PaymentOrderCreateFailed, CheckoutMode: "redirect", AmountFen: 600, Currency: "CNY",
		ChargeCurrency: "USD", ChargeAmountFen: 82, CreditsMicrocredits: 600000000, ExpiresAt: time.Now().Add(time.Hour),
	}
	for _, value := range []any{&order,
		&model.PaymentProviderConfig{ID: "original", ProviderID: order.ProviderID, PluginID: order.PluginID, Version: 1, ConfigCipher: "{}"},
		&model.PaymentProviderConfig{ID: "rotated", ProviderID: order.ProviderID, PluginID: order.PluginID, Version: 2, ConfigCipher: "{}"},
	} {
		if err := db.Create(value).Error; err != nil {
			t.Fatal(err)
		}
	}
	p := &hostedPaymentFixture{checkout: payment.Checkout{Mode: "redirect", Value: "https://example.com/checkout", ExpiresAt: order.ExpiresAt, ProviderOrderID: "hosted123"}}
	registry, err := payment.NewRegistry(p)
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("REDIS_URL", "")
	coordinator, err := platform.NewCoordinator("sqlite")
	if err != nil {
		t.Fatal(err)
	}
	s := &Service{repo: repository.New(db), dataDir: t.TempDir(), coordinator: coordinator, paymentRegistry: registry}
	actor := &model.User{ID: order.UserID}
	ctx := context.Background()
	if _, err = s.RefreshPaymentCheckout(ctx, actor, order.ID); err != nil || p.creates != 1 || len(p.queries) != 0 {
		t.Fatalf("ambiguous create replay: %v", err)
	}
	err = s.repo.SetPaymentOrderCheckout(order.ID, "redirect", "https://example.com/other", order.ExpiresAt, "different")
	if !errors.Is(err, repository.ErrPaymentOrderStateConflict) {
		t.Fatalf("replaced payable checkout: %v", err)
	}
	p.result = payment.Result{ProviderOrderID: p.checkout.ProviderOrderID, MerchantOrderNo: order.MerchantOrderNo, AmountFen: 82, Currency: "USD", ProviderStatus: "CREATED"}
	if _, err = s.RefreshPaymentCheckout(ctx, actor, order.ID); err != nil || p.creates != 1 || len(p.queries) != 1 || !p.queries[0].CaptureApproved || p.queries[0].AmountFen != 82 {
		t.Fatalf("live checkout reuse: %v %+v", err, p.queries)
	}
	p.result.ProviderOrderID = "other"
	if _, err = s.RefreshPaymentCheckout(ctx, actor, order.ID); !errors.Is(err, repository.ErrPaymentEvidenceMismatch) {
		t.Fatalf("wrong session accepted: %v", err)
	}
	p.result.ProviderOrderID = p.checkout.ProviderOrderID
	p.queries = nil
	if _, err = s.ClosePaymentOrder(ctx, actor, order.ID); err == nil {
		t.Fatal("ambiguous cancellation was acknowledged")
	}
	saved, err := s.repo.PaymentOrder(order.ID)
	if err != nil || saved.Status != model.PaymentOrderClosing {
		t.Fatalf("unconfirmed closure: %+v %v", saved, err)
	}
	for _, q := range p.queries {
		if q.ProviderOrderID != p.checkout.ProviderOrderID || q.CaptureApproved {
			t.Fatalf("close initiated capture: %+v", q)
		}
	}
	body := []byte(`{"event_type":"CHECKOUT.ORDER.APPROVED","resource":{"id":"hosted123"}}`)
	config, err := s.paypalNotificationConfig(body)
	if err != nil || config.ID != "original" {
		t.Fatalf("rotated config: %+v %v", config, err)
	}
	headers := http.Header{"Fixture-Signature": []string{"valid"}}
	p.notification = payment.Notification{EventID: "unrelated", Ignored: true}
	if err = s.AcceptPaymentNotification(ctx, order.ProviderID, "", nil, body); err == nil {
		t.Fatal("unsigned ignored event accepted")
	}
	if err = s.AcceptPaymentNotification(ctx, order.ProviderID, "", headers, body); err != nil {
		t.Fatal(err)
	}
	p.result.Paid, p.result.ProviderTradeNo, p.result.ProviderStatus = true, "capture-1", "COMPLETED"
	p.notification = payment.Notification{EventID: "confirmed", RequiresQuery: true, Result: p.result}
	for i := 0; i < 2; i++ {
		if err = s.AcceptPaymentNotification(ctx, order.ProviderID, "", headers, body); err != nil {
			t.Fatal(err)
		}
	}
	var credits model.CreditAccount
	if err = db.Where("user_id = ?", order.UserID).First(&credits).Error; err != nil || credits.AvailableMicrocredits != order.CreditsMicrocredits {
		t.Fatalf("late payment balance: %v %v", credits.AvailableMicrocredits, err)
	}
	saved, err = s.repo.PaymentOrder(order.ID)
	if err != nil || saved.ProviderTradeNo == nil || *saved.ProviderTradeNo != "capture-1" || saved.Status != model.PaymentOrderCredited || saved.ProviderOrderID != "hosted123" {
		t.Fatalf("capture settlement: %+v %v", saved, err)
	}
	var entries int64
	if err = db.Model(&model.PaymentNotification{}).Count(&entries).Error; err != nil || entries != 1 {
		t.Fatalf("inbox: %d %v", entries, err)
	}
}
