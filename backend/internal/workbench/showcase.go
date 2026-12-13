package workbench

import (
	"sort"
	"sync"

	"infinite-canvas/backend/internal/model"
)

var builtinShowcase = sync.OnceValues(func() (map[string]builtinToolSeed, error) {
	entries, err := builtinEntries()
	result := make(map[string]builtinToolSeed, len(entries))
	for _, entry := range entries {
		result[builtinCatalogID("tool/"+entry.Key)] = entry
	}
	return result, err
})

// Showcase rows contain only the fields published in the visitor catalog.
type ShowcasePreset struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Direction string `json:"direction,omitempty"`
}

type ShowcaseTool struct {
	Likes             *int64           `json:"likes,omitempty"`
	HeatStage         string           `json:"heatStage,omitempty"`
	PublishedAt       string           `json:"publishedAt,omitempty"`
	RequiresReference bool             `json:"requiresReference,omitempty"`
	TemplateTitle     string           `json:"templateTitle,omitempty"`
	Plays             *int64           `json:"plays,omitempty"`
	HotPeriod         string           `json:"hotPeriod,omitempty"`
	SourceSlug        string           `json:"sourceSlug,omitempty"`
	Ranks             map[string]int   `json:"ranks,omitempty"`
	ID                string           `json:"id"`
	Kind              string           `json:"kind"`
	CategoryID        string           `json:"categoryId"`
	Name              string           `json:"name"`
	Subtitle          string           `json:"subtitle,omitempty"`
	CoverURL          string           `json:"coverUrl,omitempty"`
	VideoURL          string           `json:"videoUrl,omitempty"`
	PreviewURL        string           `json:"previewUrl,omitempty"`
	Author            string           `json:"author,omitempty"`
	ClipCount         int              `json:"clipCount,omitempty"`
	Width             int              `json:"width,omitempty"`
	Height            int              `json:"height,omitempty"`
	Categories        []string         `json:"categories,omitempty"`
	Presets           []ShowcasePreset `json:"presets"`
}

func (s *Service) Showcase(kind string, templatesOnly bool) ([]ShowcaseTool, error) {
	var tools []model.WorkbenchTool
	var err error
	if templatesOnly {
		tools, err = s.repo.WorkbenchTools(kind, true)
	} else {
		tools, err = s.repo.WorkbenchToolDirectory(kind, CatalogOwner, "")
	}
	if err != nil {
		return nil, err
	}
	// A tool without a published video must not issue a cover URL just to be
	// discarded. Library templates use their own clip metadata below.
	references := make(map[string]*TemplateReference)
	visible := tools[:0]
	for _, tool := range tools {
		if !isLibraryTemplate(tool) {
			ref, err := PublishedReference(tool)
			if err != nil {
				return nil, err
			}
			if templatesOnly && (ref == nil || (ref.Path == "" && ref.ResourceID == "")) {
				continue
			}
			references[tool.ID] = ref
		}
		visible = append(visible, tool)
	}
	tools = visible
	presets, err := s.repo.WorkbenchEnabledPresetsForTools(toolIDs(tools))
	if err != nil {
		return nil, err
	}
	result := make([]ShowcaseTool, 0, len(tools))
	builtins, err := builtinShowcase()
	if err != nil {
		return nil, err
	}
	covers, err := s.catalogCovers(tools)
	if err != nil {
		return nil, err
	}
	media := map[string]string{}
	publishedURL := func(id string) (string, error) {
		if id == "" || s.access == nil {
			return "", nil
		}
		if url, ok := media[id]; ok {
			return url, nil
		}
		url, err := s.access.WorkbenchResourceAccess(id)
		if err == nil {
			media[id] = url
		}
		return url, err
	}
	for _, tool := range tools {
		card := ShowcaseTool{ID: tool.ID, Kind: tool.Kind, CategoryID: tool.CategoryID, Name: tool.Name, Subtitle: tool.Subtitle, Presets: []ShowcasePreset{}}
		seed, shipped := builtins[tool.ID]
		directions := map[string]string{}
		if shipped {
			for _, v := range builtinPromptVariants(seed) {
				directions[builtinCatalogID("preset/"+seed.Key+"/"+v.key)] = v.key
			}
		}
		for _, p := range presets[tool.ID] {
			card.Presets = append(card.Presets, ShowcasePreset{ID: p.ID, Name: p.Name, Direction: directions[p.ID]})
		}
		if isLibraryTemplate(tool) {
			lib, err := templateLibrary(tool)
			if err != nil {
				return nil, err
			}
			card.VideoURL, card.CoverURL = lib.Clips[0].VideoURL, lib.Clips[0].CoverURL
			card.PreviewURL = lib.Clips[0].PreviewURL
			if lib.CoverURL != "" && lib.PreviewURL != "" {
				card.CoverURL, card.PreviewURL = lib.CoverURL, lib.PreviewURL
			}
			card.TemplateTitle, card.Plays, card.HotPeriod = lib.Title, lib.Plays, lib.HotPeriod
			card.Likes, card.HeatStage, card.PublishedAt = lib.Likes, lib.HeatStage, lib.PublishedAt
			card.SourceSlug = lib.Slug
			card.Ranks = lib.Ranks
			card.Width, card.Height = lib.Clips[0].Width, lib.Clips[0].Height
			card.Author, card.ClipCount, card.Categories = lib.Creator, len(lib.Clips), lib.Categories
			result = append(result, card)
			continue
		}
		view := toolView(tool, nil)
		for _, slot := range view.InputContract.Slots {
			if slot.Required || slot.MinCount > 0 {
				card.RequiresReference = true
				break
			}
		}
		cover := tool.CoverResourceID
		if cover == "" && len(view.ResultExample.ImageResourceIDs) > 0 {
			cover = view.ResultExample.ImageResourceIDs[0]
		}
		card.CoverURL = covers[cover]
		if card.CoverURL == "" {
			if card.CoverURL, err = publishedURL(cover); err != nil {
				return nil, err
			}
		}
		if card.VideoURL, err = publishedURL(view.ResultExample.VideoResourceID); err != nil {
			return nil, err
		}
		reference := references[tool.ID]
		if reference != nil && reference.Path != "" {
			card.VideoURL, card.Author = reference.Path, reference.Author
			card.Width, card.Height = reference.Width, reference.Height
			if card.CoverURL == "" {
				card.CoverURL = reference.Cover
			}
		}
		if card.CoverURL == "" {
			card.CoverURL = seed.Cover
		}
		if templatesOnly && card.VideoURL == "" {
			continue
		}
		result = append(result, card)
	}
	if templatesOnly {
		sort.SliceStable(result, func(i, j int) bool { return result[i].ClipCount > 0 && result[j].ClipCount == 0 })
	}
	return result, nil
}
