package repository

import (
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"infinite-canvas/backend/internal/model"
)

var ErrMembershipRenewalConflict = errors.New("该账号已有待确认或进行中的续费协议")

func (r *Repository) LatestRenewal(userID string) (*model.MembershipRenewal, error) {
	var row model.MembershipRenewal
	err := r.db.Where("user_id = ?", userID).Order("created_at desc, id desc").First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	return &row, err
}

func (r *Repository) RenewalForUser(userID, id string) (*model.MembershipRenewal, error) {
	var row model.MembershipRenewal
	err := r.db.First(&row, "id = ? AND user_id = ?", id, userID).Error
	return &row, err
}

func (r *Repository) RenewalByProviderID(id string) (*model.MembershipRenewal, error) {
	var row model.MembershipRenewal
	err := r.db.First(&row, "subscription_id = ?", id).Error
	return &row, err
}

func (r *Repository) RenewalForSale(saleID string) (*model.MembershipRenewal, error) {
	var row model.MembershipRenewal
	err := r.db.Model(&row).Joins("JOIN payment_topup_orders p ON p.provider_order_id = membership_renewals.subscription_id").
		Where("p.provider_id = ? AND p.provider_trade_no = ?", "paypal-checkout", saleID).First(&row).Error
	return &row, err
}

func (r *Repository) RecordRenewalReversal(renewalID, trade, eventID, status string) error {
	if trade == "" || eventID == "" || (status != "REFUNDED" && status != "REVERSED" && status != "PARTIALLY_REFUNDED") {
		return ErrPaymentEvidenceMismatch
	}
	return r.db.Transaction(func(tx *gorm.DB) error {
		var row model.MembershipRenewal
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row, "id = ?", renewalID).Error; err != nil {
			return err
		}
		record := model.MembershipRenewalReversal{RenewalID: renewalID, TransactionID: trade, EventID: eventID, Status: status}
		result := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&record)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			if err := tx.First(&record, "transaction_id = ?", trade).Error; err != nil {
				return err
			}
			if record.RenewalID != renewalID {
				return ErrPaymentEvidenceMismatch
			}
		}
		return tx.Model(&model.PaymentOrder{}).Where("provider_id = ? AND provider_order_id = ? AND provider_trade_no = ?", "paypal-checkout", row.SubscriptionID, trade).Update("provider_status", status).Error
	})
}

func (r *Repository) ReserveMembershipRenewal(row *model.MembershipRenewal) (*model.MembershipRenewal, error) {
	err := r.db.Transaction(func(tx *gorm.DB) error {
		var sub model.MembershipSubscription
		err := tx.Where("user_id = ? AND ends_at > ?", row.UserID, row.CreatedAt).Order("ends_at desc").First(&sub).Error
		if err == nil {
			row.StartsAt = &sub.EndsAt
		} else if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		res := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(row)
		if res.Error != nil || res.RowsAffected == 1 {
			return res.Error
		}
		var existing model.MembershipRenewal
		err = tx.First(&existing, "user_id = ? AND idempotency_key = ?", row.UserID, row.IdempotencyKey).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrMembershipRenewalConflict
		}
		if err != nil {
			return err
		}
		if existing.ProductID != row.ProductID || existing.AmountFen != row.AmountFen || existing.SettlementAmountMinor != row.SettlementAmountMinor || existing.SettlementCurrency != row.SettlementCurrency {
			return ErrMembershipRenewalConflict
		}
		*row = existing
		return nil
	})
	return row, err
}

func (r *Repository) AttachRenewalApproval(row *model.MembershipRenewal) error {
	result := r.db.Model(&model.MembershipRenewal{}).Where("id = ? AND status = 'CREATING' AND subscription_id IS NULL", row.ID).
		Updates(map[string]any{"subscription_id": row.SubscriptionID, "provider_plan_id": row.ProviderPlanID, "approval_url": row.ApprovalURL, "status": row.Status, "next_billing_at": row.NextBillingAt})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 1 {
		return nil
	}
	existing, err := r.RenewalForUser(row.UserID, row.ID)
	if err != nil {
		return err
	}
	if row.SubscriptionID == nil || existing.SubscriptionID == nil || *row.SubscriptionID != *existing.SubscriptionID {
		return ErrMembershipRenewalConflict
	}
	*row = *existing
	return nil
}

