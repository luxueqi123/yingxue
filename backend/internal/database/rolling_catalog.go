package database

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"

	"gorm.io/gorm"
	"infinite-canvas/backend/internal/rolloutschema"
)

type rollingObject struct {
	ID         string
	Definition string
	Restricts  int64
	References int64
}

type rollingTable struct {
	ID      int64
	Schema  string
	Name    string
	Columns []string
}

type rollingCatalog struct {
	objects map[string]rollingObject
	tables  []rollingTable
}

// Compare object identities as well as definitions so a drop and recreation
// cannot pass as an additive change. Restrictions track old write paths.
const rollingObjectsSQL = `
WITH namespaces AS (
  SELECT oid, nspname FROM pg_namespace
  WHERE nspname NOT LIKE 'pg\_%' AND nspname <> 'information_schema'
), relations AS (
  SELECT c.*, n.nspname FROM pg_class c JOIN namespaces n ON n.oid=c.relnamespace
  WHERE c.relkind IN ('r','p','v','m','f','S')
)
SELECT 'relation:' || c.oid AS id,
  jsonb_build_array(nspname, relname, relkind, relpersistence, relowner, relacl,
    relrowsecurity, relforcerowsecurity, relreplident, reloptions, relispartition,
    pg_get_expr(relpartbound,c.oid), CASE WHEN relkind IN ('v','m') THEN pg_get_viewdef(c.oid) END)::text AS definition,
  0::bigint AS restricts, 0::bigint AS references
FROM relations c
UNION ALL
SELECT 'column:' || c.oid || ':' || a.attnum,
  jsonb_build_array(a.attname, a.atttypid, a.atttypmod, a.attcollation, a.attnotnull, a.attidentity,
    a.attgenerated, a.attacl, pg_get_expr(d.adbin,d.adrelid))::text,
  CASE WHEN a.attnotnull AND d.oid IS NULL AND a.attidentity='' THEN c.oid::bigint ELSE 0 END, 0
FROM relations c JOIN pg_attribute a ON a.attrelid=c.oid
LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
WHERE a.attnum>0 AND NOT a.attisdropped
UNION ALL
SELECT 'constraint:' || con.oid, jsonb_build_array(con.conname,pg_get_constraintdef(con.oid),con.convalidated)::text,
  con.conrelid::bigint, con.confrelid::bigint
FROM pg_constraint con JOIN namespaces n ON n.oid=con.connamespace
UNION ALL
SELECT 'index:' || i.indexrelid, jsonb_build_array(pg_get_indexdef(i.indexrelid),i.indisvalid)::text,
  CASE WHEN i.indisunique OR i.indisexclusion THEN i.indrelid::bigint ELSE 0 END, 0
FROM pg_index i JOIN relations c ON c.oid=i.indrelid
UNION ALL
SELECT 'trigger:' || t.oid, jsonb_build_array(pg_get_triggerdef(t.oid),t.tgenabled,pg_get_functiondef(t.tgfoid))::text, t.tgrelid::bigint, 0
FROM pg_trigger t JOIN relations c ON c.oid=t.tgrelid WHERE NOT t.tgisinternal
UNION ALL
SELECT 'rule:' || r.oid, pg_get_ruledef(r.oid), r.ev_class::bigint, 0
FROM pg_rewrite r JOIN relations c ON c.oid=r.ev_class
UNION ALL
SELECT 'policy:' || p.oid, jsonb_build_array(p.polname,p.polcmd,p.polpermissive,p.polroles,p.polqual,p.polwithcheck)::text, p.polrelid::bigint, 0
FROM pg_policy p JOIN relations c ON c.oid=p.polrelid
UNION ALL
SELECT 'function:' || p.oid, jsonb_build_array(n.nspname,p.proname,p.proowner,p.proacl,pg_get_functiondef(p.oid))::text, 0, 0
FROM pg_proc p JOIN namespaces n ON n.oid=p.pronamespace WHERE p.prokind <> 'a'
UNION ALL
SELECT 'sequence:' || s.seqrelid, jsonb_build_array(s.seqtypid,s.seqstart,s.seqincrement,s.seqmax,s.seqmin,s.seqcache,s.seqcycle)::text, 0, 0
FROM pg_sequence s JOIN relations c ON c.oid=s.seqrelid
UNION ALL
SELECT 'type:' || t.oid, jsonb_build_array(n.nspname,t.typname,t.typtype,t.typbasetype,t.typtypmod,t.typnotnull,t.typdefault,t.typacl)::text, 0, 0
FROM pg_type t JOIN namespaces n ON n.oid=t.typnamespace
UNION ALL
SELECT 'enum:' || e.oid, jsonb_build_array(e.enumtypid,e.enumlabel,e.enumsortorder)::text, 0, 0
FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid JOIN namespaces n ON n.oid=t.typnamespace
`

