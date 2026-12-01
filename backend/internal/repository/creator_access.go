package repository

import (
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"infinite-canvas/backend/internal/model"
)

var ErrCreatorKeyUnavailable = errors.New("创作密钥已停用或缺少权限")
var ErrCreatorKeyBudget = errors.New("本次生成会超过密钥累计消费上限")

func (r *Repository) InsertCreatorKey(key *model.CreatorAccessKey) error {
	return r.db.Create(key).Error
}

func (r *Repository) CreatorKeyForToken(hash string) (*model.CreatorAccessKey, error) {
	var key model.CreatorAccessKey
	err := r.db.Model(&model.CreatorAccessKey{}).Select("creator_access_keys.*").
		Joins("JOIN users ON users.id = creator_access_keys.user_id").
		Where("token_hash = ? AND revoked_at IS NULL AND users.status = ?", hash, model.UserStatusActive).First(&key).Error
	return &key, err
}

type CreatorAccessKeyView struct {
	model.CreatorAccessKey
	SpentMicrocredits int64 `json:"spentMicrocredits"`
}

// A pending task counts its maximum quoted charge. A settled task counts its
// actual charge. A refunded task releases the amount back to the key budget.
func (r *Repository) creatorKeySpending() *gorm.DB {
	return r.db.Table("creator_access_jobs AS jobs").
		Select("jobs.key_id, SUM(CASE WHEN b.status = ? THEN 0 WHEN b.status = ? THEN b.actual_amount_microcredits ELSE jobs.quoted_microcredits END) AS spent", model.BillingStatusRefunded, model.BillingStatusSettled).
		Joins("LEFT JOIN billing_orders AS b ON b.id = jobs.billing_order_id").Group("jobs.key_id")
}

func (r *Repository) CreatorKeysForUser(userID string) ([]CreatorAccessKeyView, error) {
	rows := []CreatorAccessKeyView{}
	q := r.creatorKeySpending().Where("jobs.key_id IN (?)", r.db.Model(&model.CreatorAccessKey{}).Select("id").Where("user_id = ?", userID))
	err := r.db.Model(&model.CreatorAccessKey{}).Select("creator_access_keys.*, COALESCE(usage.spent,0) AS spent_microcredits").
		Joins("LEFT JOIN (?) AS usage ON usage.key_id = creator_access_keys.id", q).
		Where("creator_access_keys.user_id = ? AND revoked_at IS NULL", userID).Order("creator_access_keys.created_at DESC").Scan(&rows).Error
	return rows, err
}

func (r *Repository) ChangeCreatorKey(userID, id string, changes map[string]any) error {
	result := r.db.Model(&model.CreatorAccessKey{}).Where("user_id = ? AND id = ? AND revoked_at IS NULL", userID, id).Updates(changes)
	if result.Error == nil && result.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return result.Error
}

func (r *Repository) CreatorJob(keyID, requestID string) (*model.CreatorAccessJob, error) {
	var row model.CreatorAccessJob
	err := r.db.Where("key_id = ? AND request_id = ?", keyID, requestID).First(&row).Error
	return &row, err
}

func (r *Repository) RunCreatorJob(keyID, userID string, job model.CreatorAccessJob, persist func(*Repository) error) (string, error) {
	return r.runCreatorJob(keyID, userID, job, false, persist)
}

func (r *Repository) RunCreatorAgentJob(keyID, userID string, task *model.Task, order *model.BillingOrder, persist func(*Repository) error) error {
	// '$' lies outside the public idempotency-key alphabet. A client cannot claim a child task's receipt.
	job := model.CreatorAccessJob{RequestID: "$agent/" + task.ID, Fingerprint: task.ID, TaskID: task.ID, BillingOrderID: order.ID, QuotedMicrocredits: order.AmountMicrocredits}
	_, err := r.runCreatorJob(keyID, userID, job, true, persist)
	return err
}

func (r *Repository) lockCreatorKey(keyID, userID string) (*model.CreatorAccessKey, error) {
	var key model.CreatorAccessKey
	err := r.db.Clauses(clause.Locking{Strength: "UPDATE"}).First(&key, "id = ? AND user_id = ?", keyID, userID).Error
	if errors.Is(err, gorm.ErrRecordNotFound) || (err == nil && key.RevokedAt != nil) {
		return nil, ErrCreatorKeyUnavailable
	}
	return &key, err
}

func (r *Repository) runCreatorJob(keyID, userID string, job model.CreatorAccessJob, agent bool, persist func(*Repository) error) (string, error) {
	var taskID string
	err := r.Transaction(func(tx *Repository) error {
		key, err := tx.lockCreatorKey(keyID, userID)
		if err != nil {
			return err
		}
		if !key.Generate || (agent && (!key.Produce || !key.EditCanvas)) {
			return ErrCreatorKeyUnavailable
		}
		existing, err := tx.CreatorJob(keyID, job.RequestID)
		if err == nil {
			if existing.Fingerprint != job.Fingerprint {
				return ErrPurchaseIdentity
			}
			taskID = existing.TaskID
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if key.LimitMicrocredits != nil {
			var spent int64
			if err := tx.db.Table("(?) AS usage", tx.creatorKeySpending().Where("jobs.key_id = ?", keyID)).Select("COALESCE(SUM(spent),0)").Scan(&spent).Error; err != nil {
				return err
			}
			if job.QuotedMicrocredits > *key.LimitMicrocredits-spent {
				return ErrCreatorKeyBudget
			}
		}
		if err := persist(tx); err != nil {
			return err
		}
		job.KeyID, job.CreatedAt = keyID, time.Now().UTC()
		taskID = job.TaskID
		return tx.db.Create(&job).Error
	})
	return taskID, err
}

func (r *Repository) WithCreatorProductionKey(keyID, userID string, agent bool, persist func(*Repository) error) error {
	return r.Transaction(func(tx *Repository) error {
		key, err := tx.lockCreatorKey(keyID, userID)
		if err != nil {
			return err
		}
		if !key.Produce || (agent && (!key.Generate || !key.EditCanvas)) {
			return ErrCreatorKeyUnavailable
		}
		return persist(tx)
	})
}

func (r *Repository) CreatorProduction(key *model.CreatorAccessKey, op model.CreatorProductionOperation, persist func(*Repository) (string, error)) (string, error) {
	var id string
	err := r.WithCreatorProductionKey(key.ID, key.UserID, false, func(tx *Repository) error {
		var previous model.CreatorProductionOperation
		err := tx.db.First(&previous, "key_id = ? AND request_id = ?", key.ID, op.RequestID).Error
		if err == nil {
			if previous.Kind != op.Kind || previous.Fingerprint != op.Fingerprint {
				return ErrPurchaseIdentity
			}
			id = previous.ResourceID
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		id, err = persist(tx)
		if err != nil {
			return err
		}
		op.KeyID, op.ResourceID = key.ID, id
		return tx.db.Create(&op).Error
	})
	return id, err
}
