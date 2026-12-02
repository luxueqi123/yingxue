package handler

import (
	"net/http"
	"testing"
	"time"

	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/service"
)

func TestReferralCampaignHTTPVisibilityTermsAndRevocation(t *testing.T) {
	f := newCommunityHTTPFixture(t, "")
	terms := map[string]any{"enabled": true, "mode": "all", "commissionRateBasisPoints": 1000}
	terms["rewards"] = map[string]any{"welcomeCredits": 3, "holdDays": 2}
	var result struct{ Setting service.ReferralSetting }
	settings := "/api/admin/settings/referral"
	communityHTTPData(t, f.request(t, http.MethodPatch, settings, terms, "admin", nil), 200, &result)
	if result.Setting.Rewards == nil || result.Setting.Rewards.WelcomeCredits != 3 || result.Setting.Rewards.EffectiveAt.IsZero() {
		t.Fatalf("missing saved incentive %#v", result.Setting)
	}
	start := result.Setting.Rewards.EffectiveAt
	delete(terms, "rewards")
	result.Setting.Rewards = nil
	communityHTTPData(t, f.request(t, http.MethodPatch, settings, terms, "admin", nil), 200, &result)
	if result.Setting.Rewards == nil || !result.Setting.Rewards.EffectiveAt.Equal(start) {
		t.Fatalf("older settings client moved or lost active terms: %#v", result.Setting)
	}
	terms["rewards"] = nil
	result.Setting.Rewards = nil
	communityHTTPData(t, f.request(t, http.MethodPatch, settings, terms, "admin", nil), 200, &result)
	if result.Setting.Rewards != nil {
		t.Fatalf("explicit null did not disable terms: %#v", result.Setting)
	}

	r := model.ReferralReward{ID: "test-reward", EventKey: "welcome:test", Kind: "welcome", UserID: "community-author", AmountMicrocredits: 3 * service.CreditScale, Status: "locked", AvailableAt: time.Now().Add(24 * time.Hour)}
	if err := f.db.Create(&r).Error; err != nil {
		t.Fatal(err)
	}
	list := "/api/referral/rewards"
	adminList := "/api/admin/referral/rewards"
	revoke := adminList + "/" + r.ID + "/revoke"
	for _, item := range []struct{ role, path string }{{"author", list + "?page=0"}, {"admin", adminList + "?pageSize=bad"}} {
		communityHTTPData(t, f.request(t, http.MethodGet, item.path, nil, item.role, nil), http.StatusBadRequest, nil)
	}
	type page struct {
		Rewards []model.ReferralReward
		Total   int
	}
	for _, tc := range []struct {
		role, path    string
		status, count int
	}{{"", list, 401, 0}, {"author", list, 200, 1}, {"viewer", list, 200, 0}, {"viewer", adminList, 403, 0}, {"admin", adminList, 200, 1}} {
		var rows page
		communityHTTPData(t, f.request(t, http.MethodGet, tc.path, nil, tc.role, nil), tc.status, &rows)
		if rows.Total != tc.count || len(rows.Rewards) != tc.count {
			t.Fatalf("role %s %s: %#v", tc.role, tc.path, rows)
		}
	}
	for _, tc := range []struct {
		role, reason string
		status       int
	}{{"author", "test", 403}, {"admin", " ", 400}, {"admin", "duplicate activity", 200}, {"admin", "second submission", 200}} {
		communityHTTPData(t, f.request(t, http.MethodPost, revoke, map[string]string{"reason": tc.reason}, tc.role, nil), tc.status, nil)
	}
	var rows page
	communityHTTPData(t, f.request(t, http.MethodGet, list, nil, "author", nil), 200, &rows)
	if rows.Total != 1 || rows.Rewards[0].Status != "revoked" || rows.Rewards[0].RevokeReason != "duplicate activity" || rows.Rewards[0].RecoveredMicrocredits != 0 {
		t.Fatalf("owner did not receive original frozen revocation %#v", rows)
	}
}
