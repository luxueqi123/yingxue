package app

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"testing"
	"time"

	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/payment"
	"infinite-canvas/backend/internal/repository"
	plugins "infinite-canvas/backend/payment-plugins"
	sdk "infinite-canvas/backend/payment-sdk"
)

// Only the merchant boundary is substituted. The account, agreement, immutable
// order, wallet, verification, access checks and membership grants use the application.
type renewalTestMerchant struct {
	*plugins.PayPalProvider
	record  sdk.SubscriptionResult
	charges []sdk.SubscriptionTransaction
	event   sdk.SubscriptionNotification
}

func (m *renewalTestMerchant) CreateSubscription(_ context.Context, _ sdk.Config, req sdk.CreateSubscriptionRequest) (sdk.SubscriptionResult, error) {
	m.record = sdk.SubscriptionResult{AgreementID: req.AgreementID, PlanID: "P-TEST", SubscriptionID: "I-TEST", Status: "APPROVAL_PENDING", ApprovalURL: "https://www.paypal.com/checkoutnow?token=fixture"}
	return m.record, nil
}
func (m *renewalTestMerchant) QuerySubscription(_ context.Context, _ sdk.Config, req sdk.SubscriptionRequest) (sdk.SubscriptionResult, error) {
	if m.record.SubscriptionID != req.SubscriptionID || m.record.AgreementID != req.AgreementID {
		return sdk.SubscriptionResult{}, errors.New("agreement mismatch")
	}
	return m.record, nil
}
func (m *renewalTestMerchant) CancelSubscription(_ context.Context, _ sdk.Config, _ sdk.SubscriptionRequest) error {
	m.record.Status = "CANCELLED"
	return nil
}
func (m *renewalTestMerchant) SubscriptionTransactions(_ context.Context, _ sdk.Config, req sdk.SubscriptionTransactionsRequest) (sdk.SubscriptionTransactionsResult, error) {
	if m.record.SubscriptionID != req.SubscriptionID || m.record.AgreementID != req.AgreementID {
		return sdk.SubscriptionTransactionsResult{}, errors.New("unknown agreement")
	}
	return sdk.SubscriptionTransactionsResult{Transactions: m.charges}, nil
}
func (m *renewalTestMerchant) VerifySubscriptionNotification(_ context.Context, _ sdk.Config, h http.Header, _ []byte) (sdk.SubscriptionNotification, error) {
	if h.Get("X-Fixture-Verified") != "yes" {
		return sdk.SubscriptionNotification{}, errors.New("unverified fixture")
	}
	return m.event, nil
}

