import hashlib
import unittest
from unittest.mock import patch

import source_catalog as catalog


def source_clip(key, plays=None, stamp=None):
    clip = {"id": key, "title": key, "durationMs": 3000, "width": 768, "height": 1024}
    if plays is not None:
        clip["plays"] = plays
    if stamp is not None:
        clip["uploadDate"] = stamp
    for role, ext in (("cover", "webp"), ("preview", "mp4"), ("full", "mp4")):
        digest = hashlib.sha256((key + role).encode()).hexdigest()
        clip[role + "Url"] = "https://cdn.dramacanva.com/templates/demo/v2/{}-{}.{}".format(digest, role, ext)
    return clip


class CatalogTest(unittest.TestCase):
    def test_interleaves_and_deduplicates_rankings(self):
        with patch.object(catalog, "ranking", side_effect=[["a", "b", "c"], ["b", "d", "a"]]) as read:
            order, charts, period = catalog.ranked_groups()
        self.assertEqual([("hot", "week"), ("new", "all")], [call.args for call in read.call_args_list])
        self.assertEqual(["a", "b", "d", "c"], order)
        self.assertEqual({"hot": 2, "new": 1}, charts["b"])
        self.assertEqual({"hot": 1, "new": 3}, charts["a"])
        self.assertEqual("week", period)

    def test_only_empty_week_falls_back_to_all_time(self):
        with patch.object(catalog, "ranking", side_effect=[[], ["hot"], ["recent"]]) as read:
            self.assertEqual((["hot", "recent"], {"hot": {"hot": 1}, "recent": {"new": 1}}, "all"), catalog.ranked_groups())
        self.assertEqual([("hot", "week"), ("hot", "all"), ("new", "all")], [call.args for call in read.call_args_list])
        with patch.object(catalog, "ranking", side_effect=ValueError("upstream")) as read:
            with self.assertRaisesRegex(ValueError, "upstream"):
                catalog.ranked_groups()
        read.assert_called_once_with("hot", "week")

    def test_incomplete_rankings_do_not_publish(self):
        for page in ({"total": 25, "items": []}, {"total": 2, "items": [{"slug": "a"}] * 2},
                     {"total": 1, "items": [{"slug": "../a"}]}):
            with self.subTest(page=page), patch.object(catalog, "api_data", return_value=page):
                with self.assertRaises(ValueError):
                    catalog.ranking("hot", "week")
        with patch.object(catalog, "ranking", side_effect=[["a"], []]), self.assertRaises(ValueError):
            catalog.ranked_groups()

    def test_source_order_is_stable_when_plays_and_dates_are_missing(self):
        clips = [source_clip(key) for key in ("c", "a", "d", "b")]
        self.assertEqual(clips[:3], catalog.select_clips(clips))

    def test_primary_media_and_transfers_match_only_the_selected_clips(self):
        clips = [source_clip("older", 3), source_clip("winner", 70), source_clip("runner", 60),
                 source_clip("recent", 7, "2026-11-30T20:47:09.000Z")]
        detail = {"slug": "demo", "title": "Demo", "content": {}, "clips": clips, "categories": [], "slots": [],
                  "coverUrl": clips[0]["coverUrl"], "previewUrl": clips[0]["previewUrl"],
                  "prompt": {"text": "", "references": []}, "replacementChoices": [], "options": [], "plays": 140}
        with patch.object(catalog, "api_data", return_value=detail):
            template, objects = catalog.read_template("demo")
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
