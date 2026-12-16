package handler

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/service"
)

func TestSiteIndexPublicMembershipCatalog(t *testing.T) {
	f := newCommunityHTTPFixture(t, "")
	path := filepath.Join(t.TempDir(), "index.html")
	const preload = `<template id="pricing-preloads"><link rel="modulepreload" crossorigin href="/assets/pricing-screen-12345678.js"></template>`
	const index = "<head>" + siteMetadataStart + siteMetadataEnd + "</head><body>" + pricingBootStart + preload + "<script>startPricing()</script>" + pricingBootEnd + "<script>startApp()</script></body>"
	if err := os.WriteFile(path, []byte(index), 0600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("CANVAS_WEB_INDEX_PATH", path)
	RegisterSiteIndexRoutes(f.router, f.svc)
	setCredits := func(enabled bool) {
		t.Helper()
		features := gin.H{"creditsEnabled": enabled, "customChannelsEnabled": false}
		communityHTTPData(t, f.request(t, "PATCH", "/api/admin/settings/features", features, "admin", nil), 200, nil)
	}
	setCredits(true)
	const name = `</script><script>unsafe()</script>&"`
	if err := f.db.Create(&[]model.MembershipPlan{
		{ID: "visible-plan", Name: name, Enabled: true},
		{ID: "hidden-plan", Name: "disabled"},
	}).Error; err != nil {
		t.Fatal(err)
	}
	var want map[string]any
	communityHTTPData(t, f.request(t, "GET", "/api/public/membership-plans", nil, "", nil), 200, &want)
	if len(want) != 2 || want["plans"] == nil || want["usdCnyRate"] == nil {
		t.Fatalf("unexpected public catalog fields: %v", want)
	}
	const tag = `<script type="application/json" id="public-membership-plans">`
	check := func(uri string, injected bool) {
		t.Helper()
		res := f.request(t, "GET", "/index.html", nil, "admin", map[string]string{"X-Canvas-Original-Uri": uri})
		body := res.Body.String()
		pricing := strings.TrimSuffix(strings.SplitN(uri, "?", 2)[0], "/") == "/pricing"
		if strings.Contains(body, preload) != pricing || strings.Contains(body, "startPricing()") != pricing || strings.Count(body, "startApp()") != 1 {
			t.Fatalf("wrong boot resources for %s", uri)
		}
		if res.Code != 200 || res.Header().Get("Cache-Control") != "no-cache, must-revalidate" || !strings.Contains(body, "<title>") {
			t.Fatalf("%s: unexpected index response %d %s", uri, res.Code, body)
		}
		_, after, found := strings.Cut(body, tag)
		if found != injected || strings.Contains(body, "hidden-plan") || strings.Contains(body, "<script>unsafe()") {
			t.Fatalf("%s: unexpected catalog markup %s", uri, body)
		}
		if !injected {
			return
		}
		raw, _, closed := strings.Cut(after, "</script>")
		var got map[string]any
		if !closed || !strings.Contains(raw, "visible-plan") || json.Unmarshal([]byte(raw), &got) != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("%s: catalog differs from public API: %s", uri, raw)
		}
	}
	for _, uri := range []string{"/pricing", "/membership", "/pricing/?ref=a", "/membership/?ref=b", "/pricing?audience=team&months=3"} {
		check(uri, true)
	}
	for _, uri := range []string{"/", "/pricing/detail", "/login?next=/membership"} {
		check(uri, false)
	}
	setCredits(false)
	check("/pricing", false)
	setCredits(true)
	if err := f.db.Migrator().DropTable(&model.MembershipPlan{}); err != nil {
		t.Fatal(err)
	}
	check("/membership", false)
}

func TestSiteIndexHeadUsesGetFallback(t *testing.T) {
	t.Setenv("CANVAS_WEB_INDEX_PATH", filepath.Join(t.TempDir(), "missing.html"))
	router := gin.New()
	RegisterSiteIndexRoutes(router, nil)
	for _, path := range []string{"/", "/index.html"} {
		for _, method := range []string{http.MethodHead, http.MethodGet} {
			response := httptest.NewRecorder()
			router.ServeHTTP(response, httptest.NewRequest(method, path, nil))
			if response.Code != http.StatusServiceUnavailable {
				t.Fatalf("%s %s returned %d instead of the Nginx fallback status", method, path, response.Code)
			}
		}
	}
}

