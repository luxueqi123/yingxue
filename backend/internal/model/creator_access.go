package model

import "time"

type CreatorAccessKey struct {
	ID                string     `json:"id" gorm:"primaryKey;size:32"`
	UserID            string     `json:"-" gorm:"not null;size:36;index"`
	Name              string     `json:"name" gorm:"not null;size:80"`
	TokenHash         string     `json:"-" gorm:"not null;uniqueIndex;size:64"`
	EditCanvas        bool       `json:"editCanvas" gorm:"not null"`
	Generate          bool       `json:"generate" gorm:"not null"`
	Produce           bool       `json:"produce" gorm:"not null;default:false"`
	LimitMicrocredits *int64     `json:"limitMicrocredits"`
	CreatedAt         time.Time  `json:"createdAt"`
	RevokedAt         *time.Time `json:"revokedAt,omitempty"`
}

type CreatorAccessJob struct {
	KeyID              string `gorm:"primaryKey;size:32"`
	RequestID          string `gorm:"primaryKey;size:128"`
	Fingerprint        string `gorm:"size:64;not null"`
	TaskID             string `gorm:"size:36;uniqueIndex;not null"`
	BillingOrderID     string `gorm:"size:36;uniqueIndex;not null"`
	QuotedMicrocredits int64  `gorm:"not null"`
	CreatedAt          time.Time
}

type CreatorProductionOperation struct {
	KeyID       string `gorm:"primaryKey;size:32"`
	RequestID   string `gorm:"primaryKey;size:128"`
	Kind        string `gorm:"size:16;not null"`
	Fingerprint string `gorm:"size:64;not null"`
	ResourceID  string `gorm:"size:36;uniqueIndex;not null"`
	CreatedAt   time.Time
}
