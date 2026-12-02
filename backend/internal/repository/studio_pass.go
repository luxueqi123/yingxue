package repository

import (
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"infinite-canvas/backend/internal/model"
)

const StudioTrialMonths = 6

var ErrStudioPassRequired = errors.New("须先开通创作主场")

type StudioHome struct {
	Active        bool       `json:"active"`
	TrialEligible bool       `json:"trialEligible"`
	TrialMonths   int        `json:"trialMonths"`
	EndsAt        *time.Time `json:"endsAt,omitempty"`
	Source        string     `json:"source,omitempty"`
}

func (r *Repository) StudioHome(userID string, now time.Time) (StudioHome, error) {
	out := StudioHome{TrialMonths: StudioTrialMonths}
	var latest model.StudioPassTerm
	err := r.db.Where("user_id = ?", userID).Order("ends_at desc").First(&latest).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		out.TrialEligible = true
		return out, nil
	}
	if err != nil {
		return out, err
	}
	out.EndsAt, out.Source, out.Active = &latest.EndsAt, latest.Source, latest.EndsAt.After(now)
	return out, nil
}

func grantStudioTerm(tx *gorm.DB, userID, reference, source string, months int, now time.Time) error {
	var owner model.User
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").First(&owner, "id = ?", userID).Error; err != nil {
		return err
	}
	var latest model.StudioPassTerm
	err := tx.Where("user_id = ?", userID).Order("ends_at desc").First(&latest).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	if source == "trial" && latest.ID != "" {
		return nil
	}
	start := now
	if latest.EndsAt.After(now) {
		start = latest.EndsAt
	}
	term := model.StudioPassTerm{ID: newRepositoryID(), Reference: reference, UserID: userID, Source: source, StartsAt: start, EndsAt: MembershipMonthBoundary(start, months)}
	return tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "reference"}}, DoNothing: true}).Create(&term).Error
}

func (r *Repository) StartStudioTrial(userID string, now time.Time) (StudioHome, error) {
	err := r.db.Transaction(func(tx *gorm.DB) error {
		return grantStudioTerm(tx, userID, "trial:"+userID, "trial", StudioTrialMonths, now)
	})
	if err != nil {
		return StudioHome{}, err
	}
	return r.StudioHome(userID, now)
}

func (r *Repository) StudioBinding(userID, projectID string) (*model.StudioProjectBinding, error) {
	if _, err := r.CanvasProjectMetadataForUser(userID, projectID); err != nil {
		return nil, err
	}
	home, err := r.StudioHome(userID, time.Now().UTC())
	if err != nil || !home.Active {
		return nil, err
	}
	var link model.StudioProjectBinding
	err = r.db.Where("user_id = ? AND project_id = ?", userID, projectID).First(&link).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	return &link, err
}

func (r *Repository) SaveStudioBinding(userID, projectID string, link *model.StudioProjectBinding) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		var owned model.CanvasProject
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").First(&owned, "user_id = ? AND id = ?", userID, projectID).Error; err != nil {
			return err
		}
		if link == nil {
			return tx.Where("user_id = ? AND project_id = ?", userID, projectID).Delete(&model.StudioProjectBinding{}).Error
		}
		home, err := New(tx).StudioHome(userID, time.Now().UTC())
		if err != nil {
			return err
		}
		if !home.Active {
			return ErrStudioPassRequired
		}
		return tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "user_id"}, {Name: "project_id"}}, DoUpdates: clause.AssignmentColumns([]string{"channel_id", "model_id", "updated_at"})}).Create(link).Error
	})
}