func TestMembershipRenewalRequiresBuyerConsentAndSettledTransaction(t *testing.T) {
	s, db, _, user := newAdminStorageDeleteTestService(t)
	merchant := &renewalTestMerchant{PayPalProvider: plugins.NewPayPalProvider(nil)}
	var err error
	if s.paymentRegistry, err = payment.NewRegistry(merchant); err != nil {
		t.Fatal(err)
	}
	if err := s.repo.EnsureCreatorPurchasePlans(); err != nil {
		t.Fatal(err)
	}
	if err := db.Save(&model.SystemSetting{Key: paymentSettingsKey, ValueJSON: `{"defaultCurrency":"CNY","usdCnyRate":"7.2"}`}).Error; err != nil {
		t.Fatal(err)
	}
	config := model.PaymentProviderConfig{ID: "pinned", ProviderID: renewalProviderID, PluginID: "yingxue-payment-paypal", Version: 1, Enabled: true, ConfigCipher: `{"publicBaseUrl":"https://canvas.example.test","subscriptionsEnabled":"true","subscriptionWebhookId":"fixture","settlementCurrency":"USD"}`}
	if err := db.Create(&config).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Save(&model.PluginPlatformState{PluginID: config.PluginID, Available: true}).Error; err != nil {
		t.Fatal(err)
	}
	plan := model.MembershipProductID("yingxue-creator-standard", 1)
	quote, err := s.MembershipRenewalQuote(user, plan)
	if err != nil {
		t.Fatal(err)
	}
	req := RenewalRequest{ProductID: plan, ExpectedAmountFen: quote.AmountFen, ExpectedSettlementAmountMinor: quote.SettlementAmountMinor, Currency: "USD", IdempotencyKey: "opt-in"}
	bad := req
	bad.ExpectedSettlementAmountMinor++
	if _, err := s.StartMembershipRenewal(t.Context(), user, bad); err == nil {
		t.Fatal("incorrect confirmed price accepted")
	}
	local, err := s.StartMembershipRenewal(t.Context(), user, req)
	if err != nil {
		t.Fatal(err)
	}
	repeated, err := s.StartMembershipRenewal(t.Context(), user, req)
	if err != nil || repeated.ID != local.ID {
		t.Fatalf("repeat: %+v %v", repeated, err)
	}
	var count int64
	if err := db.Model(&model.PaymentOrder{}).Count(&count).Error; err != nil || count != 0 {
		t.Fatalf("approval request purchased membership: %d %v", count, err)
	}
	if _, err := s.RefreshMembershipRenewal(t.Context(), &model.User{ID: "someone-else"}, local.ID, true); err == nil {
		t.Fatal("other user cancelled agreement")
	}
	merchant.record.Status = "ACTIVE"
	if _, err := s.RefreshMembershipRenewal(t.Context(), user, local.ID, false); err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.MembershipSubscription{}).Count(&count).Error; err != nil || count != 0 {
		t.Fatalf("activation without money granted membership: %d %v", count, err)
	}
	now := time.Now().UTC()
	merchant.event = sdk.SubscriptionNotification{EventID: "event-1", EventType: "PAYMENT.SALE.COMPLETED", SubscriptionID: *local.SubscriptionID, TransactionID: "SALE-1", PaidAt: now}
	raw, _ := json.Marshal(map[string]any{"id": "event-1", "event_type": merchant.event.EventType, "resource": map[string]string{"id": "SALE-1", "billing_agreement_id": *local.SubscriptionID}})
	if err := s.AcceptMembershipRenewalNotification(t.Context(), http.Header{}, raw); err == nil {
		t.Fatal("unverified notification accepted")
	}
	headers := http.Header{"X-Fixture-Verified": []string{"yes"}}
	if err := s.AcceptMembershipRenewalNotification(t.Context(), headers, raw); err == nil {
		t.Fatal("notice accepted before capture is present")
	}
	merchant.charges = []sdk.SubscriptionTransaction{{TransactionID: "SALE-1", Currency: "USD", AmountMinor: quote.SettlementAmountMinor, Status: "COMPLETED", PaidAt: now}}
	for i := 0; i < 2; i++ {
		if err := s.AcceptMembershipRenewalNotification(t.Context(), headers, raw); err != nil {
			t.Fatal(err)
		}
	}
	if err := db.Model(&model.PaymentOrder{}).Count(&count).Error; err != nil || count != 1 {
		t.Fatalf("paid order count: %d %v", count, err)
	}
	merchant.charges[0].Status = "REFUNDED"
	if _, err := s.RefreshMembershipRenewal(t.Context(), user, local.ID, false); err != nil {
		t.Fatal(err)
	}
	var reversed model.PaymentOrder
	if err := db.First(&reversed, "provider_trade_no = ?", "SALE-1").Error; err != nil || reversed.ProviderStatus != "REFUNDED" {
		t.Fatalf("refunded transaction lost: %s %v", reversed.ProviderStatus, err)
	}
	local, err = s.RefreshMembershipRenewal(t.Context(), user, local.ID, true)
	if err != nil || local.Status != "CANCELLED" {
		t.Fatalf("cancel: %+v %v", local, err)
	}
	terms, err := repository.New(db).MembershipSubscriptions(user.ID)
	if err != nil || len(terms) != 1 {
		t.Fatalf("cancellation altered paid term: %+v %v", terms, err)
	}
}
