package model

import "time"

const StudioPassProductID = "yingxue-studio-quarterly"
const TopupProductKindStudioPass TopupProductKind = "studio_pass"

type StudioPassTerm struct {
	ID        string    `json:"id" gorm:"primaryKey;size:36"`
	UserID    string    `json:"-" gorm:"size:36;index:idx_studio_terms,priority:1"`
	Reference string    `json:"-" gorm:"size:100;uniqueIndex"`
	Source    string    `json:"source" gorm:"size:20"`
	StartsAt  time.Time `json:"startsAt"`
	EndsAt    time.Time `json:"endsAt" gorm:"index:idx_studio_terms,priority:2"`
}

type StudioProjectBinding struct {
	ProjectID string    `json:"projectId" gorm:"primaryKey;size:100"`
	UserID    string    `json:"-" gorm:"primaryKey;size:36"`
	ChannelID string    `json:"channelId" gorm:"size:128"`
	ModelID   string    `json:"modelId" gorm:"size:255"`
	UpdatedAt time.Time `json:"updatedAt"`
}
