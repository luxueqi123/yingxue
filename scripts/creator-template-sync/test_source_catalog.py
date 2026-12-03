import hashlib
import unittest
from unittest.mock import patch

import source_catalog as catalog


def source_clip(key, plays=None, stamp=None, slug="demo"):
    clip = {"id": key, "title": key, "durationMs": 3000, "width": 768, "height": 1024}
    if plays is not None:
        clip["plays"] = plays
    if stamp is not None:
        clip["uploadDate"] = stamp
    for role, ext in (("cover", "webp"), ("preview", "mp4"), ("full", "mp4")):
        digest = hashlib.sha256((key + role).encode()).hexdigest()
        clip[role + "Url"] = "https://cdn.dramacanva.com/templates/{}/v2/{}-{}.{}".format(slug, digest, role, ext)
    return clip


def source_template(slug, clips):
    return {"slug": slug, "title": slug, "content": {}, "clips": clips, "categories": [], "slots": [],
            "coverUrl": clips[0]["coverUrl"], "previewUrl": clips[0]["previewUrl"],
            "prompt": {"text": "", "references": []}, "replacementChoices": [], "options": [], "plays": 140}


class CatalogTest(unittest.TestCase):
    def test_pages_latest_clips_and_preserves_hot_defaults(self):
        details = {
            "both": source_template("both", [
                source_clip("most-played", 50, "2026-11-01T00:00:00Z", "both"),
                source_clip("latest", 4, "2026-12-01T00:00:00Z", "both"),
            ]),
            "duplicate": source_template("duplicate", [source_clip("latest", slug="duplicate")]),
            "recent": source_template("recent", [
                source_clip("first-undated", slug="recent"),
                source_clip("second-undated", slug="recent"),
                source_clip("out-of-scope", slug="recent"),
            ]),
            "hot-only": source_template("hot-only", [source_clip("popular", slug="hot-only")]),
        }
        pages = [(["both", "duplicate"], 3, "second-page"), (["recent"], 3, None)]
        with patch.object(catalog, "hot_ranking", return_value=(["both", "hot-only"], "week")), (
            patch.object(catalog, "ranking_page", side_effect=pages)
        ) as read, patch.object(catalog, "template_detail", side_effect=details.__getitem__) as load, (
            patch.object(catalog, "LATEST_CLIP_LIMIT", 4)
        ), patch.object(catalog, "LATEST_PAGE_SIZE", 2):
            templates, _ = catalog.fetch_catalog()

        self.assertEqual([("new", "all", 2, None), ("new", "all", 2, "second-page")],
                         [call.args for call in read.call_args_list])
        self.assertEqual(1, sum(call.args == ("both",) for call in load.call_args_list))
        self.assertEqual(["both", "hot-only", "recent"], [x["key"] for x in templates])
        both, hot, recent = templates
        self.assertEqual({"hot": 1, "new": 1}, both["selection"]["charts"])
        self.assertEqual({"hot": 2}, hot["selection"]["charts"])
        self.assertEqual([("most-played", 2), ("latest", 1)],
                         [(x["key"], x["latestRank"]) for x in both["clips"]])
        self.assertEqual([("first-undated", 3), ("second-undated", 4)],
                         [(x["key"], x["latestRank"]) for x in recent["clips"]])
        self.assertTrue(all("uploadDate" not in clip for clip in recent["clips"]))

    def test_only_empty_week_falls_back_to_all_time(self):
        with patch.object(catalog, "ranking", side_effect=[[], ["hot"]]) as read:
            self.assertEqual((["hot"], "all"), catalog.hot_ranking())
        self.assertEqual([("hot", "week"), ("hot", "all")], [call.args for call in read.call_args_list])
        with patch.object(catalog, "ranking", side_effect=ValueError("upstream")) as read:
            with self.assertRaisesRegex(ValueError, "upstream"):
                catalog.hot_ranking()
        read.assert_called_once_with("hot", "week")

    def test_incomplete_rankings_do_not_publish(self):
        for page in ({"total": 25, "items": []}, {"total": 2, "items": [{"slug": "a"}] * 2},
                     {"total": 1, "items": [{"slug": "../a"}]}):
            with self.subTest(page=page), patch.object(catalog, "api_data", return_value=page):
                with self.assertRaises(ValueError):
                    catalog.ranking("hot", "week")
        with patch.object(catalog, "ranking", side_effect=[[], []]), self.assertRaises(ValueError):
            catalog.hot_ranking()
        with patch.object(catalog, "hot_ranking", return_value=(["demo"], "week")), (
            patch.object(catalog, "ranking_page", return_value=([], 0, None))
        ), self.assertRaisesRegex(ValueError, "only 0 distinct clips"):
            catalog.fetch_catalog()

    def test_source_order_is_stable_when_plays_and_dates_are_missing(self):
        clips = [source_clip(key) for key in ("c", "a", "d", "b")]
        self.assertEqual(clips[:3], catalog.select_clips(clips))

    def test_primary_media_and_transfers_match_only_the_selected_clips(self):
        clips = [source_clip("older", 3), source_clip("winner", 70), source_clip("runner", 60),
                 source_clip("recent", 7, "2026-11-30T20:47:09.000Z")]
        detail = source_template("demo", clips)
        template, objects = catalog.read_template("demo", detail, catalog.select_clips(clips))
        self.assertEqual(["winner", "recent", "runner"], [row["key"] for row in template["clips"]])
        self.assertEqual(catalog.media_object("demo", "cover", detail["coverUrl"])["sha256"], template["cover"])
        self.assertNotEqual(template["clips"][0]["cover"], template["cover"])
        selected_urls = {clip[role + "Url"] for clip in clips[1:] for role in ("cover", "preview", "full")}
        self.assertEqual(selected_urls | {detail["coverUrl"], detail["previewUrl"]}, {obj["source"] for obj in objects})

    def test_media_must_match_approved_origin_template_role_and_format(self):
        url = source_clip("a")["coverUrl"]
        for invalid in (url.replace("cdn.dramacanva.com", "example.com"), url.replace("/demo/", "/other/"),
                        url.replace("-cover.", "-full."), url.replace(".webp", ".mp4"), url + "?signature=ignored"):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                catalog.media_object("demo", "cover", invalid)


if __name__ == "__main__":
    unittest.main()
