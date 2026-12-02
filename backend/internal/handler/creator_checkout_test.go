package handler

import (
	"crypto/md5"
	"fmt"
	"net/url"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/repository"
	"infinite-canvas/backend/internal/service"
)

// The official Epay submit adapter signs an offline checkout URL. No external
// payment or merchant account is used while exercising the real HTTP callback.
func TestCreatorPurchaseHTTPSeatCheckout(t *testing.T) {
	f := newCommunityHTTPFixture(t, "")
	if err := repository.New(f.db).EnsureCreatorPurchasePlans(); err != nil {
		t.Fatal(err)
	}
	call := func(who, method, path string, body any, status int, out any) {
		t.Helper()
		communityHTTPData(t, f.request(t, method, "/api"+path, body, who, nil), status, out)
	}
	call("admin", "PATCH", "/admin/settings/features", gin.H{"teamsEnabled": true, "creditsEnabled": true}, 200, nil)
	var team repository.TeamSummary
	call("author", "POST", "/teams", gin.H{"name": "席位验收"}, 200, &team)
	base := "/teams/" + team.ID
	var inv repository.TeamInvitationView
	call("author", "POST", base+"/invitations", gin.H{"inviteeUserId": "community-viewer"}, 200, &inv)
	accept := "/team-invitations/" + inv.ID + "/accept"
	call("viewer", "POST", accept, nil, 409, nil)

	configureFixtureEpay(t, f)
	product := model.MembershipProductID("yingxue-creator-standard", 1)
	input := gin.H{"productId": product, "providerId": "epay", "method": "alipay", "idempotencyKey": "two-creator-seats", "teamId": team.ID, "seatCount": 2, "expectedAmountFen": 40442}
	call("viewer", "POST", "/payments/topup-orders", input, 404, nil)
	var receipt struct{ Order service.PaymentOrderView }
	call("author", "POST", "/payments/topup-orders", input, 200, &receipt)
	paid := receipt.Order
	if paid.AmountFen != 40442 || paid.ProductKind != model.TopupProductKindTeamSeats || paid.Status != model.PaymentOrderPending || paid.Checkout.Mode != "redirect" {
		t.Fatalf("unexpected checkout: %+v", paid)
	}
	call("author", "POST", "/payments/topup-orders", input, 200, &receipt)
	if receipt.Order.ID != paid.ID {
		t.Fatal("charged twice")
	}
	call("viewer", "GET", "/payments/topup-orders/"+paid.ID, nil, 404, nil)

	settleFixtureEpayTwice(t, f, paid.MerchantOrderNo, "404.42")
	call("author", "GET", "/payments/topup-orders/"+paid.ID, nil, 200, &receipt)
	if receipt.Order.Status != model.PaymentOrderCredited {
		t.Fatalf("order %s", receipt.Order.Status)
	}
	call("viewer", "POST", accept, nil, 200, nil)
	var members []repository.TeamMemberView
	call("author", "GET", base+"/members", nil, 200, &members)
	var memberID string
	for _, m := range members {
		if m.UserID == "community-viewer" {
			memberID = m.ID
		}
	}
	if memberID == "" {
		t.Fatal("accepted member missing")
	}
	budgetPath := base + "/members/" + memberID + "/budget"
	budget := gin.H{"monthlyBudgetMicrocredits": 25000000}
	call("viewer", "PATCH", budgetPath, budget, 403, nil)
	call("author", "PATCH", budgetPath, budget, 200, nil)
	call("author", "PATCH", budgetPath, gin.H{}, 400, nil)
	call("author", "PATCH", budgetPath, gin.H{"monthlyBudgetMicrocredits": -1}, 400, nil)
	call("author", "GET", base+"/members", nil, 200, &members)
	for _, m := range members {
		if m.ID == memberID && (m.MonthlyBudgetMicrocredits == nil || *m.MonthlyBudgetMicrocredits != 25000000) {
			t.Fatal("monthly budget not persisted")
		}
	}
	call("author", "PATCH", budgetPath, gin.H{"monthlyBudgetMicrocredits": nil}, 200, nil)
	var used repository.TeamSeatUsage
	call("author", "GET", base+"/seats", nil, 200, &used)
	if used.Used != 2 || used.Capacity != 2 || len(used.Grants) != 1 {
		t.Fatalf("seat delivery: %+v", used)
	}
	call("author", "POST", base+"/invitations", gin.H{"inviteeUserId": "community-admin"}, 200, &inv)
	call("admin", "POST", "/team-invitations/"+inv.ID+"/accept", nil, 409, nil)
	var wallet model.CreditAccount
	if err := f.db.First(&wallet, "id = ?", model.TeamPoolCreditAccountID(team.ID)).Error; err != nil || wallet.AvailableMicrocredits != 40442*model.MicrocreditsPerCNYFen {
		t.Fatalf("team credits %d %v", wallet.AvailableMicrocredits, err)
	}
}

func configureFixtureEpay(t *testing.T, f *communityHTTPFixture) {
	t.Helper()
	const plugin = "official-payment-epay"
	cfg := model.PaymentProviderConfig{ID: "creator-fixture", ProviderID: "epay", PluginID: plugin, PluginVersion: "1.1.0", Version: 1, Enabled: true, CloseAfterMinutes: 30, ConfigCipher: `{"pid":"1001","key":"isolated-fixture","publicBaseUrl":"https://canvas.example.test","gateway":"https://merchant.example.test","version":"0","payTypes":"alipay,wxpay","submitMode":"submit","cashierMode":"redirect"}`}
	if err := f.db.Create(&cfg).Error; err != nil {
		t.Fatal(err)
	}
	if err := f.db.Save(&model.PluginPlatformState{PluginID: plugin, Available: true}).Error; err != nil {
		t.Fatal(err)
	}
}

