package database

import (
	"fmt"

	"gorm.io/gorm"
)

// 只复制当前 schema 的两个元数据表。临时表不继承触发器或外键，业务表
// 的附带改写不会被当作预期结果。固定 NowFunc 使新对象的两个时间戳可比较。
func projectResourceBackfill(tx *gorm.DB, tables []rollingTable, schema string, expected map[string]string) error {
	var copies []rollingTable
	originals := make(map[string]string)
	for _, table := range tables {
		if table.Schema != schema || (table.Name != "resources" && table.Name != "resource_objects") {
			continue
		}
		source := quoteMigrationIdentifier(schema) + "." + quoteMigrationIdentifier(table.Name)
		table.Schema, table.Name = "pg_temp", "rollout_"+table.Name
		tempName := quoteMigrationIdentifier(table.Name)
		target := quoteMigrationIdentifier(table.Schema) + "." + tempName
		if err := tx.Exec("CREATE TEMPORARY TABLE " + tempName + " (LIKE " + source + " INCLUDING INDEXES) ON COMMIT DROP").Error; err != nil {
			return fmt.Errorf("创建资源回填演练表：%w", err)
		}
		if err := tx.Exec("INSERT INTO " + target + " SELECT * FROM ONLY " + source).Error; err != nil {
			return fmt.Errorf("读取资源回填前的元数据：%w", err)
		}
		originals[target] = source
		copies = append(copies, table)
	}
	if len(copies) != 2 {
		return fmt.Errorf("在线资源回填缺少原有元数据表")
	}
	if err := backfillResourceObjects(tx, "pg_temp.rollout_resources", "pg_temp.rollout_resource_objects"); err != nil {
		return fmt.Errorf("演练资源对象绑定：%w", err)
	}
	projected, err := fingerprintRollingTables(tx, copies, "pg_temp", nil)
	if err != nil {
		return err
	}
	for target, source := range originals {
		if expected[source] == "" || projected[target] == "" {
			return fmt.Errorf("缺少资源对象绑定指纹：%s", source)
		}
		expected[source] = projected[target]
	}
	return nil
}
