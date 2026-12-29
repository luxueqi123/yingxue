package database

import (
	"database/sql"
	"errors"
	"fmt"
	"reflect"
	"slices"
	"time"

	"gorm.io/gorm"
	"infinite-canvas/backend/internal/rolloutschema"
)

func PlanRollingMigration(db *gorm.DB) (rolloutschema.Plan, error) {
	if db.Dialector.Name() != "postgres" {
		return rolloutschema.Plan{}, errors.New("在线迁移只支持 PostgreSQL")
	}
	status, err := ReadSchemaStatus(db)
	if err != nil {
		return rolloutschema.Plan{}, err
	}
	from := rolloutschema.Version{Main: status.Current, Yingce: status.YingceCurrent}
	plan, _, err := rollingPlanFor(db, from, from)
	return plan, err
}

func rollingPlanFor(db *gorm.DB, from, applied rolloutschema.Version) (rolloutschema.Plan, string, error) {
	ledger, err := schemaMigrationLedger(db)
	if err != nil {
		return rolloutschema.Plan{}, "", err
	}
	main, err := migrationsForDatabase(db)
	if err != nil {
		return rolloutschema.Plan{}, "", err
	}
	plan := rolloutschema.Plan{From: from, To: rolloutschema.Version{Main: CurrentSchemaVersion, Yingce: int64(len(yingceSchemaMigrations))}}
	if plan.Main, err = rollingMigrationSuffix(db, ledger, main, from.Main, applied.Main); err != nil {
		return rolloutschema.Plan{}, "", err
	}
	if plan.Yingce, err = rollingMigrationSuffix(db, "yingce_schema_migrations", yingceSchemaMigrations, from.Yingce, applied.Yingce); err != nil {
		return rolloutschema.Plan{}, "", err
	}
	return plan, ledger, plan.Validate()
}

func rollingMigrationSuffix(db *gorm.DB, table string, wanted []migration, from, applied int64) ([]rolloutschema.Migration, error) {
	var records []schemaMigration
	if err := db.Table(table).Order("version").Find(&records).Error; err != nil {
		return nil, err
	}
	if len(records) == 0 || records[len(records)-1].Version != applied {
		return nil, fmt.Errorf("%s 的现有版本不匹配 %d", table, applied)
	}
	pending := make([]rolloutschema.Migration, 0)
	checked := 0
	for _, item := range wanted {
		if item.version <= applied {
			if checked >= len(records) || records[checked].Version != item.version {
				return nil, fmt.Errorf("%s 的迁移账本在版本 %d 不匹配", table, item.version)
			}
			if err := validateMigrationRecord(records[checked], item); err != nil {
				return nil, err
			}
			checked++
		}
		if item.version > from {
			pending = append(pending, rolloutschema.Migration{Version: item.version, Name: item.name, Checksum: item.checksum})
		}
	}
	if checked != len(records) {
		return nil, fmt.Errorf("%s 有未知迁移记录", table)
	}
	return pending, nil
}

// ApplyRollingMigration runs the ordinary migration in a transaction that
// rejects changes to the schema and business data visible to the old slot.
func ApplyRollingMigration(db *gorm.DB, expected rolloutschema.Plan) error {
	return rollingMigrationTransaction(db, expected, func(tx *gorm.DB) error {
		before, ledger, err := rollingPlanFor(tx, expected.From, expected.From)
		if err != nil {
			return err
		}
		if !reflect.DeepEqual(before, expected) {
			return errors.New("在线迁移计划已经变化")
		}
		catalog, err := readRollingCatalog(tx)
		if err != nil {
			return err
		}
		var schema string
		if err := tx.Raw("SELECT current_schema()").Scan(&schema).Error; err != nil {
			return err
		}
		ledgerLimits := map[string]int64{ledger: expected.From.Main, "yingce_schema_migrations": expected.From.Yingce}
		data, err := fingerprintRollingTables(tx, catalog.tables, schema, ledgerLimits)
		if err != nil {
			return err
		}
		// 137 已引入资源对象，147 只补绑定。先在无触发器的临时副本上计算
		// 允许的完整行指纹，真实迁移仍须逐表比对，不能跳过任何旧列或旧表。
		if expected.From.Main >= 137 && slices.Contains(expected.Main, rolloutschema.Migration{
			Version: 147, Name: "resource_objects_backfill", Checksum: "sha256:resource-objects-backfill-v133",
		}) {
			stamp := tx.NowFunc()
			tx = tx.Session(&gorm.Session{NowFunc: func() time.Time { return stamp }})
			if err := projectResourceBackfill(tx, catalog.tables, schema, data); err != nil {
				return err
			}
		}
		if err := MigrateSchema(tx); err != nil {
			return err
		}
		after, _, err := rollingPlanFor(tx, expected.From, expected.To)
		if err != nil {
			return err
		}
		if !reflect.DeepEqual(after, expected) {
			return errors.New("执行后的迁移账本与演练计划不符")
		}
		nextCatalog, err := readRollingCatalog(tx)
		if err != nil {
			return err
		}
		if err := catalog.verifyAdditions(nextCatalog, schema, expected); err != nil {
			return err
		}
		nextData, err := fingerprintRollingTables(tx, catalog.tables, schema, ledgerLimits)
		if err != nil {
			return err
		}
		for table, fingerprint := range data {
			if nextData[table] != fingerprint {
				return fmt.Errorf("在线迁移改变了原有业务数据：%s", table)
			}
		}
		return nil
	})
}

// RevertRollingMigration is used only before the new slot receives traffic.
// Backward-compatible structures stay in PostgreSQL. The exact suffix can be replayed.
func RevertRollingMigration(db *gorm.DB, expected rolloutschema.Plan) error {
	return rollingMigrationTransaction(db, expected, func(tx *gorm.DB) error {
		status, err := ReadSchemaStatus(tx)
		if err != nil {
			return err
		}
		current := rolloutschema.Version{Main: status.Current, Yingce: status.YingceCurrent}
		if current != expected.From && current != expected.To {
			return errors.New("恢复前的迁移账本版本不匹配")
		}
		plan, ledger, err := rollingPlanFor(tx, expected.From, current)
		if err != nil {
			return err
		}
		if !reflect.DeepEqual(plan, expected) {
			return errors.New("恢复前的迁移记录与演练不符")
		}
		if current == expected.From {
			return nil
		}
		for _, group := range []struct {
			table   string
			records []rolloutschema.Migration
		}{{ledger, plan.Main}, {"yingce_schema_migrations", plan.Yingce}} {
			for _, record := range group.records {
				row := tx.Table(group.table).Where("version = ? AND name = ? AND checksum = ?", record.Version, record.Name, record.Checksum).Delete(&schemaMigration{})
				if row.Error != nil {
					return row.Error
				}
				if row.RowsAffected != 1 {
					return fmt.Errorf("无法恢复 %s 的迁移 %d", group.table, record.Version)
				}
			}
		}
		_, _, err = rollingPlanFor(tx, expected.From, expected.From)
		return err
	})
}

func rollingMigrationTransaction(db *gorm.DB, plan rolloutschema.Plan, run func(*gorm.DB) error) error {
	if db.Dialector.Name() != "postgres" {
		return errors.New("在线迁移只支持 PostgreSQL")
	}
	if err := plan.Validate(); err != nil {
		return err
	}
	return db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("SET LOCAL lock_timeout = '3s'").Error; err != nil {
			return err
		}
		if err := tx.Exec("SELECT pg_advisory_xact_lock(?)", postgresSchemaMigrationLockID).Error; err != nil {
			return err
		}
		return run(tx)
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
}
