import copy
import hashlib
import json
import os
import subprocess
import unittest

import publish_catalog as catalog


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def sample(slug, receipts, revision="a"):
    def media(role, ext):
        sha = digest(slug + "/" + revision + "/" + role)
        receipts[sha] = {"sha256": sha, "bytes": 123,
                         "objectKey": "creator-materials/v1/{}/{}.{}".format(sha[:2], sha, ext)}
        return sha
    cover, preview, full = media("cover", "jpg"), media("preview", "mp4"), media("full", "mp4")
    return {"key": slug, "name": "模板", "title": '标题 "原片"\n二', "categories": ["dance"],
            "origin": {}, "source": catalog.SOURCE + slug, "cover": cover, "preview": preview,
            "choices": ["person", "background"], "options": [{"id": "keep-hair"}], "slots": [],
            "prompt": {"text": ""}, "clips": [{"key": digest(slug), "name": "片段", "cover": cover,
            "preview": preview, "full": full, "width": 720, "height": 1280, "durationMs": 5000}]}


class ManifestTests(unittest.TestCase):
    def test_directory_preserves_real_zero_views_and_chart_period(self):
        receipts = {}
        template = sample("hot-one", receipts)
        template["plays"] = 0
        template["selection"] = {"charts": {"hot": 2}, "hotPeriod": "all"}
        tools, _ = catalog.catalog_rows([template], receipts)
        info = tools[0]["guide"]["videoTemplate"]
        self.assertEqual((info["plays"], info["ranks"], info["hotPeriod"]), (0, {"hot": 2}, "all"))
        self.assertEqual(info["previewUrl"], catalog.CDN + "/" + receipts[template["preview"]]["objectKey"])
        self.assertEqual(info["coverUrl"], catalog.CDN + "/" + receipts[template["cover"]]["objectKey"])

    def test_source_controls_have_native_fallbacks_and_stable_ids(self):
        receipts = {}
        v = sample("first", receipts)
        tools, resources = catalog.catalog_rows([v], receipts)
        t, = tools
        self.assertEqual(t["prompt"], catalog.FALLBACK_PROMPT)
        self.assertEqual(t["id"], catalog.native_id("video-template", "first"))
        self.assertEqual(t["preset"], catalog.native_id("video-template-preset", "first"))
        self.assertEqual(t["capability"]["inputContract"]["slots"][0]["minCount"], 1)
        self.assertEqual(t["capability"]["templateControls"]["modes"][1]["slots"][0]["key"], "source-place")
        clip, = t["guide"]["videoTemplate"]["clips"]
        self.assertEqual({r["id"] for r in resources}, {clip["resourceId"], t["cover"]})
        for k, field in (("coverUrl", "cover"), ("previewUrl", "preview"), ("videoUrl", "full")):
            self.assertEqual(clip[k], catalog.CDN + "/" + receipts[v["clips"][0][field]]["objectKey"])

    def test_publishes_more_than_three_latest_clips_with_source_order(self):
        receipts = {}
        template = sample("recent", receipts)
        template["clips"] = [
            dict(sample("recent-" + str(rank), receipts)["clips"][0], latestRank=rank)
            for rank in range(1, 6)
        ]
        tools, _ = catalog.catalog_rows([template], receipts)
        clips = tools[0]["guide"]["videoTemplate"]["clips"]
        self.assertEqual([1, 2, 3, 4, 5], [clip["latestRank"] for clip in clips])
        self.assertTrue(all("uploadDate" not in clip for clip in clips))

    def test_invalid_snapshots_fail_before_any_db_access(self):
        receipts = {}
        v = sample("first", receipts)
        for broken in ([], [v, v], [dict(v, source="http://other")], [dict(v, clips=[])],
                       [dict(v, clips=v["clips"] * 4)], [dict(v, choices=["unknown"])]):
            with self.assertRaises((ValueError, KeyError)):
                catalog.publish_catalog(broken, receipts, apply=True)
        for key in ("cover", "preview", "full"):
            sha = v["clips"][0][key]
            for change in (None, {"bytes": 0}, {"objectKey": "unsafe.jpg"}, {"sha256": "fake"}):
                invalid = copy.deepcopy(receipts)
                if change is None:
                    del invalid[sha]
                else:
                    invalid[sha].update(change)
                with self.assertRaises(ValueError):
                    catalog.publish_catalog([v], invalid, apply=True)


# All test writes go to connection-local temporary tables. The search path intentionally
# excludes public so that a missing fixture table fails instead of touching the host catalog.
SETUP = """
SET search_path=pg_temp;
CREATE TEMP TABLE system_settings(key text, value_json text);
INSERT INTO system_settings VALUES ('oss','{"enabled":true,"provider":"s3","bucket":"yingxue-canvas",
 "cdnBaseUrl":"https://img.tianyayingxue.cn","storageLocationId":"location","endpoint":"endpoint"}');
CREATE TEMP TABLE resources(id text PRIMARY KEY,user_id text,kind text,status text,provider text,
 endpoint text,bucket text,storage_setting_id text,object_key text,public_url text,mime_type text,
 size bigint,width int,height int,duration_ms bigint,created_at timestamptz,updated_at timestamptz);
CREATE TEMP TABLE workbench_tools(id text PRIMARY KEY,kind text,category_id text,name text,
 subtitle text,description text,cover_resource_id text,sort_order int,capability_json text,guide_json text,
 enabled boolean,version int,created_by text,updated_by text,created_at timestamptz,updated_at timestamptz);
CREATE TEMP TABLE workbench_presets(id text PRIMARY KEY,tool_id text,name text,summary text,prompt_template text,
 default_params_json text,sort_order int,enabled boolean,version int,created_by text,updated_by text,
 created_at timestamptz,updated_at timestamptz);
"""