func TestRenderSiteMetadataDefaults(t *testing.T) {
	block := renderSiteMetadata("https://canvas.example", "/", nil)
	for _, want := range []string{
		`<title>映雪TV · AI 影视创作平台</title>`,
		`<meta name="description" content="映雪TV，面向 AI 影视与短剧创作的工作台。" />`,
		`<link rel="canonical" href="https://canvas.example/" />`,
		`<link rel="icon" href="/brand/yingxue-leaf-20261107-icon.png" />`,
		`<link rel="apple-touch-icon" href="/brand/yingxue-leaf-20261107-icon.png" />`,
	} {
		if !strings.Contains(block, want) {
			t.Fatalf("default metadata missing %q in:\n%s", want, block)
		}
	}
	if strings.Contains(block, "og:image") {
		t.Fatalf("default metadata must not advertise an image:\n%s", block)
	}
	if strings.Contains(block, "keywords") {
		t.Fatalf("default metadata must not advertise empty keywords:\n%s", block)
	}
}

func TestRenderSiteMetadataUsesConfiguredAppearance(t *testing.T) {
	appearance := &service.PublicAppearanceSetting{
		BrandName:      "蚁流",
		SEOTitle:       "蚁流工作台",
		SEODescription: "蚁流，面向短剧创作的工作台。",
		SEOKeywords:    "短剧, 影视",
		LogoConfigured: true,
		Revision:       "rev1",
	}
	appearance.ActiveSkin.Tokens.Light.Canvas = "#0f0f11"

	block := renderSiteMetadata("https://antflows.com", "/login", appearance)
	for _, want := range []string{
		`<title>蚁流工作台</title>`,
		`<meta property="og:site_name" content="蚁流" />`,
		`<meta name="keywords" content="短剧, 影视" />`,
		`<meta name="theme-color" content="#0f0f11" />`,
		`<link rel="canonical" href="https://antflows.com/login" />`,
		`<link rel="icon" href="/brand-icon?v=rev1" />`,
		`<meta property="og:image" content="https://antflows.com/brand-icon?v=rev1" />`,
	} {
		if !strings.Contains(block, want) {
			t.Fatalf("configured metadata missing %q in:\n%s", want, block)
		}
	}
	if strings.Contains(block, defaultSiteBrandName) {
		t.Fatalf("configured metadata leaked the built-in brand:\n%s", block)
	}
}

func TestRenderSiteMetadataEscapesAppearanceCopy(t *testing.T) {
	appearance := &service.PublicAppearanceSetting{
		BrandName:      `"><script>alert(1)</script>`,
		SEOTitle:       `</title><script>alert(2)</script>`,
		SEODescription: `" onload="alert(3)`,
	}
	block := renderSiteMetadata("https://canvas.example", "/", appearance)
	for _, forbidden := range []string{"<script>", `onload="alert(3)`} {
		if strings.Contains(block, forbidden) {
			t.Fatalf("metadata did not escape %q:\n%s", forbidden, block)
		}
	}
	if !strings.Contains(block, "&lt;script&gt;") {
		t.Fatalf("expected escaped markup in:\n%s", block)
	}
}

func TestReplaceSiteMetadata(t *testing.T) {
	body := []byte("<head>\n" + siteMetadataStart + "\n<title>影策</title>\n" + siteMetadataEnd + "\n</head>")
	out := string(replaceSiteMetadata(body, "<title>蚁流</title>"))
	if !strings.Contains(out, "<title>蚁流</title>") {
		t.Fatalf("metadata block was not injected:\n%s", out)
	}
	if strings.Contains(out, "<title>影策</title>") {
		t.Fatalf("static default survived injection:\n%s", out)
	}
	if !strings.HasPrefix(out, "<head>") || !strings.HasSuffix(out, "</head>") {
		t.Fatalf("surrounding markup changed:\n%s", out)
	}
}

func TestReplaceSiteMetadataWithoutMarkersKeepsTemplate(t *testing.T) {
	body := []byte("<head><title>影策</title></head>")
	if out := replaceSiteMetadata(body, "<title>蚁流</title>"); string(out) != string(body) {
		t.Fatalf("template without markers must be served unchanged, got:\n%s", out)
	}
}

func TestJoinSiteOriginAndColorGuard(t *testing.T) {
	if got := joinSiteOrigin("", "/login"); got != "/login" {
		t.Fatalf("empty origin should keep relative path, got %q", got)
	}
	if got := joinSiteOrigin("https://canvas.example", "/"); got != "https://canvas.example/" {
		t.Fatalf("unexpected canonical %q", got)
	}
	for _, valid := range []string{"#fff", "#0f0f11", "#0f0f11ff"} {
		if !isSiteColor(valid) {
			t.Fatalf("expected %q to be a valid color", valid)
		}
	}
	for _, invalid := range []string{"", "red", "#12", "#gggggg", "rgb(0,0,0)"} {
		if isSiteColor(invalid) {
			t.Fatalf("expected %q to be rejected", invalid)
		}
	}
}
