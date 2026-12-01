package repository

import (
	"bytes"
	"encoding/gob"
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"infinite-canvas/backend/internal/model"
)

// The snapshot is produced only by task admission, after protecting provider
// credentials. Its encoding keeps internal route and pricing fields omitted by the public JSON API.
type TemplateTaskSnapshot struct {
	Task    model.Task
	Billing model.BillingOrder
}

func (s *TemplateTaskSnapshot) Encode(orderID string) (*model.VideoTemplatePurchase, error) {
	var buf bytes.Buffer
	if err := gob.NewEncoder(&buf).Encode(s); err != nil {
		return nil, err
	}
	return &model.VideoTemplatePurchase{PaymentOrderID: orderID, Snapshot: buf.Bytes()}, nil
}

func fulfillTemplateVideo(tx *gorm.DB, payment *model.PaymentOrder, reference string, now time.Time, admission VideoPurchaseAdmission) error {
	if admission == nil {
		return ErrPaymentOrderStateConflict
	}
	var purchase model.VideoTemplatePurchase
	if err := tx.First(&purchase, "payment_order_id = ?", payment.ID).Error; err != nil {
		return err
	}
	var spec TemplateTaskSnapshot
	if err := gob.NewDecoder(bytes.NewReader(purchase.Snapshot)).Decode(&spec); err != nil {
		return err
	}
	b := &spec.Billing
	if spec.Task.ID != payment.TemplateTaskID || b.TaskID != spec.Task.ID || b.UserID != payment.UserID || spec.Task.UserID != payment.UserID || b.AmountMicrocredits <= 0 || payment.CreditsMicrocredits < b.AmountMicrocredits || payment.CreditsMicrocredits-b.AmountMicrocredits >= model.MicrocreditsPerCNYFen {
		return ErrPaymentOrderStateConflict
	}
	if err := creditPaymentTopup(tx, payment, reference, now); err != nil {
		return err
	}
	repo := New(tx)
	// Only these freshly paid, permanent credits fund this task. Existing video vouchers
	// and expiring membership lots are never drawn into a cash purchase.
	reserve := func(db *gorm.DB, order *model.BillingOrder) error {
		var acct model.CreditAccount
		if err := db.Clauses(clause.Locking{Strength: "UPDATE"}).First(&acct, "user_id = ?", payment.UserID).Error; err != nil {
			return err
		}
		amount := order.AmountMicrocredits
		order.ReservedAmountMicrocredits = amount
		order.BillingAccountID = model.PersonalCreditAccountID(order.UserID)
		acct.AvailableMicrocredits -= amount
		acct.ReservedMicrocredits += amount
		if err := db.Model(&acct).Updates(map[string]any{"available_microcredits": acct.AvailableMicrocredits, "reserved_microcredits": acct.ReservedMicrocredits, "version": gorm.Expr("version+1")}).Error; err != nil {
			return err
		}
		if err := db.Create(order).Error; err != nil {
			return err
		}
		return db.Create(&model.CreditLedgerEntry{ID: newRepositoryID(), UserID: order.UserID, AccountID: order.BillingAccountID, PaymentOrderID: payment.ID, BillingOrderID: order.ID, Type: model.CreditLedgerReserve, AvailableDeltaMicrocredits: -amount, ReservedDeltaMicrocredits: amount, AvailableAfterMicrocredits: acct.AvailableMicrocredits, ReservedAfterMicrocredits: acct.ReservedMicrocredits, Model: order.Model, ChannelID: order.ChannelID, Scene: order.Scene, Note: "视频模板单条支付"}).Error
	}
	var active int64
	if err := tx.Model(&model.User{}).Where("id = ? AND status = ?", payment.UserID, model.UserStatusActive).Count(&active).Error; err != nil {
		return err
	}
	limit, eligible, err := admission(repo, &spec.Task)
	if err != nil {
		return err
	}
	err = ErrLogicalModelUnavailable
	if active == 1 && eligible {
		err = repo.createFundedTask(&spec.Task, b, limit, reserve)
	}
	if errors.Is(err, ErrLogicalModelUnavailable) || errors.Is(err, ErrActiveTaskLimit) {
		// An order can be paid after admission conditions change. The full paid amount
		// remains in the wallet, and the checkout explicitly reports this outcome.
		if err = tx.Model(payment).Update("template_credit_returned", true).Error; err != nil {
			return err
		}
	} else if err != nil {
		return err
	}
	return tx.Delete(&purchase).Error
}
