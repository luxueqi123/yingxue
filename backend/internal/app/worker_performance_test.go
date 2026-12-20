package app

import (
	"context"
	"errors"
	"testing"
	"time"

	"gorm.io/gorm"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/repository"
)

func TestWorkerPaymentSnapshotsStayWithinOneBatch(t *testing.T) {
	s, db := newYingxuePaymentTestService(t)
	config := model.PaymentProviderConfig{ID: "pinned", ProviderID: PaymentProviderEpay, PluginID: PaymentPluginEpay, Version: 2, Enabled: true}
	if err := db.Create(&config).Error; err != nil {
		t.Fatal(err)
	}
	var reads, statusReads int
	if err := db.Callback().Query().Before("gorm:query").Register("test:count-config-reads", func(tx *gorm.DB) {
		if tx.Statement.Table == "payment_provider_configs" {
			if fields := tx.Statement.Selects; len(fields) == 1 && fields[0] == "enabled" {
				statusReads++
				return
			}
			reads++
		}
	}); err != nil {
		t.Fatal(err)
	}
	order := model.PaymentOrder{ProviderConfigID: config.ID, ProviderConfigVersion: config.Version, ProviderID: config.ProviderID, PluginID: config.PluginID}
	batch := make(paymentSnapshots)
	for i := 0; i < 32; i++ {
		got, err := batch.forOrder(s.repo, &order)
		if err != nil || got.Version != config.Version {
			t.Fatalf("order %d: err=%v", i, err)
		}
		got.Version++
	}
	if reads != 1 || statusReads != 31 {
		t.Fatalf("expected one full read and 31 status checks, got %d/%d", reads, statusReads)
	}
	for _, change := range []func(*model.PaymentOrder){
		func(o *model.PaymentOrder) { o.ProviderConfigVersion++ },
		func(o *model.PaymentOrder) { o.PluginID = "other" },
		func(o *model.PaymentOrder) { o.ProviderID = "other" },
	} {
		invalid := order
		change(&invalid)
		if _, err := batch.forOrder(s.repo, &invalid); !errors.Is(err, repository.ErrPaymentOrderStateConflict) {
			t.Fatalf("cached snapshot mismatch accepted: %v", err)
		}
	}
	if _, err := make(paymentSnapshots).forOrder(s.repo, &order); err != nil || reads != 3 {
		t.Fatalf("snapshot escaped batch, reads=%d err=%v", reads, err)
	}
	key := paymentSnapshotKey{config.ID, config.Version}
	if err := db.Model(&config).Update("enabled", false).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := batch.forOrder(s.repo, &order); !errors.Is(err, repository.ErrPaymentOrderStateConflict) {
		t.Fatalf("disabled snapshot accepted: %v", err)
	}
	order.ProviderConfigID = "missing"
	if _, err := batch.forOrder(s.repo, &order); !errors.Is(err, gorm.ErrRecordNotFound) {
		t.Fatalf("missing config: %v", err)
	}
	if _, ok := batch[key]; ok || len(batch) != 0 {
		t.Fatal("disabled or missing config was cached")
	}
}

func TestEmptyDramaQueueDefersOnlyIdleScans(t *testing.T) {
	s, db := newYingxuePaymentTestService(t)
	if err := db.AutoMigrate(&model.DramaProduction{}, &model.DramaJob{}, &model.Task{}); err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	if next := s.tickDramaProductions(context.Background()); next.Before(start.Add(dramaIdleInterval)) {
		t.Fatal("idle queue was polled again immediately")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if next := s.tickDramaProductions(ctx); !next.IsZero() {
		t.Fatal("a failed read must not mark the queue idle")
	}
}
