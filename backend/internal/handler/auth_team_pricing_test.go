package handler

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/service"
)

func TestSessionTeamPricing(t *testing.T) {
	router, db, cookie := profileHandlerFixture(t)
	const include = "?include=team-pricing"
	read := func(query, token, expected string, authenticated bool) map[string]json.RawMessage {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/api/auth/session"+query, nil)
		if token != "" {
			req.AddCookie(&http.Cookie{Name: service.SessionCookieName, Value: token})
		}
		req.Header.Set("X-Canvas-Expected-User", expected)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		var response struct {
			Code int
			Data struct {
				User        json.RawMessage
				TeamPricing map[string]json.RawMessage
			}
		}
		if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &response) != nil || response.Code != 0 ||
			response.Data.User == nil || (string(response.Data.User) != "null") != authenticated ||
			rec.Header().Get("Cache-Control") != "private, no-store" {
			t.Fatalf("unexpected session: %d %s", rec.Code, rec.Body)
		}
		return response.Data.TeamPricing
	}
	if read("", cookie, "", true) != nil || read("?include=other", "", "", false) != nil {
		t.Fatal("pricing must be opt-in")
	}
	for _, expected := range []string{"", "guest"} {
		guest := read(include, "", expected, false)
		if len(guest) != 1 || guest["modelCatalog"] == nil {
			t.Fatalf("unexpected guest pricing: %s", guest)
		}
		if read(include, "invalid.token", expected, false) != nil {
			t.Fatal("invalid session received guest pricing")
		}
	}
	if read(include, "", "profile-user", false) != nil {
		t.Fatal("unexpected identity received pricing")
	}
	for _, expected := range []string{"other", "guest"} {
		req := httptest.NewRequest(http.MethodGet, "/api/auth/session"+include, nil)
		req.AddCookie(&http.Cookie{Name: service.SessionCookieName, Value: cookie})
		req.Header.Set("X-Canvas-Expected-User", expected)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		var response struct {
			Code int
			Data json.RawMessage
		}
		if rec.Code != http.StatusForbidden || json.Unmarshal(rec.Body.Bytes(), &response) != nil ||
			response.Code != http.StatusForbidden || string(response.Data) != "null" ||
			rec.Header().Get("Cache-Control") != "private, no-store" {
			t.Fatalf("identity mismatch %q must reject without user or pricing: %d %s", expected, rec.Code, rec.Body)
		}
	}
	checkAccount := func() map[string]json.RawMessage {
		t.Helper()
		pricing := read(include, cookie, "profile-user", true)
		if pricing["modelCatalog"] == nil || string(pricing["paymentProviders"]) != `{"providers":[]}` {
			t.Fatalf("missing account pricing: %s", pricing)
		}
		return pricing
	}
	if checkAccount()["teams"] != nil {
		t.Fatal("teams feature disabled")
	}
	if err := db.Create(&model.SystemSetting{Key: "feature_availability", ValueJSON: `{"teamsEnabled":true}`}).Error; err != nil {
		t.Fatal(err)
	}
	if string(checkAccount()["teams"]) != "[]" {
		t.Fatal("empty team list must be preserved")
	}
	if err := db.Migrator().DropTable(&model.TeamMembership{}); err != nil {
		t.Fatal(err)
	}
	if checkAccount()["teams"] != nil {
		t.Fatal("failed team read must be omitted")
	}
}
