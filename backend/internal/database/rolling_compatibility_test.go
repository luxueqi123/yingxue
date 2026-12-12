package database

import (
	"encoding/json"
	"strings"
	"testing"

	"infinite-canvas/backend/internal/rolloutschema"
)

func TestRollingContractMatchesOnlyReviewedChanges(t *testing.T) {
	bill := rolloutschema.Migration{Version: 140, Name: "payment_reconciliation_bill_import", Checksum: "sha256:payment-reconciliation-bill-import-v125"}
	task := rolloutschema.Migration{Version: 139, Name: "task_resource_references", Checksum: "sha256:task-resource-references-v124"}
	oldColumn := rollingObject{ID: "column:10:5", Definition: `["merchant_order_no","1043",36,"100",false,"","",null,null]`}
	newColumn := rollingObject{ID: oldColumn.ID, Definition: `["merchant_order_no","25",-1,"100",false,"","",null,null]`}
	index := rollingObject{ID: "index:20", Definition: `["CREATE INDEX idx_payment_reconciliation_items_merchant_order_no ON public.payment_reconciliation_items USING btree (merchant_order_no)", true]`}
	fk := rollingObject{ID: "constraint:30", Restricts: 12, References: 11, Definition: `["fk_tasks_resource_references","FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE",true]`}
	trigger := rollingObject{ID: "trigger:31", Restricts: 11, Definition: `["CREATE TRIGGER invalidate_task_resource_index BEFORE UPDATE OF input_json, result_json ON public.tasks FOR EACH ROW WHEN (((old.input_json IS DISTINCT FROM new.input_json) OR (old.result_json IS DISTINCT FROM new.result_json))) EXECUTE FUNCTION invalidate_task_resource_index()","O","CREATE OR REPLACE FUNCTION public.invalidate_task_resource_index() RETURNS trigger LANGUAGE plpgsql AS $function$ BEGIN NEW.resource_references_indexed := false; RETURN NEW; END; $function$"]`}
	tables := []rollingTable{{ID: 10, Schema: "public", Name: "payment_reconciliation_items"}, {ID: 11, Schema: "public", Name: "tasks"}}
	before := rollingCatalog{objects: map[string]rollingObject{index.ID: index, oldColumn.ID: oldColumn}, tables: tables}
	after := rollingCatalog{objects: map[string]rollingObject{newColumn.ID: newColumn, fk.ID: fk, trigger.ID: trigger}, tables: append(tables, rollingTable{ID: 12, Schema: "public", Name: "task_resource_references"})}
	plan := rolloutschema.Plan{Main: []rolloutschema.Migration{task, bill}}
	if err := before.verifyAdditions(after, "public", plan); err != nil {
		t.Fatal(err)
	}
	if err := before.verifyAdditions(after, "another", plan); err == nil {
		t.Fatal("accepted a different schema")
	}
	bill.Checksum = "different"
	if err := before.verifyAdditions(after, "public", rolloutschema.Plan{Main: []rolloutschema.Migration{task, bill}}); err == nil {
		t.Fatal("accepted a different migration")
	}
	for _, test := range []struct {
		obj          rollingObject
		old, changed string
	}{
		{newColumn, `"25"`, `"23"`},
		{newColumn, `"100"`, `"101"`},
		{newColumn, "false", "true"},
		{oldColumn, ",36,", ",37,"},
		{index, "merchant_order_no)", "id)"},
		{index, "CREATE INDEX", "CREATE UNIQUE INDEX"},
		{fk, "ON DELETE CASCADE", "ON DELETE RESTRICT"},
		{trigger, "RETURN NEW", "RETURN NULL"},
		{trigger, "NEW.resource_references_indexed", "NEW.agent_execution_ready"},
		{trigger, `"O"`, `"D"`},
		{trigger, "BEFORE UPDATE", "BEFORE INSERT"},
	} {
		obj := test.obj
		obj.Definition = strings.Replace(obj.Definition, test.old, test.changed, 1)
		if !json.Valid([]byte(obj.Definition)) || obj == test.obj {
			t.Fatal("invalid test variant")
		}
		objects := after.objects
		if test.obj == index || test.obj == oldColumn {
			objects = before.objects
		}
		objects[obj.ID] = obj
		if err := before.verifyAdditions(after, "public", plan); err == nil {
			t.Errorf("accepted %s", obj.Definition)
		}
		objects[obj.ID] = test.obj
	}
	before.objects["relation:12"] = rollingObject{ID: "relation:12"}
	after.objects["relation:12"] = before.objects["relation:12"]
	if err := before.verifyAdditions(after, "public", plan); err == nil {
		t.Fatal("accepted a foreign key on a preexisting table")
	}
}
