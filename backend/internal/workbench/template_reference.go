package workbench

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"sync"

	"infinite-canvas/backend/internal/kernel"
	"infinite-canvas/backend/internal/model"
)

//go:embed seed/video-template-references.json
var templateReferenceJSON []byte

const TemplateVideoSlot = "template-reference-video"

type TemplateReference struct {
	Key        string `json:"key"`
	Path       string `json:"path"`
	Author     string `json:"author"`
	SHA256     string `json:"sha256"`
	Bytes      int64  `json:"bytes"`
	DurationMs int64  `json:"durationMs"`
	Width      int    `json:"width,omitempty"`
	Height     int    `json:"height,omitempty"`
	Cover      string `json:"cover"`
	ResourceID string `json:"-"`
}

var referenceCatalog = sync.OnceValues(func() (map[string]TemplateReference, error) {
	var refs []TemplateReference
	if err := json.Unmarshal(templateReferenceJSON, &refs); err != nil {
		return nil, err
	}
	items := make(map[string]TemplateReference, len(refs))
	for _, ref := range refs {
		items[builtinCatalogID("tool/"+ref.Key)] = ref
	}
	return items, nil
})

func PublishedReference(tool model.WorkbenchTool) (*TemplateReference, error) {
	return PublishedReferenceClip(tool, "")
}

func PublishedReferenceClip(tool model.WorkbenchTool, clipID string) (*TemplateReference, error) {
	if !tool.Enabled || tool.Kind != KindVideo {
		return nil, nil
	}
	if isLibraryTemplate(tool) {
		lib, err := templateLibrary(tool)
		if err != nil {
			return nil, err
		}
		if clipID == "" {
			clipID = lib.Clips[0].ID
		}
		for _, clip := range lib.Clips {
			if clip.ID == clipID && clip.ResourceID != "" {
				return &TemplateReference{ResourceID: clip.ResourceID, Width: clip.Width, Height: clip.Height, DurationMs: clip.DurationMs}, nil
			}
		}
		return nil, kernel.NotFound("所选参考片段未在这个模板发布")
	}
	if clipID != "" {
		return nil, kernel.NotFound("所选参考片段未在这个模板发布")
	}
	config, err := parseCatalogConfig(tool.CapabilityJSON, tool.GuideJSON)
	if err != nil {
		return nil, err
	}
	if id := config.ResultExample.VideoResourceID; id != "" {
		return &TemplateReference{ResourceID: id}, nil
	}
	items, err := referenceCatalog()
	if err != nil {
		return nil, fmt.Errorf("读取同款视频清单: %w", err)
	}
	if ref, ok := items[tool.ID]; ok {
		return &ref, nil
	}
	return nil, nil
}

func attachTemplateSlot(view *ToolView) {
	view.InputContract.Slots = append(view.InputContract.Slots, ReferenceSlotView{Key: TemplateVideoSlot, Name: "同款参考视频", MediaTypes: []string{KindVideo}, MaxCount: 1})
}
