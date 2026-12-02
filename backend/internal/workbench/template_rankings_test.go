package workbench

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
)

type chartTestTransport func(*http.Request) (*http.Response, error)

func (t chartTestTransport) RoundTrip(r *http.Request) (*http.Response, error) { return t(r) }
func TestVideoTemplateChartOrderAndFallback(t *testing.T) {
	var calls []string
	client := http.Client{Transport: chartTestTransport(func(r *http.Request) (*http.Response, error) {
		q := r.URL.Query()
		key := q.Get("sort") + "/" + q.Get("period")
		calls = append(calls, key)
		if r.URL.Host != "dramacanva.com" || q.Get("limit") != "12" {
			t.Fatal(r.URL)
		}
		groups := map[string][]string{"hot/week": {}, "hot/all": {"b", "a"}, "new/all": {"a", "b"}}[key]
		items := []map[string]any{}
		for _, s := range groups {
			items = append(items, map[string]any{"slug": s, "title": s + " title", "plays": 0,
				"coverUrl":   "https://cdn.dramacanva.com/templates/" + s + "/v2/" + strings.Repeat("a", 64) + "-cover.webp",
				"previewUrl": "https://other.test/foreign.mp4"})
		}
		b, _ := json.Marshal(map[string]any{"code": 0, "data": map[string]any{"total": len(items), "items": items}})
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(string(b)))}, nil
	})}
	rows, err := loadRankings(context.Background(), &client)
	if err != nil || rows.HotPeriod != "all" || strings.Join(rows.Hot, ",") != "b,a" || strings.Join(rows.New, ",") != "a,b" || rows.CheckedAt.IsZero() {
		t.Fatal(rows, err)
	}
	if strings.Join(calls, ",") != "hot/week,hot/all,new/all" {
		t.Fatal(calls)
	}
	meta := rows.Templates["b"]
	if meta.Title != "b title" || meta.Plays == nil || *meta.Plays != 0 || meta.PreviewURL != "" || meta.CoverURL != "https://img.tianyayingxue.cn/creator-materials/v1/aa/"+strings.Repeat("a", 64)+".webp" {
		t.Fatal(meta)
	}
}
func TestVideoTemplateRankingRejectsPartialSource(t *testing.T) {
	for _, payload := range []string{`{"code":0,"data":{"total":4,"items":[]}}`, `{"code":1,"data":{"total":0,"items":[]}}`, `{"code":0,"data":{"total":2,"items":[{"slug":"a"},{"slug":"a"}]}}`} {
		calls := 0
		client := http.Client{Transport: chartTestTransport(func(r *http.Request) (*http.Response, error) {
			calls++
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(payload))}, nil
		})}
		if _, err := loadRankings(context.Background(), &client); err == nil || calls != 1 {
			t.Fatal("invalid ranking accepted or used as an empty weekly chart", err, calls)
		}
	}
}
