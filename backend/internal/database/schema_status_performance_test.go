package database

import (
	"strings"
	"testing"

	"gorm.io/gorm"
)

func TestSchemaStatusUsesBulkReadsAndRechecksChecksums(t *testing.T) {
	db, err := Open(Config{Driver: "sqlite", DSN: "file:status-bulk?mode=memory&cache=shared"})
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })
	if err := MigrateSchema(db); err != nil {
		t.Fatal(err)
	}
	var reads int
	if err := db.Callback().Query().Before("gorm:query").Register("test:count-ledger-reads", func(tx *gorm.DB) {
		if strings.HasSuffix(tx.Statement.Table, "schema_migrations") {
			reads++
		}
	}); err != nil {
		t.Fatal(err)
	}
	status, err := ReadSchemaStatus(db)
	if err != nil || !status.Ready || reads > 4 || reads < 2 {
		t.Fatalf("status=%+v, err=%v, query count=%d", status, err, reads)
	}
	t.Logf("ledger reads=%d; expected versions=%d+%d", reads, status.Expected, status.YingceExpected)
	if err := db.Model(&schemaMigration{}).Where("version = ?", 3).Update("checksum", "modified").Error; err != nil {
		t.Fatal(err)
	}
	if changed, err := ReadSchemaStatus(db); err == nil || changed.Ready || !strings.Contains(err.Error(), "校验和") {
		t.Fatalf("stale readiness: %+v, %v", changed, err)
	}
}