STATE = """
SELECT json_build_object('tools',(SELECT count(*) FROM workbench_tools),'enabled',
 (SELECT count(*) FROM workbench_tools WHERE enabled),'resources',(SELECT count(*) FROM resources),
 'presets',(SELECT count(*) FROM workbench_presets),'versions',
 (SELECT json_object_agg(id,json_build_array(version,sort_order,updated_at)) FROM workbench_tools
  WHERE id NOT LIKE 'legacy-%'));
"""


@unittest.skipUnless(os.environ.get("CREATOR_SYNC_TEST_PSQL"), "set CREATOR_SYNC_TEST_PSQL to a JSON psql argv")
class PostgresTests(unittest.TestCase):
    def execute(self, sql, expect_ok=True):
        argv = json.loads(os.environ["CREATOR_SYNC_TEST_PSQL"])
        result = subprocess.run(argv, input=SETUP + sql, capture_output=True, encoding="utf-8", timeout=90)
        if not expect_ok:
            self.assertNotEqual(result.returncode, 0)
            return result.stderr
        self.assertEqual(result.returncode, 0, result.stderr)
        return [json.loads(s) for s in result.stdout.splitlines() if s.strip()]

    def test_initial_contraction_idempotence_rerank_new_media_admin_preservation_and_dry_run(self):
        receipts = {}
        a, b, c = [sample(k, receipts) for k in ("first", "second", "third")]
        a2 = sample("first", receipts, revision="b")
        legacy = """
        INSERT INTO workbench_tools(id,kind,guide_json,created_by,updated_by,enabled,version)
        SELECT 'legacy-'||i,'video',jsonb_build_object('videoTemplate',jsonb_build_object('slug','old-'||i,
          'sourceUrl','https://dramacanva.com/zh/ai-video-templates/old-'||i))::text,
          'system:creator-catalog','system:creator-catalog',true,1 FROM generate_series(1,182) i;
        INSERT INTO workbench_tools(id,kind,guide_json,created_by,updated_by,enabled,version)
        VALUES ('native-toolbox','image','{}','system','system',true,1),
          ('native-video','video','{}','system','system',true,1);
        UPDATE workbench_tools SET updated_by='admin' WHERE id='legacy-1';
        INSERT INTO workbench_presets(id,tool_id,created_by,updated_by) VALUES
           ('custom','legacy-2','admin','admin');
        """
        sql = lambda entries, apply=True: catalog.publication_sql(entries, receipts, apply)
        # Three previously managed templates plus 182 older ones. One admin-edited
        # tool and a template with a custom preset must survive the first contraction.
        before, first, s1, repeat, s2, changed, s3, dry, s4, restored, s5 = self.execute(
            sql([a, b, c]) + legacy + sql([a, b]) + STATE + sql([a, b]) + STATE
            + sql([b, a2]) + STATE + sql([c], False) + STATE + sql([c]) + STATE)
        self.assertEqual(before["enabled"], 3)
        self.assertEqual((first["retired"], first["preservedAdmin"], first["enabled"]), (181, 2, 2))
        self.assertEqual((s1["tools"], s1["enabled"], s1["resources"], s1["presets"]), (187, 6, 6, 4))
        self.assertEqual((repeat["changed"], repeat["presetsChanged"], repeat["resourcesAdded"], repeat["retired"]),
                         (0, 0, 0, 0))
        self.assertEqual(s1, s2)
        self.assertEqual((changed["changed"], changed["resourcesAdded"], changed["presetsChanged"]), (2, 2, 0))
        aid = catalog.native_id("video-template", "first")
        self.assertEqual(s3["versions"][aid][0:2], [2, 15001])
        self.assertEqual(s3["resources"], 8)
        self.assertEqual((dry["enabled"], dry["retired"]), (1, 2))
        self.assertEqual(s3, s4)
        self.assertEqual((restored["enabled"], restored["retired"], restored["resourcesAdded"]), (1, 2, 0))
        self.assertEqual((s5["tools"], s5["resources"], s5["presets"]), (187, 8, 4))

    def test_foreign_template_and_resource_collisions_abort(self):
        receipts = {}
        a = sample("one", receipts)
        statement = catalog.publication_sql([a], receipts, True)
        for sabotage, error in (("UPDATE workbench_tools SET created_by='other';", "catalog identity"),
                                ("UPDATE resources SET size=1;", "catalog media conflicts")):
            self.assertIn(error, self.execute(statement + sabotage + statement, expect_ok=False))


if __name__ == "__main__":
    unittest.main()
