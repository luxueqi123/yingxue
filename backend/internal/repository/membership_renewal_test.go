package repository

import (
	"encoding/json"
	"errors"
	"testing"
	"time"

	"infinite-canvas/backend/internal/model"
)

func TestMembershipRecurringChargesAndReversalsAreIdempotent(t *testing.T) {
	db := memberDB(t)
	if err := db.AutoMigrate(&model.MembershipRenewal{}, &model.MembershipRenewalReversal{}); err != nil {
		t.Fatal(err)
	}
	repo := New(db)
	plan := model.MembershipPlan{ID: "standard", Name: "标准版", Version: 1, CreditsAtPurchase: true, MonthlyCreditsMicrocredits: 100_000_000}
	raw, err := json.Marshal(plan)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	owner := "member"
	row := model.MembershipRenewal{ID: "first", UserID: owner, ActiveUser: &owner, IdempotencyKey: "consent-1", ProductID: "product", PlanName: plan.Name, PlanSnapshot: string(raw), Months: 1, AmountFen: 100, CreditsMicrocredits: 100_000_000, Currency: "CNY", SettlementAmountMinor: 14, SettlementCurrency: "USD", Status: "CREATING", CreatedAt: now, SyncAfter: now}
	if _, err := repo.ReserveMembershipRenewal(&row); err != nil {
		t.Fatal(err)
	}
	other := row
	other.ID = "second"
	other.IdempotencyKey = "consent-2"
	if _, err := repo.ReserveMembershipRenewal(&other); !errors.Is(err, ErrMembershipRenewalConflict) {
		t.Fatal("duplicate active agreement", err)
	}
	external := "I-SUB"
	row.SubscriptionID = &external
	row.ProviderPlanID = "P-PLAN"
	row.Status = "APPROVAL_PENDING"
	row.ApprovalURL = "https://www.paypal.com/approval"
	if err := repo.AttachRenewalApproval(&row); err != nil {
		t.Fatal(err)
	}
	recs := []MembershipRenewalReceipt{{ID: "SALE-1", Currency: "USD", AmountMinor: 14, PaidAt: now}}
	apply := func(rs []MembershipRenewalReceipt, status string) error {
		return repo.ApplyRenewalReceipts(row.ID, external, "P-PLAN", status, nil, rs, now)
	}
	wrong := append([]MembershipRenewalReceipt{}, recs...)
	wrong[0].Currency = "EUR"
	if err := apply(wrong, "ACTIVE"); !errors.Is(err, ErrPaymentEvidenceMismatch) {
		t.Fatal("currency mismatch accepted", err)
	}
	for i := 0; i < 2; i++ {
		if err := apply(recs, "ACTIVE"); err != nil {
			t.Fatal(err)
		}
	}
	if err := repo.RecordRenewalReversal(row.ID, "SALE-2", "EVENT-2", "REVERSED"); err != nil {
		t.Fatal(err)
	}
	recs = append(recs, MembershipRenewalReceipt{ID: "SALE-2", Currency: "USD", AmountMinor: 14, PaidAt: now.AddDate(0, 1, 0)}, MembershipRenewalReceipt{ID: "SALE-3", Currency: "USD", AmountMinor: 14, PaidAt: now.AddDate(0, 2, 0)})
	if err := apply(recs, "ACTIVE"); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err := repo.RecordRenewalReversal(row.ID, "SALE-1", "EVENT-1", "REFUNDED"); err != nil {
			t.Fatal(err)
		}
	}
	if err := apply(recs, "CANCELLED"); err != nil {
		t.Fatal(err)
	}
	saved, err := repo.RenewalForUser(owner, row.ID)
	if err != nil || saved.ActiveUser != nil || saved.Status != "CANCELLED" {
		t.Fatalf("cancel: %+v %v", saved, err)
	}
	var count int64
	if err := db.Model(&model.MembershipSubscription{}).Where("user_id = ?", owner).Count(&count).Error; err != nil || count != 2 {
		t.Fatalf("expected two paid periods, got %d %v", count, err)
	}
	var account model.CreditAccount
	if err := db.First(&account, "user_id = ?", owner).Error; err != nil || account.AvailableMicrocredits != 200_000_000 {
		t.Fatalf("balance %d %v", account.AvailableMicrocredits, err)
	}
	var order model.PaymentOrder
	if err := db.First(&order, "provider_trade_no = ?", "SALE-1").Error; err != nil || order.ProviderStatus != "REFUNDED" {
		t.Fatalf("reversal was lost: %s %v", order.ProviderStatus, err)
	}
}
