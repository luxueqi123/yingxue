package database

import (
	"gorm.io/gorm"
	"infinite-canvas/backend/internal/model"
)

func migrateCreatorPurchases(tx *gorm.DB) error {
	for _, change := range []struct {
		table   any
		columns []string
	}{
		{&model.PaymentOrder{}, []string{"team_id", "seat_renewal_id", "seat_count", "template_task_id", "template_credit_returned", "purchase_fingerprint"}},
		{&model.Team{}, []string{"seat_billing_enabled"}},
		{&model.MembershipPlan{}, []string{"quarterly_amount_fen", "credits_at_purchase"}},
	} {
		for _, column := range change.columns {
			if !tx.Migrator().HasColumn(change.table, column) {
				if err := tx.Migrator().AddColumn(change.table, column); err != nil {
					return err
				}
			}
		}
	}
	if !tx.Migrator().HasIndex(&model.PaymentOrder{}, "TeamID") {
		if err := tx.Migrator().CreateIndex(&model.PaymentOrder{}, "TeamID"); err != nil {
			return err
		}
	}
	return tx.AutoMigrate(&model.TeamSeatGrant{}, &model.VideoTemplatePurchase{})
}
