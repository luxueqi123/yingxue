package database

import (
	"testing"

	"infinite-canvas/backend/internal/model"
)

func TestProviderOrderIDMigrationPreservesPaidOrderAndReplays(t *testing.T) {
	db, err := Open(Config{Driver: "sqlite", DSN: "file:hosted-order-migration?mode=memory&cache=shared"})
	if err != nil {
		t.Fatal(err)
	}
	if err := MigrateSchema(db); err != nil {
		t.Fatal(err)
	}
	for _, step := range []func() error{
		func() error { return db.Migrator().DropIndex(&model.PaymentOrder{}, "ProviderOrderID") },
		func() error { return db.Migrator().DropColumn(&model.PaymentOrder{}, "ProviderOrderID") },
		func() error { return db.Where("version = ?", 132).Delete(&schemaMigration{}).Error },
	} {
		if err := step(); err != nil {
			t.Fatal(err)
		}
	}
	if err := db.Exec(`INSERT INTO payment_topup_orders
		(id,user_id,idempotency_key,merchant_order_no,provider_id,provider_trade_no,status,amount_fen,charge_amount_fen,currency,charge_currency)
		VALUES ('historical','user','key','invoice','epay','settled-trade','credited',1200,1200,'CNY','CNY')`).Error; err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err := MigrateSchema(db); err != nil {
			t.Fatal(err)
		}
		if !db.Migrator().HasIndex(&model.PaymentOrder{}, "ProviderOrderID") {
			t.Fatal("missing provider order lookup index")
		}
		var order model.PaymentOrder
		if err := db.First(&order, "id = ?", "historical").Error; err != nil {
			t.Fatal(err)
		}
		if order.ProviderOrderID != "" || order.Status != model.PaymentOrderCredited || order.ProviderTradeNo == nil || *order.ProviderTradeNo != "settled-trade" || order.ChargeAmountFen != 1200 || order.ChargeCurrency != "CNY" {
			t.Fatalf("historical payment changed: %+v", order)
		}
	}
}
