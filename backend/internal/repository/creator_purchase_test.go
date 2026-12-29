package repository

import (
	"encoding/json"
	"errors"
	"testing"
	"time"

	"infinite-canvas/backend/internal/model"
)

func TestCreatorPurchaseSeedsRetainAdministratorPrices(t *testing.T) {
	db := memberDB(t)
	repo := New(db)
	if err := repo.EnsureCreatorPurchasePlans(); err != nil {
		t.Fatal(err)
	}
	const planID = "yingxue-creator-standard"
	if err := db.Model(&model.MembershipPlan{}).Where("id = ?", planID).Updates(map[string]any{"enabled": false, "monthly_amount_fen": 2500}).Error; err != nil {
		t.Fatal(err)
	}
	if err := repo.EnsureCreatorPurchasePlans(); err != nil {
		t.Fatal(err)
	}
	var plan model.MembershipPlan
	if err := db.First(&plan, "id = ?", planID).Error; err != nil || plan.Enabled || plan.MonthlyAmountFen != 2500 {
		t.Fatalf("operator's changes lost: %v, %v", plan, err)
	}
	var count int64
	if err := db.Model(&model.TopupProduct{}).Where("membership_plan_id = ?", planID).Count(&count).Error; err != nil || count != 3 {
		t.Fatalf("membership periods: %d, %v", count, err)
	}
}

func TestCreatorPurchaseTeamAndIndividualSettlement(t *testing.T) {
	db := memberDB(t)
	if err := db.AutoMigrate(&model.Team{}, &model.TeamSeatGrant{}, &model.TeamMembership{}); err != nil {
		t.Fatal(err)
	}
	repo := New(db)
	plan := model.MembershipPlan{
		ID: "standard", Name: "标准版", Version: 1, Enabled: true, CreditsAtPurchase: true,
		MonthlyAmountFen: 20221, QuarterlyAmountFen: 60662, AnnualAmountFen: 202208,
		MonthlyCreditsMicrocredits: 20221 * model.MicrocreditsPerCNYFen, ConcurrentTasks: 1,
	}
	products, err := plan.Products()
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&products).Error; err != nil {
		t.Fatal(err)
	}
	for _, row := range []any{&model.Team{ID: "company", Name: "创作组", OwnerUserID: "owner", Status: model.TeamActive}, &model.CreditAccount{Kind: model.CreditAccountTeamPool, TeamID: "company"}} {
		if err := db.Create(row).Error; err != nil {
			t.Fatal(err)
		}
	}
	for _, purchase := range []struct {
		id          string
		kind        model.TopupProductKind
		team, renew string
		seats       int
		months      int
		price       int64
	}{
		{"personal", model.TopupProductKindMembership, "", "", 0, 3, 60662},
		{"team", model.TopupProductKindTeamSeats, "company", "", 2, 1, 40442},
		{"renew", model.TopupProductKindTeamSeats, "company", "team", 2, 1, 40442},
	} {
		encoded, _ := json.Marshal(plan)
		order := model.PaymentOrder{ID: purchase.id, UserID: "owner", ProductID: model.MembershipProductID(plan.ID, purchase.months), ProductKind: purchase.kind, ProductName: plan.Name, ProviderID: "test", Currency: "CNY", ChargeCurrency: "CNY", MerchantOrderNo: purchase.id, IdempotencyKey: purchase.id, Status: model.PaymentOrderPending, AmountFen: purchase.price, ChargeAmountFen: purchase.price, CreditsMicrocredits: purchase.price * model.MicrocreditsPerCNYFen, TeamID: purchase.team, SeatCount: purchase.seats, SeatRenewalID: purchase.renew, MembershipSnapshotJSON: string(encoded), MembershipMonths: purchase.months}
		if _, created, err := repo.ReservePurchase(&order, nil); err != nil || !created {
			t.Fatalf("reserve %s: %t %v", purchase.id, created, err)
		}
		evidence := PaymentEvidence{ProviderTradeNo: purchase.id, AmountFen: purchase.price, Currency: "CNY"}
		wrong := evidence
		wrong.AmountFen--
		if _, _, err := repo.CompletePaymentOrder("test", purchase.id, wrong); !errors.Is(err, ErrPaymentEvidenceMismatch) {
			t.Fatalf("mismatched value: %v", err)
		}
		for i := 0; i < 2; i++ {
			if _, granted, err := repo.CompletePaymentOrder("test", purchase.id, evidence); err != nil || granted != (i == 0) {
				t.Fatalf("settle %s %d: %t %v", purchase.id, i, granted, err)
			}
		}
	}
	var pool, personal model.CreditAccount
	if err := db.First(&pool, "id = ?", model.TeamPoolCreditAccountID("company")).Error; err != nil || pool.TopupAvailableMicrocredits != pool.AvailableMicrocredits || pool.AvailableMicrocredits != 80884*model.MicrocreditsPerCNYFen {
		t.Fatalf("team pool %v %v", pool, err)
	}
	if err := db.First(&personal, "id = ?", model.PersonalCreditAccountID("owner")).Error; err != nil || personal.GiftAvailableMicrocredits != personal.AvailableMicrocredits || personal.AvailableMicrocredits != 60662*model.MicrocreditsPerCNYFen {
		t.Fatalf("personal %v %v", personal, err)
	}
	usage, err := repo.TeamSeatUsage("company", time.Now())
	if err != nil || usage.Capacity != 2 || len(usage.Grants) != 2 || !usage.Grants[0].EndsAt.Equal(usage.Grants[1].StartsAt) {
		t.Fatalf("renewed seats %v %v", usage, err)
	}
}

