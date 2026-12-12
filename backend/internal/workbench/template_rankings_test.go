package workbench

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

func BenchmarkVideoTemplateRankingSlowSource(b *testing.B) {
	load := func(ctx context.Context) (TemplateRankings, error) {
		time.Sleep(100 * time.Millisecond)
		return TemplateRankings{CheckedAt: time.Now()}, ctx.Err()
	}
	var cold, expired time.Duration
	for b.Loop() {
		var cache rankingCache
		start := time.Now()
		first, err := cache.current(b.Context(), load)
		cold += time.Since(start)
		if err != nil {
			b.Fatal(err)
		}
		cache.mu.Lock()
		cache.retryAt = time.Now()
		cache.mu.Unlock()
		start = time.Now()
		got, err := cache.current(b.Context(), load)
		expired += time.Since(start)
		if err != nil || got.CheckedAt != first.CheckedAt {
			b.Fatal(got, err)
		}
		cache.mu.Lock()
		pending := cache.pending
		cache.mu.Unlock()
		if pending != nil {
			<-pending
		}
	}
	b.ReportMetric(float64(cold.Microseconds())/float64(b.N), "us/cold")
	b.ReportMetric(float64(expired.Nanoseconds())/1e3/float64(b.N), "us/expired")
}

func TestVideoTemplateRankingBackgroundRefresh(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var cache rankingCache
		var calls atomic.Int32
		load := func(ctx context.Context) (TemplateRankings, error) {
			n := calls.Add(1)
			time.Sleep(2 * time.Second)
			if n == 2 {
				return TemplateRankings{}, errors.New("refresh failed")
			}
			return TemplateRankings{Hot: []string{"a"}, CheckedAt: time.Now()}, ctx.Err()
		}
		start := time.Now()
		first, err := cache.current(t.Context(), load)
		if err != nil || time.Since(start) != 2*time.Second || first.CheckedAt.IsZero() {
			t.Fatal(first, err, time.Since(start))
		}
		time.Sleep(time.Hour)
		start = time.Now()
		var readers sync.WaitGroup
		for range 64 {
			readers.Go(func() {
				got, err := cache.current(t.Context(), load)
				if err != nil || got.CheckedAt != first.CheckedAt || strings.Join(got.Hot, ",") != "a" {
					t.Error(got, err)
				}
			})
		}
		readers.Wait()
		synctest.Wait()
		if time.Since(start) != 0 || calls.Load() != 2 {
			t.Fatal("readers waited for refresh or duplicated requests", time.Since(start), calls.Load())
		}
		time.Sleep(61 * time.Second)
		got, err := cache.current(t.Context(), load)
		synctest.Wait()
		if err != nil || got.CheckedAt != first.CheckedAt || calls.Load() != 2 {
			t.Fatal("failed refresh discarded snapshot or retried early", got, err, calls.Load())
		}
		time.Sleep(time.Second)
		if got, err := cache.current(t.Context(), load); err != nil || got.CheckedAt != first.CheckedAt {
			t.Fatal(got, err)
		}
		time.Sleep(3 * time.Second)
		got, err = cache.current(t.Context(), load)
		if err != nil || !got.CheckedAt.After(first.CheckedAt) || calls.Load() != 3 {
			t.Fatal("retry did not publish new snapshot", got, err, calls.Load())
		}
	})
}

func TestVideoTemplateRankingColdFailureAndCancellation(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var cache rankingCache
		var calls atomic.Int32
		failed := errors.New("unavailable")
		load := func(ctx context.Context) (TemplateRankings, error) {
			n := calls.Add(1)
			time.Sleep(2 * time.Second)
			if ctx.Err() != nil {
				t.Error("caller canceled shared refresh")
			}
			if n == 1 {
				return TemplateRankings{}, failed
			}
			return TemplateRankings{CheckedAt: time.Now()}, nil
		}
		ctx, cancel := context.WithTimeout(t.Context(), time.Second)
		defer cancel()
		if _, err := cache.current(ctx, load); err != context.DeadlineExceeded {
			t.Fatal(err)
		}
		for range 2 {
			if got, err := cache.current(t.Context(), load); err != failed || !got.CheckedAt.IsZero() || calls.Load() != 1 {
				t.Fatal(got, err, calls.Load())
			}
		}
		time.Sleep(time.Minute)
		if got, err := cache.current(t.Context(), load); err != nil || got.CheckedAt.IsZero() || calls.Load() != 2 {
			t.Fatal(got, err, calls.Load())
		}
		if _, err := cache.current(ctx, load); err != context.DeadlineExceeded {
			t.Fatal(err)
		}
	})
}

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