// No approval link was issued while the local agreement is still CREATING.
// A concurrently finished remote creation can only be exposed after the same row is attached.
func (r *Repository) CancelUnapprovedRenewal(userID, id string) (bool, error) {
	result := r.db.Model(&model.MembershipRenewal{}).
		Where("id = ? AND user_id = ? AND status = 'CREATING' AND subscription_id IS NULL", id, userID).
		Updates(map[string]any{"status": "CANCELLED", "active_user": nil, "approval_url": ""})
	return result.RowsAffected == 1, result.Error
}

type MembershipRenewalReceipt struct {
	ID          string
	Currency    string
	AmountMinor int64
	PaidAt      time.Time
}

func (r *Repository) ApplyRenewalReceipts(id, providerID, planID, status string, next *time.Time, receipts []MembershipRenewalReceipt, checked time.Time) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		var row model.MembershipRenewal
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row, "id = ?", id).Error; err != nil {
			return err
		}
		if row.SubscriptionID == nil || *row.SubscriptionID != providerID || row.ProviderPlanID != planID {
			return ErrPaymentEvidenceMismatch
		}
		for _, receipt := range receipts {
			if receipt.ID == "" || receipt.AmountMinor != row.SettlementAmountMinor || receipt.Currency != row.SettlementCurrency || receipt.PaidAt.IsZero() {
				return ErrPaymentEvidenceMismatch
			}
			var reversed int64
			if err := tx.Model(&model.MembershipRenewalReversal{}).Where("transaction_id = ?", receipt.ID).Count(&reversed).Error; err != nil {
				return err
			}
			if reversed > 0 {
				continue
			}
			trade, now := receipt.ID, time.Now().UTC()
			order := &model.PaymentOrder{ID: newRepositoryID(), UserID: row.UserID, IdempotencyKey: "renewal:" + trade, MerchantOrderNo: newRepositoryID(), ProductID: row.ProductID, ProductName: row.PlanName, ProductKind: model.TopupProductKindMembership, MembershipSnapshotJSON: row.PlanSnapshot, MembershipMonths: row.Months,
				ProviderID: "paypal-checkout", PluginID: "yingxue-payment-paypal", PluginVersion: row.PluginVersion, ProviderConfigID: row.ConfigID, ProviderConfigVersion: row.ConfigVersion, ProviderOrderID: providerID, ProviderTradeNo: &trade, ProviderStatus: "COMPLETED",
				AmountFen: row.AmountFen, Currency: row.Currency, ChargeAmountFen: row.SettlementAmountMinor, ChargeCurrency: row.SettlementCurrency, ExchangeRateMicros: row.ExchangeRateMicros, CreditsMicrocredits: row.CreditsMicrocredits, Status: model.PaymentOrderCredited, PaymentMethod: "paypal", ProviderPaidAt: &receipt.PaidAt, CreditedAt: &now, CreatedAt: now, ExpiresAt: now}
			res := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(order)
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected == 0 {
				var previous model.PaymentOrder
				if err := tx.First(&previous, "provider_id = ? AND provider_trade_no = ?", order.ProviderID, trade).Error; err != nil {
					return err
				}
				if previous.ProviderOrderID != providerID || previous.UserID != row.UserID || previous.ChargeAmountFen != receipt.AmountMinor || previous.ChargeCurrency != receipt.Currency {
					return ErrPaymentEvidenceMismatch
				}
				continue
			}
			if err := activateMembership(tx, order, receipt.PaidAt); err != nil {
				return err
			}
		}
		if row.LastCheckedAt != nil && checked.Before(*row.LastCheckedAt) {
			return nil
		}
		updates := map[string]any{"last_checked_at": checked, "sync_after": checked.Add(6 * time.Hour)}
		// PayPal terminal statuses cannot return to ACTIVE. A concurrent earlier query
		// may still contain a previously unrecorded completed charge.
		if row.ActiveUser != nil {
			updates["status"], updates["next_billing_at"] = status, next
			if status != "APPROVAL_PENDING" {
				updates["approval_url"] = ""
			}
			if status == "CANCELLED" || status == "EXPIRED" {
				updates["active_user"] = nil
				updates["sync_after"] = checked.Add(24 * time.Hour)
			}
		} else {
			// One delayed reconciliation catches charges posted around cancellation.
			updates["sync_after"] = time.Time{}
		}
		return tx.Model(&row).Updates(updates).Error
	})
}

func (r *Repository) DueMembershipRenewals(now time.Time, after string) ([]model.MembershipRenewal, error) {
	var rows []model.MembershipRenewal
	err := r.db.Where("subscription_id IS NOT NULL AND sync_after > ? AND sync_after <= ? AND id > ?", time.Time{}, now, after).Order("id asc").Limit(50).Find(&rows).Error
	return rows, err
}