func TestCreatorPurchaseVideoPaymentQueuesOnceOrCreditsWallet(t *testing.T) {
	for _, eligible := range []bool{true, false} {
		name := "queued"
		if !eligible {
			name = "wallet"
		}
		t.Run(name, func(t *testing.T) {
			db := memberDB(t)
			repo := New(db)
			if err := db.AutoMigrate(&model.User{}, &model.Task{}, &model.Resource{}, &model.TaskResourceReference{}, &model.WorkbenchTool{}, &model.VideoTemplatePurchase{}); err != nil {
				t.Fatal(err)
			}
			for _, v := range []any{&model.User{ID: "buyer", Username: "buyer", Status: model.UserStatusActive}, &model.WorkbenchTool{ID: "clip", Kind: "video", Enabled: true}, &model.Resource{ID: "input", UserID: "buyer", Status: model.ResourceStatusReady}} {
				if err := db.Create(v).Error; err != nil {
					t.Fatal(err)
				}
			}
			createCreditSourceAccount(t, repo, "buyer", 100, 0, 0, 0, 200)
			spec := &TemplateTaskSnapshot{Task: model.Task{ID: "video", UserID: "buyer", Type: "canvas_video", Operation: "reference_to_video", Status: model.TaskStatusQueued, BillingOrderID: "bill"}, Billing: model.BillingOrder{ID: "bill", TaskID: "video", UserID: "buyer", AmountMicrocredits: 1_400_000, IdempotencyKey: "video"}}
			spec.Task.InputJSON = `{"resourceIds":["input"]}`
			order := model.PaymentOrder{ID: "paid", ProductID: "clip", ProductKind: model.TopupProductKindTemplateVideo, TemplateTaskID: "video", UserID: "buyer", ProviderID: "test", MerchantOrderNo: "charge", IdempotencyKey: "key", Status: model.PaymentOrderPending, AmountFen: 2, ChargeAmountFen: 2, Currency: "CNY", ChargeCurrency: "CNY", CreditsMicrocredits: 2_000_000, PurchaseFingerprint: "clip-intent"}
			if _, created, err := repo.ReservePurchase(&order, spec); err != nil || !created {
				t.Fatalf("reserve: %v", err)
			}
			changed := order
			changed.PurchaseFingerprint = "different"
			if _, _, err := repo.ReservePurchase(&changed, spec); !errors.Is(err, ErrPurchaseIdentity) {
				t.Fatalf("different intent: %v", err)
			}
			admit := func(*Repository, *model.Task) (int, bool, error) { return 3, eligible, nil }
			for i := 0; i < 2; i++ {
				paid, granted, err := repo.SettleVerifiedPurchase("test", "charge", PaymentEvidence{ProviderTradeNo: "gateway", AmountFen: 2, Currency: "CNY"}, admit)
				if err != nil || granted != (i == 0) || paid.TemplateCreditReturned == eligible {
					t.Fatalf("settle %d: %v %t %v", i, paid, granted, err)
				}
			}
			var tasks, prepared int64
			if err := db.Model(&model.Task{}).Count(&tasks).Error; err != nil {
				t.Fatal(err)
			}
			if err := db.Model(&model.VideoTemplatePurchase{}).Count(&prepared).Error; err != nil {
				t.Fatal(err)
			}
			var balance model.CreditAccount
			if err := db.First(&balance, "id = ?", model.PersonalCreditAccountID("buyer")).Error; err != nil {
				t.Fatal(err)
			}
			wantAvailable, wantReserved, wantTasks := int64(2_000_000), int64(0), int64(0)
			if eligible {
				wantAvailable, wantReserved, wantTasks = 600_000, 1_400_000, 1
			}
			var refs int64
			if err := db.Model(&model.TaskResourceReference{}).Where("task_id = ? AND resource_id = ?", "video", "input").Count(&refs).Error; err != nil || refs != wantTasks {
				t.Fatalf("template task references=%d, want %d: %v", refs, wantTasks, err)
			}
			if balance.AvailableMicrocredits != wantAvailable+100 || balance.ReservedMicrocredits != wantReserved || tasks != wantTasks || prepared != 0 {
				t.Fatalf("available=%d reserved=%d tasks=%d prepared=%d", balance.AvailableMicrocredits, balance.ReservedMicrocredits, tasks, prepared)
			}
			assertCreditSourceAccountByID(t, repo, balance.ID, model.CreditAccount{
				AvailableMicrocredits: wantAvailable + 100, ReservedMicrocredits: wantReserved,
				GiftAvailableMicrocredits: 100, VideoAvailableMicrocredits: 200,
				TopupAvailableMicrocredits: wantAvailable, TopupReservedMicrocredits: wantReserved,
			})
			if eligible {
				var billing model.BillingOrder
				if err := db.First(&billing, "id = ?", "bill").Error; err != nil || billing.TopupReservedMicrocredits != wantReserved || billing.GiftReservedMicrocredits != 0 || billing.VideoReservedMicrocredits != 0 {
					t.Fatalf("cash reservation must use the new payment: %v, %v", billing, err)
				}
			}
		})
	}
}
