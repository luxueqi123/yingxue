package repository

import (
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"infinite-canvas/backend/internal/model"
)

// These CNY launch prices are copied into editable site-owned plans once.
// Previously published plans and their immutable order snapshots retain their terms.
func (r *Repository) EnsureCreatorPurchasePlans() error {
	return r.db.Transaction(insertMissingCreatorPlans)
}

func insertMissingCreatorPlans(tx *gorm.DB) error {
	for i, offer := range []struct {
		id, name             string
		month, quarter, year int64
	}{
		{"standard", "标准版", 20221, 60662, 202208},
		{"plus", "进阶版", 54035, 162104, 540348},
		{"advanced", "高级版", 81086, 243258, 810860},
		{"deluxe", "豪华版", 101374, 304123, 1013744},
		{"ultimate", "至尊版", 202208, 606623, 2028164},
	} {
		plan := model.MembershipPlan{ID: "yingxue-creator-" + offer.id, Name: offer.name, Version: 1, Enabled: true, SortOrder: (i + 1) * 10, MonthlyAmountFen: offer.month, QuarterlyAmountFen: offer.quarter, AnnualAmountFen: offer.year, CreditsAtPurchase: true, MonthlyCreditsMicrocredits: offer.month * model.MicrocreditsPerCNYFen, ConcurrentTasks: 1}
		insert := tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "id"}}, DoNothing: true}).Create(&plan)
		if insert.Error != nil {
			return insert.Error
		}
		if insert.RowsAffected == 0 {
			continue
		}
		products, err := plan.Products()
		if err != nil {
			return err
		}
		if err := tx.Create(&products).Error; err != nil {
			return err
		}
	}
	studio := model.TopupProduct{ID: model.StudioPassProductID, Name: "创作主场 · 季付", Kind: model.TopupProductKindStudioPass, Currency: "USD", AmountFen: 2550, MembershipMonths: 3, Enabled: true, SaleStrategy: model.TopupSaleStrategyUnlimited}
	return tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&studio).Error
}
