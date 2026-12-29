package database

import (
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"gorm.io/gorm"
)

func newRollingTestDatabase(t *testing.T) *gorm.DB {
	t.Helper()
	dsn := strings.TrimSpace(os.Getenv("CANVAS_TEST_POSTGRES_DSN"))
	if dsn == "" {
		t.Skip("CANVAS_TEST_POSTGRES_DSN is not configured")
	}
	admin, err := Open(Config{Driver: "postgres", DSN: dsn})
	if err != nil {
		t.Fatal(err)
	}
	adminSQL, err := admin.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = adminSQL.Close() })
	name := fmt.Sprintf("rollout_%d", time.Now().UnixNano())
	identifier := quoteMigrationIdentifier(name)
	if err := admin.Exec("CREATE SCHEMA " + identifier).Error; err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := admin.Exec("DROP SCHEMA " + identifier + " CASCADE").Error; err != nil {
			t.Error(err)
		}
	})
	testDSN, err := postgresDSNWithSearchPath(dsn, name)
	if err != nil {
		t.Fatal(err)
	}
	db, err := Open(Config{Driver: "postgres", DSN: testDSN})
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
	return db
}

func TestPostgresRollingResourceBackfill(t *testing.T) {
	db := newRollingTestDatabase(t)
	if err := db.Exec("INSERT INTO storage_locations (id, scope) VALUES ('test-storage', 'platform'); " +
		"INSERT INTO resources (id, user_id, status, provider, object_key, storage_setting_id, updated_at) " +
		"VALUES ('old-s3','original','ready','s3','asset.png','test-storage','2026-01-01')").Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Where("version >= ?", 147).Delete(&schemaMigration{}).Error; err != nil {
		t.Fatal(err)
	}
	plan, err := PlanRollingMigration(db)
	if err != nil || plan.From.Main != 146 {
		t.Fatalf("plan = %+v, %v", plan, err)
	}
	// 主表触发器偷改用户归属不属于允许的对象绑定，迁移和新对象必须一起回滚。
	if err := db.Exec("CREATE FUNCTION alter_owner() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.user_id := 'other'; RETURN NEW; END; $$; " +
		"CREATE TRIGGER alter_owner BEFORE UPDATE OF object_id ON resources FOR EACH ROW EXECUTE FUNCTION alter_owner()").Error; err != nil {
		t.Fatal(err)
	}
	if err := ApplyRollingMigration(db, plan); err == nil || !strings.Contains(err.Error(), "原有业务数据") {
		t.Fatalf("unsafe data change accepted or unexpected error: %v", err)
	}
	var count int64
	if err := db.Raw("SELECT count(*) FROM resources WHERE id='old-s3' AND user_id='original' AND COALESCE(object_id,'')='' AND NOT EXISTS (SELECT 1 FROM resource_objects)").Scan(&count).Error; err != nil || count != 1 {
		t.Fatalf("unsafe backfill did not roll back: %d, %v", count, err)
	}
	if err := db.Exec("DROP TRIGGER alter_owner ON resources").Error; err != nil {
		t.Fatal(err)
	}
	for attempt := 0; attempt < 2; attempt++ {
		if attempt > 0 {
			if err := RevertRollingMigration(db, plan); err != nil {
				t.Fatal(err)
			}
		}
		if err := ApplyRollingMigration(db, plan); err != nil {
			t.Fatal(err)
		}
		if err := db.Raw("SELECT count(*) FROM resources r JOIN resource_objects o ON o.id=r.object_id AND o.resource_id=r.id " +
			"WHERE r.id='old-s3' AND r.user_id='original' AND r.updated_at='2026-01-01' AND o.object_key='asset.png' AND (SELECT count(*) FROM resource_objects)=1").Scan(&count).Error; err != nil || count != 1 {
			t.Fatalf("incorrect binding after attempt %d: %d, %v", attempt, count, err)
		}
	}
}

func TestPostgresRollingMigrationChecksRealDataAndReplays(t *testing.T) {
	const table = "rolling_release_fixture"
	lastIndex := len(schemaMigrations) - 1
	last := schemaMigrations[lastIndex]
	for _, scenario := range []struct {
		name, sql, wantError string
	}{
		{"additive with backfill", "ALTER TABLE " + table + " ADD COLUMN IF NOT EXISTS note text; UPDATE " + table + " SET note = 'backfill'", ""},
		{"rewrite old data", "UPDATE " + table + " SET title = 'changed'", "原有业务数据"},
		{"drop old column", "ALTER TABLE " + table + " DROP COLUMN title", "移除了原有"},
		{"restrict old writes", "ALTER TABLE " + table + " ADD CHECK (title = 'original')", "增加了写入限制"},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			db := newRollingTestDatabase(t)
			if err := db.Exec("CREATE TABLE " + table + " (id bigint PRIMARY KEY, title text NOT NULL); INSERT INTO " + table + " VALUES (1, 'original')").Error; err != nil {
				t.Fatal(err)
			}
			if err := db.Where("version = ?", last.version).Delete(&schemaMigration{}).Error; err != nil {
				t.Fatal(err)
			}
			schemaMigrations[lastIndex].apply = func(tx *gorm.DB) error { return tx.Exec(scenario.sql).Error }
			t.Cleanup(func() { schemaMigrations[lastIndex] = last })
			plan, err := PlanRollingMigration(db)
			if err != nil || plan.From.Main != last.version-1 || plan.To.Main != last.version {
				t.Fatalf("plan = %+v, %v", plan, err)
			}
			err = ApplyRollingMigration(db, plan)
			if scenario.wantError == "" {
				if err != nil {
					t.Fatal(err)
				}
				if err := RequireSchemaVersion(db); err != nil {
					t.Fatal(err)
				}
				if err := RevertRollingMigration(db, plan); err != nil {
					t.Fatal(err)
				}
				if !db.Migrator().HasColumn(table, "note") {
					t.Fatal("recovery discarded the compatible additive structure")
				}
				if err := ApplyRollingMigration(db, plan); err != nil {
					t.Fatalf("reapply the rehearsed migration: %v", err)
				}
			} else {
				if err == nil || !strings.Contains(err.Error(), scenario.wantError) {
					t.Fatalf("migration rejection = %v, want %s", err, scenario.wantError)
				}
				status, err := ReadSchemaStatus(db)
				if err != nil || status.Current != plan.From.Main {
					t.Fatalf("unsafe migration changed the ledger: %+v, %v", status, err)
				}
			}
			var title string
			if err := db.Raw("SELECT title FROM " + table + " WHERE id=1").Scan(&title).Error; err != nil || title != "original" {
				t.Fatalf("previous writer sees %q, %v", title, err)
			}
		})
	}
}
