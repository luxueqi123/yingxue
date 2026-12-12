package workbench

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"sync"
	"time"

	"infinite-canvas/backend/internal/outbound"
)

const rankingSource = "https://dramacanva.com/api/ai-video-templates"
const rankingLimit = 12

var rankingSlug = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)
var rankingMediaPath = regexp.MustCompile(`^/templates/([a-z0-9-]+)/v[1-9][0-9]*/([0-9a-f]{64})-(cover|preview)\.(webp|jpg|png|mp4|webm)$`)

type RankedVideoTemplate struct {
	Likes       *int64 `json:"likes,omitempty"`
	HeatStage   string `json:"heatStage,omitempty"`
	PublishedAt string `json:"publishedAt,omitempty"`
	Title       string `json:"title,omitempty"`
	Plays       *int64 `json:"plays,omitempty"`
	CoverURL    string `json:"coverUrl,omitempty"`
	PreviewURL  string `json:"previewUrl,omitempty"`
}

// The sync worker verifies source hashes before storing the same objects under these R2 keys.
func rankedMediaURL(raw, slug, role string) string {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Host != "cdn.dramacanva.com" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return ""
	}
	m := rankingMediaPath.FindStringSubmatch(u.Path)
	if len(m) == 0 || m[1] != slug || m[3] != role || (role == "preview") != (m[4] == "mp4" || m[4] == "webm") {
		return ""
	}
	return "https://img.tianyayingxue.cn/creator-materials/v1/" + m[2][:2] + "/" + m[2] + "." + m[4]
}

type TemplateRankings struct {
	Templates map[string]RankedVideoTemplate `json:"templates"`
	Hot       []string                       `json:"hot"`
	New       []string                       `json:"new"`
	HotPeriod string                         `json:"hotPeriod"`
	CheckedAt time.Time                      `json:"checkedAt"`
}
type rankingCache struct {
	mu      sync.Mutex
	data    TemplateRankings
	err     error
	retryAt time.Time
	pending chan struct{}
}

var publicVideoRanks rankingCache

// Older catalog workers store the selected clips without their individual chart positions.
func CurrentTemplateRankings(ctx context.Context) (TemplateRankings, error) {
	return publicVideoRanks.current(ctx, func(ctx context.Context) (TemplateRankings, error) {
		return loadRankings(ctx, outbound.OutboundHTTPClient(6*time.Second))
	})
}

func (cache *rankingCache) current(ctx context.Context, load func(context.Context) (TemplateRankings, error)) (TemplateRankings, error) {
	if err := ctx.Err(); err != nil {
		return TemplateRankings{}, err
	}
	cache.mu.Lock()
	if cache.pending == nil && !time.Now().Before(cache.retryAt) {
		cache.pending = make(chan struct{})
		go cache.refresh(load)
	}
	data, err, pending := cache.data, cache.err, cache.pending
	cache.mu.Unlock()

	// Only a cold cache needs to wait. Published snapshots remain immutable during refresh.
	if pending == nil || !data.CheckedAt.IsZero() {
		return data, err
	}
	select {
	case <-ctx.Done():
		return TemplateRankings{}, ctx.Err()
	case <-pending:
		cache.mu.Lock()
		defer cache.mu.Unlock()
		return cache.data, cache.err
	}
}

func (cache *rankingCache) refresh(load func(context.Context) (TemplateRankings, error)) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	snapshot, err := load(ctx)

	cache.mu.Lock()
	defer cache.mu.Unlock()
	if err == nil {
		cache.data = snapshot
		cache.err = nil
		cache.retryAt = time.Now().Add(time.Hour)
	} else {
		cache.retryAt = time.Now().Add(time.Minute)
		if cache.data.CheckedAt.IsZero() {
			cache.err = err
		}
	}
	close(cache.pending)
	cache.pending = nil
}

func loadRankings(ctx context.Context, client *http.Client) (TemplateRankings, error) {
	templates := make(map[string]RankedVideoTemplate)
	read := func(sort, period string) ([]string, error) {
		values := url.Values{"sort": {sort}, "period": {period}, "limit": {"12"}, "locale": {"zh-CN"}}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, rankingSource+"?"+values.Encode(), nil)
		if err != nil {
			return nil, err
		}
		response, err := client.Do(req)
		if err != nil {
			return nil, err
		}
		defer response.Body.Close()
		if response.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("template ranking returned HTTP %d", response.StatusCode)
		}
		var list struct {
			Code *int `json:"code"`
			Data *struct {
				Total *int `json:"total"`
				Items []struct {
					Slug string `json:"slug"`
					RankedVideoTemplate
				} `json:"items"`
			} `json:"data"`
		}
		err = json.NewDecoder(io.LimitReader(response.Body, 2<<20)).Decode(&list)
		if err != nil || list.Code == nil || *list.Code != 0 || list.Data == nil || list.Data.Total == nil || *list.Data.Total < 0 || list.Data.Items == nil || len(list.Data.Items) != min(*list.Data.Total, rankingLimit) {
			return nil, errors.New("incomplete video template ranking")
		}
		var slugs []string
		seen := map[string]bool{}
		for _, row := range list.Data.Items {
			if !rankingSlug.MatchString(row.Slug) || seen[row.Slug] {
				return nil, errors.New("invalid video template ranking slug")
			}
			seen[row.Slug] = true
			if row.Plays != nil && *row.Plays < 0 {
				return nil, errors.New("invalid template plays")
			}
			if _, exists := templates[row.Slug]; !exists {
				info := row.RankedVideoTemplate
				info.CoverURL = rankedMediaURL(info.CoverURL, row.Slug, "cover")
				info.PreviewURL = rankedMediaURL(info.PreviewURL, row.Slug, "preview")
				templates[row.Slug] = info
			}
			slugs = append(slugs, row.Slug)
		}
		return slugs, nil
	}
	hotPeriod := "week"
	hot, err := read("hot", hotPeriod)
	if err == nil && len(hot) == 0 {
		hotPeriod = "all"
		hot, err = read("hot", hotPeriod)
	}
	if err != nil {
		return TemplateRankings{}, err
	}
	recent, err := read("new", "all")
	if err != nil {
		return TemplateRankings{}, err
	}
	if len(hot) == 0 || len(recent) == 0 {
		return TemplateRankings{}, errors.New("empty template ranking")
	}
	return TemplateRankings{Hot: hot, New: recent, HotPeriod: hotPeriod, Templates: templates, CheckedAt: time.Now().UTC()}, nil
}
