package repository

import (
	"encoding/json"
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"infinite-canvas/backend/internal/model"
)

type TeamSeatUsage struct {
	Capacity int64                 `json:"capacity"`
	Used     int64                 `json:"used"`
	Grants   []model.TeamSeatGrant `json:"grants"`
}

func (r *Repository) TeamSeatSalesEnabled() (bool, error) {
	var count int64
	err := r.db.Model(&model.MembershipPlan{}).Where("enabled = ? AND credits_at_purchase = ?", true, true).Count(&count).Error
	return count > 0, err
}

func (r *Repository) TeamSeatUsage(teamID string, now time.Time) (*TeamSeatUsage, error) {
	result := TeamSeatUsage{Grants: []model.TeamSeatGrant{}}
	if err := r.db.Where("team_id = ? AND ends_at > ?", teamID, now).Order("starts_at, ends_at, payment_order_id").Find(&result.Grants).Error; err != nil {
		return nil, err
	}
	for _, grant := range result.Grants {
		if !grant.StartsAt.After(now) {
			result.Capacity += int64(grant.Seats)
		}
	}
	err := r.db.Model(&model.TeamMembership{}).Where("team_id = ? AND status = ?", teamID, model.TeamActive).Count(&result.Used).Error
	return &result, err
}

func grantPurchasedTeamSeats(tx *gorm.DB, order *model.PaymentOrder, now time.Time) error {
	var plan model.MembershipPlan
	if err := json.Unmarshal([]byte(order.MembershipSnapshotJSON), &plan); err != nil {
		return err
	}
	if !plan.CreditsAtPurchase || order.SeatCount < 1 || order.CreditsMicrocredits != order.AmountFen*model.MicrocreditsPerCNYFen {
		return ErrPaymentOrderStateConflict
	}
	repo := New(tx)
	team, err := repo.LockTeam(order.TeamID)
	if err != nil {
		return err
	}
	if team.ParentID != "" {
		return ErrPaymentOrderStateConflict
	}
	start := now.UTC()
	bundle := order.ID
	if order.SeatRenewalID != "" {
		var previous model.TeamSeatGrant
		if err := tx.First(&previous, "payment_order_id = ? AND team_id = ?", order.SeatRenewalID, team.ID).Error; err != nil {
			return err
		}
		// Concurrent renewals extend the same bundle in order; never sell overlapping capacity twice.
		var latest model.TeamSeatGrant
		if err := tx.Where("team_id = ? AND bundle_id = ?", team.ID, previous.BundleID).Order("ends_at desc").First(&latest).Error; err != nil {
			return err
		}
		if latest.EndsAt.After(start) {
			start = latest.EndsAt
		}
		bundle = previous.BundleID
	}
	grant := model.TeamSeatGrant{PaymentOrderID: order.ID, TeamID: team.ID, PlanName: plan.Name, Seats: order.SeatCount, StartsAt: start, EndsAt: MembershipMonthBoundary(start, order.MembershipMonths), BundleID: bundle}
	if err := tx.Create(&grant).Error; err != nil {
		return err
	}
	if err := tx.Model(team).Update("seat_billing_enabled", true).Error; err != nil {
		return err
	}
	var pool model.CreditAccount
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&pool, "id = ?", model.TeamPoolCreditAccountID(team.ID)).Error; err != nil {
		return err
	}
	if pool.AvailableMicrocredits > maxPaymentCreditBalance-order.CreditsMicrocredits {
		return ErrPaymentCreditOverflow
	}
	pool.AvailableMicrocredits += order.CreditsMicrocredits
	if err := tx.Model(&pool).Updates(map[string]any{
		"available_microcredits":       pool.AvailableMicrocredits,
		"topup_available_microcredits": gorm.Expr("topup_available_microcredits + ?", order.CreditsMicrocredits),
		"version":                      gorm.Expr("version+1"),
	}).Error; err != nil {
		return err
	}
	ref := "team-seat-payment:" + order.ID
	return tx.Create(&model.CreditLedgerEntry{ID: newRepositoryID(), AccountID: pool.ID, TeamID: team.ID, UserID: order.UserID, Type: model.CreditLedgerPaymentTopup, AmountMicrocredits: order.CreditsMicrocredits, AvailableDeltaMicrocredits: order.CreditsMicrocredits, AvailableAfterMicrocredits: pool.AvailableMicrocredits, ReservedAfterMicrocredits: pool.ReservedMicrocredits, ReferenceKey: &ref, PaymentOrderID: order.ID, Note: order.ProductName}).Error
}

var ErrPurchaseIdentity = errors.New("支付幂等标识已用于不同的购买内容")
