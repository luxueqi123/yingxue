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
	"time"

	"golang.org/x/sync/singleflight"
	"infinite-canvas/backend/internal/outbound"
)

const rankingSource = "https://dramacanva.com/api/ai-video-templates"
const rankingLimit = 12

var rankingSlug = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

type TemplateRankings struct {
	Hot       []string  `json:"hot"`
	New       []string  `json:"new"`
	HotPeriod string    `json:"hotPeriod"`
	CheckedAt time.Time `json:"checkedAt"`
}
type rankingCache struct {
	data    TemplateRankings
	err     error
	retryAt time.Time
	fetch   singleflight.Group
}

var publicVideoRanks rankingCache

// Older catalog workers store the selected clips without their individual chart positions.
func CurrentTemplateRankings(ctx context.Context) (TemplateRankings, error) {
	ch := publicVideoRanks.fetch.DoChan("rankings", func() (any, error) {
		cache := &publicVideoRanks
		if time.Now().Before(cache.retryAt) {
			return cache.data, cache.err
		}
		requestCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		client := outbound.OutboundHTTPClient(6 * time.Second)
		snapshot, err := loadRankings(requestCtx, client)
		if err != nil {
			cache.retryAt = time.Now().Add(time.Minute)
			if cache.data.CheckedAt.IsZero() {
				cache.err = err
			}
		} else {
			cache.data = snapshot
			cache.err = nil
			cache.retryAt = time.Now().Add(time.Hour)
		}
		return cache.data, cache.err
	})
	select {
	case <-ctx.Done():
		return TemplateRankings{}, ctx.Err()
	case out := <-ch:
		if out.Err != nil {
			return TemplateRankings{}, out.Err
		}
		return out.Val.(TemplateRankings), nil
	}
}
func loadRankings(ctx context.Context, client *http.Client) (TemplateRankings, error) {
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
	return TemplateRankings{Hot: hot, New: recent, HotPeriod: hotPeriod, CheckedAt: time.Now().UTC()}, nil
}
