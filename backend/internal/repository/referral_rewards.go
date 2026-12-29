package repository

import (
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"infinite-canvas/backend/internal/model"
)

func (r *Repository) ReferralPaidMilestone(binding *model.ReferralBinding, order *model.PaymentOrder) (int64, bool, error) {
	// Count purchases in economic order, including the current purchase once the paid row is committed.
	cutoff := r.db.Table("payment_topup_orders AS p").Where("p.product_kind = ? AND p.status = ? AND (p.credited_at < ? OR (p.credited_at = ? AND p.id <= ?))", model.TopupProductKindCredits, model.PaymentOrderCredited, order.CreditedAt, order.CreditedAt, order.ID)
	var friends, ownOrders int64
	if err := cutoff.Session(&gorm.Session{}).Joins("JOIN referral_bindings AS b ON b.invitee_user_id = p.user_id").Where("b.inviter_user_id = ?", binding.InviterUserID).Distinct("p.user_id").Count(&friends).Error; err != nil {
		return 0, false, err
	}
	if err := cutoff.Session(&gorm.Session{}).Where("p.user_id = ?", binding.InviteeUserID).Count(&ownOrders).Error; err != nil {
		return 0, false, err
	}
	return friends, ownOrders == 1, nil
}

func (r *Repository) IssueReferralReward(userID, kind, event, orderID string, amount int64, hold int, at time.Time) error {
	if amount <= 0 {
		return nil
	}
	return r.db.Transaction(func(tx *gorm.DB) error {
		reward := model.ReferralReward{ID: newRepositoryID(), UserID: userID, Kind: kind, EventKey: kind + ":" + event, PaymentOrderID: orderID, AmountMicrocredits: amount, Status: "locked", AvailableAt: at.AddDate(0, 0, hold)}
		insert := tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "event_key"}}, DoNothing: true}).Create(&reward)
		if insert.Error != nil || insert.RowsAffected == 0 {
			return insert.Error
		}
		if reward.AvailableAt.After(time.Now()) {
			return nil
		}
		return releaseReferralReward(tx, &reward)
	})
}

func releaseReferralReward(tx *gorm.DB, reward *model.ReferralReward) error {
	if _, _, err := New(tx).GrantCreditsOnce(reward.UserID, model.CreditLedgerReferral, reward.AmountMicrocredits, "campaign:grant:"+reward.ID, "推广活动奖励"); err != nil {
		return err
	}
	return tx.Model(reward).Update("status", "granted").Error
}

func (r *Repository) ReferralRewardPage(userID string, page, limit int) ([]model.ReferralReward, int64, error) {
	q := r.db.Model(&model.ReferralReward{})
	if userID != "" {
		q = q.Where("user_id = ?", userID)
	}
	var count int64
	var rows []model.ReferralReward
	if err := q.Count(&count).Error; err != nil {
		return nil, 0, err
	}
	err := q.Order("created_at DESC, id DESC").Limit(limit).Offset((page - 1) * limit).Find(&rows).Error
	return rows, count, err
}

func (r *Repository) RevokeReferralReward(id, actor, reason string, now time.Time) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		var reward model.ReferralReward
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&reward, "id = ?", id).Error; err != nil {
			return err
		}
		if reward.Status == "revoked" || reward.Status == "recovering" {
			return nil
		}
		reward.RevokedBy, reward.RevokeReason = actor, reason
		if reward.Status == "locked" {
			reward.Status = "revoked"
			return tx.Save(&reward).Error
		}
		if reward.Status != "granted" {
			return errors.New("推广奖励状态无效")
		}
		return recoverReferralReward(tx, &reward, now)
	})
}

func recoverReferralReward(tx *gorm.DB, reward *model.ReferralReward, now time.Time) error {
	var account model.CreditAccount
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&account, "user_id = ?", reward.UserID).Error; err != nil {
		return err
	}
	var memberBalance int64
	if account.HasMembershipCredits {
		if err := tx.Model(&model.MembershipCreditLot{}).Where("user_id = ?", reward.UserID).Select("COALESCE(SUM(available_microcredits),0)").Scan(&memberBalance).Error; err != nil {
			return err
		}
	}
	remaining := reward.AmountMicrocredits - reward.RecoveredMicrocredits
	amount := min(remaining, max(int64(0), account.AvailableMicrocredits-memberBalance))
	if amount > 0 {
		recoverable := generalAvailableSplit(account).minus(membershipCreditSplit(account, memberBalance))
		taken, rem := allocateGeneral(recoverable, generalSplit{}, amount)
		if rem != 0 {
			return ErrBillingStateConflict
		}
		updated, err := applyAccountPoolDeltas(tx, model.BillingOrder{UserID: reward.UserID, BillingAccountID: account.ID}, poolAllocation{General: taken.negate()}, poolAllocation{}, true, false)
		if err != nil {
			return err
		}
		entry := model.CreditLedgerEntry{ID: newRepositoryID(), UserID: reward.UserID, ActorUserID: reward.RevokedBy, Type: model.CreditLedgerReferral, Note: "撤销推广活动奖励", PaymentOrderID: reward.PaymentOrderID, AmountMicrocredits: -amount, AvailableDeltaMicrocredits: -amount, AvailableAfterMicrocredits: updated.AvailableMicrocredits, ReservedAfterMicrocredits: account.ReservedMicrocredits}
		if err := tx.Create(&entry).Error; err != nil {
			return err
		}
		reward.RecoveredMicrocredits += amount
	}
	reward.Status, reward.NextRecoveryAt = "revoked", nil
	if reward.RecoveredMicrocredits < reward.AmountMicrocredits {
		retry := now.Add(time.Hour)
		reward.Status, reward.NextRecoveryAt = "recovering", &retry
	}
	return tx.Save(reward).Error
}

func (r *Repository) SettleDueReferralRewards(now time.Time) error {
	const due = "(status = 'locked' AND available_at <= ?) OR (status = 'recovering' AND next_recovery_at <= ?)"
	var ids []string
	if err := r.db.Model(&model.ReferralReward{}).Where(due, now, now).Order("available_at ASC, id ASC").Limit(128).Pluck("id", &ids).Error; err != nil {
		return err
	}
	for _, id := range ids {
		if err := r.db.Transaction(func(tx *gorm.DB) error {
			var reward model.ReferralReward
			err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", id).Where(due, now, now).First(&reward).Error
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return nil
			}
			if err != nil {
				return err
			}
			if reward.Status == "locked" {
				return releaseReferralReward(tx, &reward)
			}
			return recoverReferralReward(tx, &reward, now)
		}); err != nil {
			return err
		}
	}
	return nil
}
