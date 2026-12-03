"""Select recently popular and newly published templates from the authorized catalog."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from itertools import zip_longest
import json
from pathlib import Path
import re
import tempfile
from urllib.parse import urlsplit

import requests


SITE = "https://dramacanva.com"
API = SITE + "/api/ai-video-templates"
LOCALE = "zh-CN"
RANK_LIMIT = 12
CLIP_LIMIT = 3
LATEST_CLIP_LIMIT = 200
LATEST_PAGE_SIZE = 20
MAX_CATALOG_GROUPS = RANK_LIMIT + LATEST_CLIP_LIMIT
MAX_CATALOG_CLIPS = RANK_LIMIT * CLIP_LIMIT + LATEST_CLIP_LIMIT
CLIP_MEDIA_ROLES = ("cover", "preview", "full")
DIRECTORY_MEDIA_ROLES = ("cover", "preview")
SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
MEDIA_PATH = re.compile(
    r"/templates/([a-z0-9-]+)/v[1-9][0-9]*/([0-9a-f]{64})-(cover|preview|full)\.(webp|jpg|png|mp4|webm)"
)


def api_data(url, params):
    with requests.get(url, params=params, timeout=(8, 35), allow_redirects=False) as response:
        if response.status_code != 200:
            raise ValueError("catalog returned HTTP {} for {}".format(response.status_code, url))
        envelope = response.json()
    if envelope.get("code") != 0 or not isinstance(envelope.get("data"), dict):
        raise ValueError("invalid catalog response for " + url)
    return envelope["data"]


def ranking_page(sort, period, limit, cursor=None):
    params = {"sort": sort, "period": period, "locale": LOCALE, "limit": limit}
    if cursor:
        params["cursor"] = cursor
    page = api_data(API, params)
    total = page.get("total")
    items = page.get("items")
    if type(total) is not int or total < 0 or not isinstance(items, list) or len(items) > min(limit, total):
        raise ValueError("incomplete {} {} ranking".format(sort, period))
    slugs = [row["slug"] for row in items]
    if any(not isinstance(slug, str) or not SLUG.fullmatch(slug) for slug in slugs) or len(set(slugs)) != len(slugs):
        raise ValueError("invalid template identities in {} {} ranking".format(sort, period))
    next_cursor = page.get("nextCursor")
    if next_cursor is not None and not isinstance(next_cursor, str):
        raise ValueError("invalid cursor in {} {} ranking".format(sort, period))
    return slugs, total, next_cursor


def ranking(sort, period):
    slugs, total, _ = ranking_page(sort, period, RANK_LIMIT)
    if len(slugs) != min(RANK_LIMIT, total):
        raise ValueError("incomplete {} {} ranking".format(sort, period))
    return slugs


def hot_ranking():
    hot_period = "week"
    hot = ranking("hot", hot_period)
    if not hot:
        # The source can report total=0 for a quiet week even while its all-time chart is active.
        hot_period = "all"
        hot = ranking("hot", hot_period)
    if not hot:
        raise ValueError("cannot refresh catalog without the hot ranking")
    return hot, hot_period


def chronological_clips(clips):
    if not isinstance(clips, list) or not clips:
        raise ValueError("published template has no clips")
    ids = [clip["id"] for clip in clips]
    if any(not isinstance(key, str) or not key.strip() for key in ids) or len(set(ids)) != len(ids):
        raise ValueError("invalid or duplicate clip identity")

    def publication_time(clip):
        if not clip.get("uploadDate"):
            return datetime.min.replace(tzinfo=timezone.utc)
        stamp = datetime.fromisoformat(clip["uploadDate"].replace("Z", "+00:00"))
        return stamp if stamp.tzinfo else stamp.replace(tzinfo=timezone.utc)

    return sorted(clips, key=publication_time, reverse=True)


def select_clips(clips):
    recent = chronological_clips(clips)
    plays = {}
    for clip in clips:
        count = clip.get("plays")
        if count is not None and (type(count) is not int or count < 0):
            raise ValueError("invalid play count for " + clip["id"])
        plays[clip["id"]] = count if count is not None else -1
    popular = sorted(clips, key=lambda clip: plays[clip["id"]], reverse=True)
    selected = [popular[0]]
    newest_other = next((clip for clip in recent if clip.get("uploadDate") and clip["id"] != selected[0]["id"]), None)
    if newest_other is not None:
        selected.append(newest_other)
    selected_ids = {clip["id"] for clip in selected}
    selected.extend(clip for clip in popular if clip["id"] not in selected_ids)
    return selected[:CLIP_LIMIT]


def media_object(slug, role, url):
    parsed = urlsplit(url)
    match = MEDIA_PATH.fullmatch(parsed.path)
    if (parsed.scheme != "https" or parsed.netloc != "cdn.dramacanva.com" or parsed.query or parsed.fragment
            or not match or match[1] != slug or match[3] != role):
        raise ValueError("invalid source media for {} {}".format(slug, role))
    extension = match[4]
    if (role == "cover") != (extension in {"webp", "jpg", "png"}):
        raise ValueError("unexpected source media type for {} {}".format(slug, role))
    return {"sha256": match[2], "extension": extension, "source": url, "role": role}


def template_detail(slug):
    detail = api_data(API + "/" + slug, {"locale": LOCALE})
    if detail.get("slug") != slug or not detail.get("title"):
        raise ValueError("template identity mismatch: " + slug)
    return detail


def latest_templates(workers):
    selected = {}
    details = {}
    digests = set()
    visited = set()
    cursor = None
    catalog_total = None
    while True:
        slugs, total, next_cursor = ranking_page("new", "all", LATEST_PAGE_SIZE, cursor)
        if catalog_total is None:
            catalog_total = total
        expected = min(LATEST_PAGE_SIZE, catalog_total - len(visited))
        if total != catalog_total or len(slugs) != expected or visited.intersection(slugs):
            raise ValueError("incomplete latest template page")
        visited.update(slugs)
        for slug, detail in zip(slugs, workers.map(template_detail, slugs)):
            details[slug] = detail
            for clip in chronological_clips(detail["clips"]):
                digest = media_object(slug, "full", clip["fullUrl"])["sha256"]
                if digest in digests:
                    continue
                digests.add(digest)
                selected.setdefault(slug, []).append(dict(clip, latestRank=len(digests)))
                if len(digests) == LATEST_CLIP_LIMIT:
                    return selected, details
        if not next_cursor or not slugs or next_cursor == cursor:
            raise ValueError("latest ranking supplied only {} distinct clips".format(len(digests)))
        cursor = next_cursor


def read_template(slug, detail, selected_clips):
    localized = detail["content"]
    posts = [entry["originalPost"] for entry in localized.values() if entry.get("originalPost")]
    original = posts[0] if posts else {}
    credit = {key: original[key] for key in ("creator", "url", "platform", "sound", "soundUrl") if original.get(key)}
    for key in ("url", "soundUrl"):
        if key in credit:
            link = urlsplit(credit[key])
            if link.scheme != "https" or not link.hostname or link.username is not None or link.password is not None:
                raise ValueError("invalid source credit link for " + slug)
    objects = []
    clips = []
    for clip in selected_clips:
        row = {"key": clip["id"], "name": clip["title"], "author": clip.get("author") or clip.get("creator") or ""}
        for field in ("uploadDate", "latestRank"):
            if clip.get(field):
                row[field] = clip[field]
        for field in ("durationMs", "width", "height"):
            if type(clip[field]) is not int or clip[field] <= 0:
                raise ValueError("missing {} for {}".format(field, slug))
            row[field] = clip[field]
        for role in CLIP_MEDIA_ROLES:
            obj = media_object(slug, role, clip[role + "Url"])
            objects.append(obj)
            row[role] = obj["sha256"]
        clips.append(row)
    # The directory artwork is selected by the publisher; it can differ from
    # the most-played clip that we select for generation.
    directory_media = {}
    for role in DIRECTORY_MEDIA_ROLES:
        obj = media_object(slug, role, detail[role + "Url"])
        directory_media[role] = obj["sha256"]
        objects.append(obj)
    template = {
        "key": slug,
        "title": detail.get("headline") or detail["title"],
        "name": detail["title"],
        "titles": {locale: entry["title"] for locale, entry in localized.items() if entry.get("title")},
        "guides": {
            locale: {"title": entry.get("title", ""), "summary": entry.get("summary", ""),
                     "sections": [
                         {"question": section["question"], "answer": section["answer"],
                          "points": section.get("points", []) if section["id"] == "tips" else []}
                         for section in entry.get("sections", [])
                         if section.get("id") in ("how", "tips", "what", "origin", "song", "variants")
                         and section.get("question") and section.get("answer")
                     ]}
            for locale, entry in localized.items() if entry.get("title")
        },
        "categories": detail["categories"],
        **directory_media,
        "clips": clips,
        "slots": detail["slots"],
        "prompt": detail["prompt"],
        "choices": detail["replacementChoices"],
        "options": detail["options"],
        "source": SITE + "/zh/ai-video-templates/" + slug,
        "plays": detail["plays"],
        "likes": detail.get("likes"),
        "heatStage": detail.get("heatStage"),
        "publishedAt": detail.get("publishedAt"),
        "origin": credit,
    }
    return template, objects


def fetch_catalog():
    hot, hot_period = hot_ranking()
    with ThreadPoolExecutor(max_workers=4) as workers:
        latest, details = latest_templates(workers)
        missing = [slug for slug in hot if slug not in details]
        details.update(zip(missing, workers.map(template_detail, missing)))
    hot_ranks = {slug: rank for rank, slug in enumerate(hot, 1)}
    new_ranks = {slug: rank for rank, slug in enumerate(latest, 1)}
    slugs = dict.fromkeys(slug for pair in zip_longest(hot, latest) for slug in pair if slug is not None)
    templates = []
    by_digest = {}
    for rank, slug in enumerate(slugs):
        detail = details[slug]
        recent_clips = {clip["id"]: clip for clip in latest.get(slug, [])}
        chosen = {}
        if slug in hot_ranks:
            for clip in select_clips(detail["clips"]):
                chosen[clip["id"]] = recent_clips.pop(clip["id"], clip)
        chosen.update(recent_clips)
        template, objects = read_template(slug, detail, chosen.values())
        charts = {chart: ranks[slug] for chart, ranks in (("hot", hot_ranks), ("new", new_ranks)) if slug in ranks}
        template["rank"] = rank
        template["selection"] = {"charts": charts, "hotPeriod": hot_period}
        templates.append(template)
        for obj in objects:
            prior = by_digest.setdefault(obj["sha256"], obj)
            if prior["extension"] != obj["extension"]:
                raise ValueError("conflicting extensions for " + obj["sha256"])
    return templates, list(by_digest.values())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, help="write templates.json and transfer.json in a new directory")
    args = parser.parse_args()
    if args.output_dir and args.output_dir.exists():
        parser.error("output directory already exists")
    templates, objects = fetch_catalog()
    if args.output_dir:
        args.output_dir.parent.mkdir(exist_ok=True, parents=True)
        with tempfile.TemporaryDirectory(dir=str(args.output_dir.parent)) as tmp:
            destination = Path(tmp) / "snapshot"
            destination.mkdir()
            for name, rows in (("templates", templates), ("transfer", objects)):
                (destination / (name + ".json")).write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
            destination.rename(args.output_dir)
    print(json.dumps({"groups": len(templates), "clips": sum(len(row["clips"]) for row in templates),
                      "latestClips": sum("latestRank" in clip for row in templates for clip in row["clips"]),
                      "objects": len(objects), "hotPeriod": templates[0]["selection"]["hotPeriod"]}))


if __name__ == "__main__":
    main()
