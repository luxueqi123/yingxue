package app

import (
	"infinite-canvas/backend/internal/model"
	"testing"
	"time"
)

func TestReferralCampaignGrantsFreezesRecoversAndPreservesHistory(t *testing.T) {
	s, db := newReferralTestService(t)
	if err := db.AutoMigrate(&model.ReferralReward{}, &model.PaymentOrder{}, &model.AdminAuditEvent{}); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"promoter", "friend", "second", "before", "admin"} {
		role := model.UserRoleUser
		if id == "admin" {
			role = model.UserRoleAdmin
		}
		if err := db.Create(&model.User{ID: id, Username: id, Role: role, Status: model.UserStatusActive}).Error; err != nil {
			t.Fatal(err)
		}
	}
	owner, _ := s.repo.User("promoter")
	admin, _ := s.repo.User("admin")
	base := ReferralSetting{Enabled: true, Mode: ReferralModeAll, CommissionRateBasisPoints: 1000}
	saveReferralTestSetting(t, db, base)
	view, err := s.ReferralOverview(owner)
	if err != nil {
		t.Fatal(err)
	}
	if err = s.tryBindReferral("before", view.Code); err != nil {
		t.Fatal(err)
	}
	base.Rewards = &model.ReferralRewardPolicy{RegistrationCredits: 2, WelcomeCredits: 3, FirstOrderRateBasisPoints: 500, FirstOrderCapCredits: 3, HoldDays: 1, Tiers: []model.ReferralTier{{PaidFriends: 2, RateBasisPoints: 1500}}}
	configured, err := s.UpdateReferralSetting(admin, base)
	if err != nil {
		t.Fatal(err)
	}
	start := configured.Rewards.EffectiveAt
	if start.IsZero() {
		t.Fatal("no effective time")
	}
	for i := 0; i < 2; i++ {
		if err = s.tryBindReferral("friend", view.Code); err != nil {
			t.Fatal(err)
		}
	}
	if err = s.tryBindReferral("second", view.Code); err != nil {
		t.Fatal(err)
	}
	create := func(id, user string, at time.Time) *model.PaymentOrder {
		t.Helper()
		v := &model.PaymentOrder{ID: id, UserID: user, IdempotencyKey: id, MerchantOrderNo: id, ProviderID: "test", ProductKind: model.TopupProductKindCredits, Status: model.PaymentOrderCredited, AmountFen: 100, CreditsMicrocredits: 100 * CreditScale, CreditedAt: &at}
		if err := db.Create(v).Error; err != nil {
			t.Fatal(err)
		}
		for i := 0; i < 2; i++ {
			if err := s.tryGrantReferralCommission(v); err != nil {
				t.Fatal(err)
			}
		}
		return v
	}
	create("old", "before", start.Add(-time.Hour))
	create("new1", "friend", start.Add(time.Second))
	create("new2", "second", start.Add(2*time.Second))
	create("new3", "friend", start.Add(3*time.Second))
	var private []*model.ReferralReward
	if err = db.Where("user_id=?", "friend").Find(&private).Error; err != nil || len(private) != 2 {
		t.Fatalf("friend rewards %d %v", len(private), err)
	}
	if private[0].Status != "locked" {
		t.Fatal("released before hold")
	}
	find := func(kind, event string) *model.ReferralReward {
		t.Helper()
		var v model.ReferralReward
		if err := db.First(&v, "event_key=?", kind+":"+event).Error; err != nil {
			t.Fatal(err)
		}
		return &v
	}
	welcome := find("welcome", "friend")
	register := find("registration", "friend")
	if err = s.RevokeReferralReward(owner, welcome.ID, "test"); err == nil {
		t.Fatal("user revoked another reward")
	}
	if err = s.RevokeReferralReward(admin, register.ID, "duplicate enrollment"); err != nil {
		t.Fatal(err)
	}
	future := start.Add(3 * 24 * time.Hour)
	for i := 0; i < 2; i++ {
		if err = s.repo.SettleDueReferralRewards(future); err != nil {
			t.Fatal(err)
		}
	}
	balance := func(id string) int64 {
		t.Helper()
		var a model.CreditAccount
		if err := db.First(&a, "user_id=?", id).Error; err != nil {
			t.Fatal(err)
		}
		if a.GiftAvailableMicrocredits+a.TopupAvailableMicrocredits+a.LegacyAvailableMicrocredits != a.AvailableMicrocredits || a.GiftAvailableMicrocredits < 0 {
			t.Fatalf("reward sources do not match balance: %+v", a)
		}
		return a.AvailableMicrocredits
	}
	// The pre-campaign paid friend counts toward the tier, but the old order earns no new bonus.
	if want := int64(40+2+15) * CreditScale; balance("promoter") != want {
		t.Fatalf("promoter balance %d want %d", balance("promoter"), want)
	}
	if want := int64(6) * CreditScale; balance("friend") != want {
		t.Fatalf("friend got %d", balance("friend"))
	}
	var count int64
	db.Model(&model.ReferralReward{}).Where("payment_order_id=?", "old").Count(&count)
	if count != 0 {
		t.Fatal("retroactive reward")
	}
	if err = db.Model(&model.CreditAccount{}).Where("user_id = ?", "friend").Updates(map[string]any{"available_microcredits": CreditScale, "gift_available_microcredits": CreditScale}).Error; err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err = s.RevokeReferralReward(admin, welcome.ID, "test recovery"); err != nil {
			t.Fatal(err)
		}
	}
	w := find("welcome", "friend")
	if w.Status != "recovering" || w.RecoveredMicrocredits != CreditScale || balance("friend") != 0 {
		t.Fatalf("partial recovery: %+v", w)
	}
	if err = db.Model(&model.CreditAccount{}).Where("user_id = ?", "friend").Updates(map[string]any{"available_microcredits": 4 * CreditScale, "topup_available_microcredits": 4 * CreditScale}).Error; err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err = s.repo.SettleDueReferralRewards(future); err != nil {
			t.Fatal(err)
		}
	}
	w = find("welcome", "friend")
	if w.Status != "revoked" || w.RecoveredMicrocredits != 3*CreditScale || balance("friend") != 2*CreditScale {
		t.Fatalf("completed recovery: %+v", w)
	}
	rows, err := s.ReferralActivityRewards(owner, false, 1, 30)
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range rows.Rewards {
		if r.UserID != "promoter" {
			t.Fatal("leaked another account's rewards")
		}
	}
	if _, err = s.ReferralActivityRewards(owner, true, 1, 30); err == nil {
		t.Fatal("ordinary user listed admin rewards")
	}
}