func readRollingCatalog(tx *gorm.DB) (rollingCatalog, error) {
	var objects []rollingObject
	if err := tx.Raw(rollingObjectsSQL).Scan(&objects).Error; err != nil {
		return rollingCatalog{}, fmt.Errorf("读取迁移前后的 PostgreSQL 对象：%w", err)
	}
	var columns []struct {
		ID     int64
		Schema string
		Name   string
		Column string
	}
	if err := tx.Raw(`SELECT c.oid::bigint AS id, n.nspname AS schema, c.relname AS name, a.attname AS column
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
WHERE c.relkind IN ('r','m','p') AND n.nspname NOT LIKE 'pg\_%' AND n.nspname <> 'information_schema'
ORDER BY c.oid,a.attnum`).Scan(&columns).Error; err != nil {
		return rollingCatalog{}, err
	}
	catalog := rollingCatalog{objects: make(map[string]rollingObject, len(objects))}
	for _, object := range objects {
		catalog.objects[object.ID] = object
	}
	for _, column := range columns {
		if len(catalog.tables) == 0 || catalog.tables[len(catalog.tables)-1].ID != column.ID {
			catalog.tables = append(catalog.tables, rollingTable{ID: column.ID, Schema: column.Schema, Name: column.Name})
		}
		table := &catalog.tables[len(catalog.tables)-1]
		table.Columns = append(table.Columns, column.Column)
	}
	return catalog, nil
}

func (before rollingCatalog) verifyAdditions(after rollingCatalog, schema string, plan rolloutschema.Plan) error {
	contract := newRollingContract(before, after, schema, plan)
	for id, object := range before.objects {
		if after.objects[id] != object && !contract.allowsBillWidening(object, after.objects[id]) {
			return fmt.Errorf("在线迁移修改或移除了原有 PostgreSQL 对象 %s", id)
		}
	}
	oldTables := make(map[int64]string, len(before.tables))
	for _, table := range before.tables {
		oldTables[table.ID] = table.Schema + "." + table.Name
	}
	for id, object := range after.objects {
		if _, exists := before.objects[id]; exists {
			continue
		}
		for _, relation := range []int64{object.Restricts, object.References} {
			if name := oldTables[relation]; name != "" && !contract.allowsTaskIndex(object) {
				return fmt.Errorf("在线迁移给旧版使用的表 %s 增加了写入限制", name)
			}
		}
	}
	return nil
}

func fingerprintRollingTables(tx *gorm.DB, tables []rollingTable, schema string, ledgerLimits map[string]int64) (map[string]string, error) {
	result := make(map[string]string, len(tables))
	for _, table := range tables {
		name := quoteMigrationIdentifier(table.Schema) + "." + quoteMigrationIdentifier(table.Name)
		columns := make([]string, len(table.Columns))
		for i, column := range table.Columns {
			columns[i] = quoteMigrationIdentifier(column)
		}
		query := "SELECT encode(sha256(convert_to(row_to_json(existing)::text, 'UTF8')), 'hex') AS digest FROM (SELECT " + strings.Join(columns, ",") + " FROM ONLY " + name
		var args []any
		if limit, found := ledgerLimits[table.Name]; table.Schema == schema && found {
			query += " WHERE version <= ?"
			args = append(args, limit)
		}
		rows, err := tx.Raw(query+") existing ORDER BY digest", args...).Rows()
		if err != nil {
			return nil, fmt.Errorf("核对原有数据 %s：%w", name, err)
		}
		hash := sha256.New()
		for rows.Next() {
			var digest string
			if err := rows.Scan(&digest); err != nil {
				_ = rows.Close()
				return nil, err
			}
			_, _ = hash.Write([]byte(digest))
		}
		_ = rows.Close()
		if err := rows.Err(); err != nil {
			return nil, err
		}
		result[name] = hex.EncodeToString(hash.Sum(nil))
	}
	return result, nil
}

func quoteMigrationIdentifier(value string) string {
	return `"` + strings.ReplaceAll(value, `"`, `""`) + `"`
}
