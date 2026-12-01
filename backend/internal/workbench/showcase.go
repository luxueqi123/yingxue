package workbench

import "sync"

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
	ID         string           `json:"id"`
	Kind       string           `json:"kind"`
	CategoryID string           `json:"categoryId"`
	Name       string           `json:"name"`
	Subtitle   string           `json:"subtitle,omitempty"`
	CoverURL   string           `json:"coverUrl,omitempty"`
	VideoURL   string           `json:"videoUrl,omitempty"`
	Author     string           `json:"author,omitempty"`
	Presets    []ShowcasePreset `json:"presets"`
}

func (s *Service) Showcase(kind string) ([]ShowcaseTool, error) {
	tools, err := s.repo.WorkbenchTools(kind, true)
	if err != nil {
		return nil, err
	}
	presets, err := s.repo.WorkbenchEnabledPresetsForTools(toolIDs(tools))
	if err != nil {
		return nil, err
	}
	result := make([]ShowcaseTool, 0, len(tools))
	builtins, err := builtinShowcase()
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
		view := toolView(tool, presets[tool.ID])
		card := ShowcaseTool{ID: tool.ID, Kind: tool.Kind, CategoryID: tool.CategoryID, Name: tool.Name, Subtitle: tool.Subtitle, Presets: []ShowcasePreset{}}
		seed, shipped := builtins[tool.ID]
		directions := map[string]string{}
		if shipped {
			for _, v := range builtinPromptVariants(seed) {
				directions[builtinCatalogID("preset/"+seed.Key+"/"+v.key)] = v.key
			}
		}
		for _, p := range view.Presets {
			card.Presets = append(card.Presets, ShowcasePreset{ID: p.ID, Name: p.Name, Direction: directions[p.ID]})
		}
		cover := tool.CoverResourceID
		if cover == "" && len(view.ResultExample.ImageResourceIDs) > 0 {
			cover = view.ResultExample.ImageResourceIDs[0]
		}
		if card.CoverURL, err = publishedURL(cover); err != nil {
			return nil, err
		}
		if card.VideoURL, err = publishedURL(view.ResultExample.VideoResourceID); err != nil {
			return nil, err
		}
		reference, err := PublishedReference(tool)
		if err != nil {
			return nil, err
		}
		if reference != nil && reference.Path != "" {
			card.VideoURL, card.Author = reference.Path, reference.Author
			if card.CoverURL == "" {
				card.CoverURL = reference.Cover
			}
		}
		if card.CoverURL == "" {
			card.CoverURL = seed.Cover
		}
		result = append(result, card)
	}
	return result, nil
}
