package database

import (
	"encoding/json"
	"fmt"
	"reflect"
	"slices"
	"strings"

	"infinite-canvas/backend/internal/rolloutschema"
)

// The only non-additive changes in 136 -> 141 are these two reviewed contracts.
// Each is bound to its pending ledger entry, schema, table identity and exact
// before/after definitions. Original rows are still fingerprinted independently.
type rollingContract struct {
	schema             string
	bills, tasks, refs int64
}

func newRollingContract(before, after rollingCatalog, schema string, plan rolloutschema.Plan) rollingContract {
	c := rollingContract{schema: schema}
	billImport := slices.Contains(plan.Main, rolloutschema.Migration{
		Version: 140, Name: "payment_reconciliation_bill_import", Checksum: "sha256:payment-reconciliation-bill-import-v125",
	})
	taskIndex := slices.Contains(plan.Main, rolloutschema.Migration{
		Version: 139, Name: "task_resource_references", Checksum: "sha256:task-resource-references-v124",
	})
	for _, table := range before.tables {
		if table.Schema != schema {
			continue
		}
		if billImport && table.Name == "payment_reconciliation_items" {
			c.bills = table.ID
		}
		if taskIndex && table.Name == "tasks" && !slices.Contains(table.Columns, "resource_references_indexed") {
			c.tasks = table.ID
		}
	}
	for _, table := range after.tables {
		if table.Schema == schema && table.Name == "task_resource_references" {
			if _, exists := before.objects[fmt.Sprintf("relation:%d", table.ID)]; !exists {
				c.refs = table.ID
			}
		}
	}
	return c
}

func (c rollingContract) allowsBillWidening(old, next rollingObject) bool {
	if c.bills == 0 || old.Restricts != 0 || old.References != 0 {
		return false
	}
	var def []any
	if json.Unmarshal([]byte(old.Definition), &def) != nil {
		return false
	}
	// Only these two pre-existing, non-unique, single-column btrees can go.
	if strings.HasPrefix(old.ID, "index:") && next == (rollingObject{}) && len(def) == 2 && def[1] == true {
		for _, field := range []string{"merchant_order_no", "provider_trade_no"} {
			if def[0] == fmt.Sprintf("CREATE INDEX idx_payment_reconciliation_items_%[1]s ON %[2]s.payment_reconciliation_items USING btree (%[1]s)", field, c.schema) {
				return true
			}
		}
		return false
	}
	if !strings.HasPrefix(old.ID, fmt.Sprintf("column:%d:", c.bills)) || next.ID != old.ID || next.Restricts != 0 || next.References != 0 || len(def) != 9 {
		return false
	}
	// pg_attribute encodes varchar(n) as type 1043, typmod n+4. The text
	// replacement (25) must retain collation, nullability, defaults and ACL.
	field, ok := def[0].(string)
	size, known := map[string]int{"merchant_order_no": 32, "provider_trade_no": 96, "currency": 8}[field]
	if !ok || !known || def[1] != "1043" || def[2] != float64(size+4) {
		return false
	}
	def[1], def[2] = "25", float64(-1)
	var actual []any
	return json.Unmarshal([]byte(next.Definition), &actual) == nil && reflect.DeepEqual(actual, def)
}

func (c rollingContract) allowsTaskIndex(object rollingObject) bool {
	if c.tasks == 0 || c.refs == 0 {
		return false
	}
	var def []any
	if json.Unmarshal([]byte(object.Definition), &def) != nil || len(def) != 3 {
		return false
	}
	// The child table is new. Removing an old task cannot be blocked by its index.
	if strings.HasPrefix(object.ID, "constraint:") && object.Restricts == c.refs && object.References == c.tasks {
		return def[0] == "fk_tasks_resource_references" && def[1] == "FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE" && def[2] == true
	}
	if !strings.HasPrefix(object.ID, "trigger:") || object.Restricts != c.tasks || object.References != 0 || def[1] != "O" {
		return false
	}
	// Validate the bound function too. A trigger with the right name alone
	// could reject an old writer or change a pre-existing field.
	trigger := "CREATE TRIGGER invalidate_task_resource_index BEFORE UPDATE OF input_json, result_json ON " + c.schema + ".tasks FOR EACH ROW WHEN (((old.input_json IS DISTINCT FROM new.input_json) OR (old.result_json IS DISTINCT FROM new.result_json))) EXECUTE FUNCTION invalidate_task_resource_index()"
	function := "CREATE OR REPLACE FUNCTION " + c.schema + ".invalidate_task_resource_index() RETURNS trigger LANGUAGE plpgsql AS $function$ BEGIN NEW.resource_references_indexed := false; RETURN NEW; END; $function$"
	body, ok := def[2].(string)
	return ok && def[0] == trigger && strings.Join(strings.Fields(body), " ") == function
}
