package handler

import (
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/repository"
)

func TestStudioTrialBindingOwnershipAndPaidQuarter(t *testing.T) {
	f := newCommunityHTTPFixture(t, "")
	repo := repository.New(f.db)
	if err := repo.EnsureCreatorPurchasePlans(); err != nil {
		t.Fatal(err)
	}
	call := func(role, method, path string, req any, code int, out any) {
		t.Helper()
		communityHTTPData(t, f.request(t, method, "/api"+path, req, role, nil), code, out)
	}
	call("admin", "PATCH", "/admin/settings/features", gin.H{"creditsEnabled": true, "customChannelsEnabled": true}, 200, nil)
	var catalog struct {
		Plans []struct {
			Family, Currency, QuarterlyProductID string
			QuarterlyAmountFen                   int64
		}
	}
	call("", "GET", "/public/membership-plans", nil, 200, &catalog)
	found := false
	for _, p := range catalog.Plans {
		if p.Family == "home" {
			found = p.Currency == "USD" && p.QuarterlyAmountFen == 2550 && p.QuarterlyProductID == model.StudioPassProductID
		}
	}
	if !found {
		t.Fatal("missing USD quarterly studio offer")
	}
	path := "/membership/home/projects/fixture-canvas"
	settings := gin.H{"channelId": "own-provider", "modelId": "my/video-v1"}
	call("author", "PUT", path, settings, 403, nil)
	call("", "POST", "/membership/home/trial", nil, 401, nil)
	var home struct{ Home repository.StudioHome }
	for i := 0; i < 2; i++ {
		call("author", "POST", "/membership/home/trial", nil, 200, &home)
	}
	if !home.Home.Active || home.Home.TrialEligible || home.Home.EndsAt == nil {
		t.Fatalf("trial: %#v", home)
	}
	trialEnd := *home.Home.EndsAt
	call("viewer", "PUT", path, settings, 404, nil)
	var saved struct{ Binding *model.StudioProjectBinding }
	call("author", "PUT", path, settings, 200, &saved)
	call("author", "GET", path, nil, 200, &saved)
	if saved.Binding == nil || saved.Binding.ModelID != "my/video-v1" || saved.Binding.ChannelID != "own-provider" {
		t.Fatalf("binding: %+v", saved)
	}
	call("author", "DELETE", path, nil, 200, &saved)
	if saved.Binding != nil {
		t.Fatal("binding not removed")
	}
	product, err := repo.TopupProduct(model.StudioPassProductID)
	if err != nil {
		t.Fatal(err)
	}
	order := model.PaymentOrder{ID: "studio-payment", UserID: "community-author", ProductID: product.ID, ProductKind: product.Kind, ProductName: product.Name, ProviderID: "isolated", IdempotencyKey: "one-quarter", MerchantOrderNo: "one-quarter", AmountFen: 2550, Currency: "USD", ChargeAmountFen: 2550, ChargeCurrency: "USD", Status: model.PaymentOrderPending}
	if _, _, err := repo.ReservePurchase(&order, nil); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if _, _, err := repo.CompletePaymentOrder("isolated", "one-quarter", repository.PaymentEvidence{ProviderTradeNo: "local-settlement", AmountFen: 2550, Currency: "USD"}); err != nil {
			t.Fatal(err)
		}
	}
	next, err := repo.StudioHome("community-author", time.Now().UTC())
	if err != nil || next.EndsAt == nil || !next.EndsAt.Equal(repository.MembershipMonthBoundary(trialEnd, 3)) {
		t.Fatalf("paid quarter: %#v %v", next, err)
	}
	var grants int64
	if err := f.db.Model(&model.CreditLedgerEntry{}).Where("payment_order_id = ?", order.ID).Count(&grants).Error; err != nil || grants != 0 {
		t.Fatal("studio generated wallet credits", grants, err)
	}
	if err := f.db.Model(&model.StudioPassTerm{}).Where("user_id = ?", "community-author").Update("ends_at", time.Now().Add(-time.Hour)).Error; err != nil {
		t.Fatal(err)
	}
	call("author", "PUT", path, settings, 403, nil)
	call("author", "GET", path, nil, 200, &saved)
	if saved.Binding != nil {
		t.Fatal("expired binding returned")
	}
	call("author", "POST", "/membership/home/trial", nil, 200, &home)
	if home.Home.Active || home.Home.TrialEligible {
		t.Fatal("trial restarted")
	}
}
