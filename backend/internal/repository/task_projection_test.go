package repository

import (
	"testing"
	"time"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"infinite-canvas/backend/internal/model"
)

func TestIdleTaskCandidateSelectsOnlyID(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&model.Task{}); err != nil {
		t.Fatal(err)
	}
	var reads int
	if err := db.Callback().Query().Before("gorm:query").Register("test:task-projection", func(tx *gorm.DB) {
		if tx.Statement.Table != "tasks" {
			return
		}
		reads++
		if fields := tx.Statement.Selects; len(fields) != 1 || fields[0] != "id" {
			t.Errorf("idle poll must only select id, got %v", fields)
		}
	}); err != nil {
		t.Fatal(err)
	}
	if task, err := New(db).ClaimNextTask("worker", time.Minute); err != nil || task != nil || reads != 1 {
		t.Fatalf("idle poll: task=%v queries=%d err=%v", task, reads, err)
	}
}
