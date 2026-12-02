package workbench

import (
	"errors"

	"gorm.io/gorm"
	"infinite-canvas/backend/internal/kernel"
)

type WorkflowToolView struct {
	ID            string            `json:"id"`
	Name          string            `json:"name"`
	Kind          string            `json:"kind"`
	InputContract InputContractView `json:"inputContract"`
	Presets       []PresetView      `json:"presets"`
}

func (s *Service) ToolboxWorkflow(kind, id string) (*WorkflowToolView, error) {
	tool, err := s.repo.WorkbenchTool(id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, kernel.NotFound("工具不存在或已下架")
	}
	if err != nil {
		return nil, err
	}
	if !tool.Enabled || tool.Kind != kind || isLibraryTemplate(*tool) {
		return nil, kernel.NotFound("工具不存在或已下架")
	}
	config, err := parseCatalogConfig(tool.CapabilityJSON, tool.GuideJSON)
	if err != nil {
		return nil, err
	}
	presets, err := s.repo.WorkbenchPresets(id, true)
	if err != nil {
		return nil, err
	}
	view := &WorkflowToolView{ID: tool.ID, Name: tool.Name, Kind: tool.Kind, InputContract: inputContractView(config.InputContract), Presets: make([]PresetView, 0, len(presets))}
	for _, preset := range presets {
		view.Presets = append(view.Presets, presetView(preset))
	}
	return view, nil
}