func settleFixtureEpayTwice(t *testing.T, f *communityHTTPFixture, merchantOrder, money string) {
	t.Helper()
	values := url.Values{"pid": {"1001"}, "type": {"alipay"}, "out_trade_no": {merchantOrder}, "trade_no": {"fixture-settlement"}, "trade_status": {"TRADE_SUCCESS"}, "money": {money}}
	signature := fmt.Sprintf("%x", md5.Sum([]byte(values.Encode()+"isolated-fixture")))
	values.Set("sign_type", "MD5")
	values.Set("sign", signature)
	callback := "/api/payments/notify/epay/creator-fixture?" + values.Encode()
	for i := 0; i < 2; i++ {
		response := f.request(t, "GET", callback, nil, "", nil)
		if response.Code != 200 || strings.TrimSpace(response.Body.String()) != "success" {
			t.Fatalf("gateway callback %d %s", response.Code, response.Body.String())
		}
	}
}

func TestCustomCreditPackCheckout(t *testing.T) {
	f := newCommunityHTTPFixture(t, "")
	call := func(who, method, path string, body any, status int, out any) {
		t.Helper()
		communityHTTPData(t, f.request(t, method, "/api"+path, body, who, nil), status, out)
	}
	call("admin", "PATCH", "/admin/settings/features", gin.H{"creditsEnabled": true}, 200, nil)
	configureFixtureEpay(t, f)
	var catalog struct {
		Custom struct {
			ProductID                                               string
			MinCredits, MaxCredits, StepCredits, AmountFenPerCredit int64
		}
	}
	call("", "GET", "/public/credit-packs", nil, 200, &catalog)
	if catalog.Custom.ProductID == "" || catalog.Custom.MinCredits != model.MinCustomCredits || catalog.Custom.MaxCredits != model.MaxCustomCredits || catalog.Custom.StepCredits != 1 || catalog.Custom.AmountFenPerCredit != 1 {
		t.Fatalf("incorrect public offer: %+v", catalog)
	}
	const quotePath = "/public/credit-packs/quote?credits="
	for _, invalid := range []string{"", "1.5", "-1", "99", "100000001"} {
		call("", "GET", quotePath+invalid, nil, 400, nil)
	}
	var quote struct {
		ProductID, Currency                     string
		Credits, AmountFen, CreditsMicrocredits int64
	}
	call("", "GET", quotePath+"1234", nil, 200, &quote)
	if quote.ProductID != catalog.Custom.ProductID || quote.Currency != "CNY" || quote.Credits != 1234 || quote.AmountFen != 1234 || quote.CreditsMicrocredits != 1234*model.MicrocreditsPerCNYFen {
		t.Fatalf("wrong quote: %+v", quote)
	}
	const orders = "/payments/topup-orders"
	input := gin.H{"productId": quote.ProductID, "providerId": "epay", "method": "alipay", "idempotencyKey": "custom-1234", "customCredits": quote.Credits, "expectedAmountFen": 1}
	call("", "POST", orders, input, 401, nil)
	call("author", "POST", orders, input, 409, nil)
	input["expectedAmountFen"] = quote.AmountFen
	input["seatCount"] = 2
	call("author", "POST", orders, input, 400, nil)
	delete(input, "seatCount")
	var receipt struct{ Order service.PaymentOrderView }
	call("author", "POST", orders, input, 200, &receipt)
	paid := receipt.Order
	if paid.AmountFen != quote.AmountFen || paid.CreditsMicrocredits != quote.CreditsMicrocredits || paid.Status != model.PaymentOrderPending {
		t.Fatalf("checkout differs from quote: %+v", paid)
	}
	call("author", "POST", orders, input, 200, &receipt)
	if receipt.Order.ID != paid.ID {
		t.Fatal("retry created another order")
	}
	input["expectedAmountFen"], input["customCredits"] = 1235, 1235
	call("author", "POST", orders, input, 409, nil)
	settleFixtureEpayTwice(t, f, paid.MerchantOrderNo, "12.34")
	call("author", "GET", orders+"/"+paid.ID, nil, 200, &receipt)
	var entries []model.CreditLedgerEntry
	if err := f.db.Find(&entries, "payment_order_id = ?", paid.ID).Error; err != nil {
		t.Fatal(err)
	}
	if receipt.Order.Status != model.PaymentOrderCredited || len(entries) != 1 || entries[0].AvailableDeltaMicrocredits != quote.CreditsMicrocredits || entries[0].AccountID != model.PersonalCreditAccountID("community-author") {
		t.Fatalf("unexpected settlement: %s, %+v", receipt.Order.Status, entries)
	}
	call("admin", "PATCH", "/admin/settings/features", gin.H{"creditsEnabled": false}, 200, nil)
	call("", "GET", quotePath+"1234", nil, 403, nil)
	input["idempotencyKey"] = "disabled-1235"
	call("author", "POST", orders, input, 403, nil)
}
