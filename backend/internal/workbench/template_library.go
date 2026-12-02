package workbench

import (
	"encoding/json"
	"errors"
	"strings"

	"gorm.io/gorm"
	"infinite-canvas/backend/internal/kernel"
	"infinite-canvas/backend/internal/model"
)

// CatalogOwner holds shared originals outside personal and team asset libraries.
const CatalogOwner = "system:creator-catalog"

type TemplateClip struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	ResourceID string `json:"resourceId,omitempty"`
	CoverURL   string `json:"coverUrl"`
	PreviewURL string `json:"previewUrl"`
	VideoURL   string `json:"videoUrl"`
	DurationMs int64  `json:"durationMs"`
	Width      int    `json:"width"`
	Height     int    `json:"height"`
}

type TemplateLibrary struct {
	Likes       *int64                   `json:"likes,omitempty"`
	HeatStage   string                   `json:"heatStage,omitempty"`
	PublishedAt string                   `json:"publishedAt,omitempty"`
	Guides      map[string]TemplateGuide `json:"guides,omitempty"`
	Plays       *int64                   `json:"plays,omitempty"`
	HotPeriod   string                   `json:"hotPeriod,omitempty"`
	CoverURL    string                   `json:"coverUrl,omitempty"`
	PreviewURL  string                   `json:"previewUrl,omitempty"`
	Ranks       map[string]int           `json:"ranks,omitempty"`
	Slug        string                   `json:"slug"`
	Title       string                   `json:"title"`
	Categories  []string                 `json:"categories"`
	Creator     string                   `json:"creator,omitempty"`
	OriginURL   string                   `json:"originUrl,omitempty"`
	SourceURL   string                   `json:"sourceUrl,omitempty"`
	Sound       string                   `json:"sound,omitempty"`
	SoundURL    string                   `json:"soundUrl,omitempty"`
	Clips       []TemplateClip           `json:"clips"`
}

type TemplateGuide struct {
	Title    string                 `json:"title"`
	Summary  string                 `json:"summary,omitempty"`
	Sections []TemplateGuideSection `json:"sections,omitempty"`
}

type TemplateGuideSection struct {
	Question string   `json:"question"`
	Answer   string   `json:"answer"`
	Points   []string `json:"points,omitempty"`
}

type TemplateMode struct {
	ID          string          `json:"id"`
	Slots       []ReferenceSlot `json:"slots"`
	Instruction string          `json:"instruction"`
}

type TemplateOption struct {
	ID          string `json:"id"`
	Group       string `json:"group,omitempty"`
	Instruction string `json:"instruction"`
}

type TemplateControls struct {
	Modes   []TemplateMode   `json:"modes"`
	Options []TemplateOption `json:"options"`
}

type TemplateSelection struct {
	Mode    string   `json:"mode"`
	Options []string `json:"options,omitempty"`
}

func (controls *TemplateControls) resolve(selection TemplateSelection) ([]ReferenceSlot, string, error) {
	var mode *TemplateMode
	if controls != nil {
		for i := range controls.Modes {
			if controls.Modes[i].ID == selection.Mode {
				mode = &controls.Modes[i]
				break
			}
		}
	}
	if mode == nil {
		return nil, "", kernel.BadAuthRequest("所选替换方式不适用于此模板")
	}
	instructions := []string{mode.Instruction}
	seen := map[string]bool{}
	for _, id := range selection.Options {
		var option *TemplateOption
		for i := range controls.Options {
			if controls.Options[i].ID == id {
				option = &controls.Options[i]
				break
			}
		}
		if option == nil || seen[id] || (option.Group != "" && seen["group:"+option.Group]) {
			return nil, "", kernel.BadAuthRequest("模板选项无效或互斥")
		}
		seen[id] = true
		if option.Group != "" {
			seen["group:"+option.Group] = true
		}
		instructions = append(instructions, option.Instruction)
	}
	return mode.Slots, strings.Join(instructions, "\n"), nil
}

func isLibraryTemplate(tool model.WorkbenchTool) bool {
	return tool.CreatedBy == CatalogOwner && tool.Kind == KindVideo
}

// The catalog publishes these fields, while the admin form edits descriptions and examples.
func keepPublishedField(before, after, field string) (string, error) {
	var original, edited map[string]json.RawMessage
	if err := json.Unmarshal([]byte(before), &original); err != nil {
		return "", err
	}
	if err := json.Unmarshal([]byte(after), &edited); err != nil {
		return "", err
	}
	if edited == nil {
		edited = make(map[string]json.RawMessage)
	}
	if value, exists := original[field]; exists {
		edited[field] = value
	} else {
		delete(edited, field)
	}
	data, err := json.Marshal(edited)
	return string(data), err
}

func templateLibrary(tool model.WorkbenchTool) (*TemplateLibrary, error) {
	if !isLibraryTemplate(tool) {
		return nil, nil
	}
	var guide struct {
		Template *TemplateLibrary `json:"videoTemplate"`
	}
	if err := json.Unmarshal([]byte(tool.GuideJSON), &guide); err != nil {
		return nil, err
	}
	if guide.Template == nil || len(guide.Template.Clips) == 0 {
		return nil, errors.New("视频模板缺少已发布片段")
	}
	return guide.Template, nil
}

func (s *Service) PublishedTemplateClips(id string) (*TemplateLibrary, error) {
	tool, err := s.repo.WorkbenchTool(id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, kernel.NotFound("视频模板不存在")
	}
	if err != nil {
		return nil, err
	}
	if !tool.Enabled || !isLibraryTemplate(*tool) {
		return nil, kernel.NotFound("视频模板未发布")
	}
	lib, err := templateLibrary(*tool)
	if err != nil {
		return nil, err
	}
	for i := range lib.Clips {
		lib.Clips[i].ResourceID = ""
	}
	return lib, nil
}
