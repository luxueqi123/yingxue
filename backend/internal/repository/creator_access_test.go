package repository

import (
	"errors"
	"testing"

	"infinite-canvas/backend/internal/model"
)

func TestCreatorMCPKeyBudgetAndRetry(t *testing.T) {
	db := memberDB(t)
	if err := db.AutoMigrate(&model.CreatorAccessKey{}, &model.CreatorAccessJob{}); err != nil {
		t.Fatal(err)
	}
	r := New(db)
	limit := int64(50)
	if err := r.InsertCreatorKey(&model.CreatorAccessKey{ID: "key", UserID: "buyer", Name: "editor", TokenHash: "digest", Generate: true, LimitMicrocredits: &limit}); err != nil {
		t.Fatal(err)
	}
	persisted := 0
	run := func(id, fingerprint string, amount int64) (string, error) {
		job := model.CreatorAccessJob{RequestID: id, Fingerprint: fingerprint, TaskID: "task-" + id, BillingOrderID: "billing-" + id, QuotedMicrocredits: amount}
		return r.RunCreatorJob("key", "buyer", job, func(tx *Repository) error {
			persisted++
			return tx.db.Create(&model.BillingOrder{ID: job.BillingOrderID, UserID: "buyer", TaskID: job.TaskID, AmountMicrocredits: amount, IdempotencyKey: id, Status: model.BillingStatusReserved}).Error
		})
	}
	for i := 0; i < 2; i++ {
		if id, err := run("job-1", "same", 40); err != nil || id != "task-job-1" {
			t.Fatal(id, err)
		}
	}
	if _, err := run("job-1", "changed", 40); !errors.Is(err, ErrPurchaseIdentity) {
		t.Fatal(err)
	}
	if _, err := run("job-2", "next", 11); !errors.Is(err, ErrCreatorKeyBudget) {
		t.Fatal(err)
	}
	if persisted != 1 {
		t.Fatal(persisted)
	}
	if err := db.Model(&model.BillingOrder{}).Where("id = ?", "billing-job-1").Updates(map[string]any{"status": model.BillingStatusSettled, "actual_amount_microcredits": 30}).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := run("job-2", "next", 20); err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.BillingOrder{}).Where("id = ?", "billing-job-2").Update("status", model.BillingStatusRefunded).Error; err != nil {
		t.Fatal(err)
	}
	keys, err := r.CreatorKeysForUser("buyer")
	if err != nil || len(keys) != 1 || keys[0].SpentMicrocredits != 30 {
		t.Fatalf("spending %+v %v", keys, err)
	}
	if _, err := run("job-3", "next", 21); !errors.Is(err, ErrCreatorKeyBudget) {
		t.Fatal(err)
	}
}
