"""Atomically publish a complete, bounded source ranking into the native workbench."""

import csv
import io
import json
import os
import re
import subprocess
import uuid

from source_catalog import MAX_CATALOG_CLIPS, MAX_CATALOG_GROUPS


CDN = "https://img.tianyayingxue.cn"
SOURCE = "https://dramacanva.com/zh/ai-video-templates/"
OWNER = "system:creator-catalog"
MIMES = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp",
         "mp4": "video/mp4", "webm": "video/webm"}
FALLBACK_PROMPT = "沿用所选参考片的动作、镜头顺序和节奏，按上传的照片与所选替换方式制作同款。"
MODES = {
    "person": "Use the uploaded person photos in slot order for the subjects. Keep the scene from the reference clip.",
    "pet": "Replace the featured animals with the pets in the uploaded photos. Preserve the motion and setting of the reference clip.",
    "background": "Replace only the background with the place in the uploaded photo. Keep the original performers and their appearance, even if the base description suggests recasting them.",
    "person_background": "Replace the performers using their photos in order. Use the final uploaded image for the background.",
    "product": "Replace the featured product with the item in the uploaded photo. Preserve its shape and markings and the original shot timing.",
}
OPTIONS = {
    "outfit-mine": "Use the clothing in the uploaded subject photo.",
    "outfit-video": "Use the clothing from the reference clip.",
    "keep-hair": "Keep the hairstyle and hair colour from the uploaded subject photo.",
    "keep-background-light": "Match the lighting of the reference setting.",
}


def native_id(namespace, key):
    return str(uuid.uuid5(uuid.NAMESPACE_URL, "yingxue/" + namespace + "/" + key))


def required_text(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("missing catalog text")
    return value


def positive(value):
    if type(value) is not int or value <= 0:
        raise ValueError("invalid media size, dimensions or duration")
    return value


def verified_object(receipts, digest, kind):
    if not isinstance(digest, str) or not re.fullmatch("[a-f0-9]{64}", digest):
        raise ValueError("invalid media digest")
    receipt = receipts.get(digest)
    if not receipt or receipt.get("sha256") != digest:
        raise ValueError("missing verified receipt for " + digest)
    key = receipt["objectKey"]
    ext = key.rsplit(".", 1)[-1]
    if (key != "creator-materials/v1/{}/{}.{}".format(digest[:2], digest, ext)
            or MIMES.get(ext, "").split("/")[0] != kind):
        raise ValueError("unexpected media type or object key for " + digest)
    return {"id": native_id("published-media", digest), "key": key, "kind": kind,
            "mime": MIMES[ext], "bytes": positive(receipt["bytes"])}


def capability_for(item):
    slots = []
    # The source upload control defaults to a single photo when no slots are declared.
    for index, source_slot in enumerate(item["slots"] or [{"name": "image1", "required": True}], 1):
        label = source_slot.get("name") or str(index)
        if label.lower() in ("image" + str(index), "photo" + str(index)):
            label = "参考图 " + str(index)
        required = source_slot["required"]
        if type(required) is not bool:
            raise ValueError("invalid slot required flag")
        slots.append({"key": "source-" + str(source_slot.get("index", index)), "name": label,
                      "mediaTypes": ["image"], "resourceKind": "asset", "required": required,
                      "minCount": int(required), "maxCount": 1})
    place = {"key": "source-place", "name": "背景参考图", "mediaTypes": ["image"],
             "resourceKind": "asset", "required": True, "minCount": 1, "maxCount": 1}
    choices = item["choices"]
    if not choices or len(set(choices)) != len(choices) or len({s["key"] for s in slots}) != len(slots):
        raise ValueError("missing or duplicate template controls")
    modes = []
    for mode in choices:
        inputs = [place] if mode == "background" else slots + [place] if mode == "person_background" else slots
        modes.append({"id": mode, "slots": inputs, "instruction": MODES[mode]})
    options = [{"id": o["id"], "group": o.get("group", ""), "instruction": OPTIONS[o["id"]]}
               for o in item["options"]]
    if len({o["id"] for o in options}) != len(options):
        raise ValueError("duplicate template options")
    return {"supportedModes": ["video"], "surfaces": ["video-templates"],
            "inputContract": {"promptRequired": True, "slots": slots},
            "templateControls": {"modes": modes, "options": options}}


def catalog_rows(templates, receipts):
    if not 1 <= len(templates) <= MAX_CATALOG_GROUPS:
        raise ValueError("selected template group count out of range")
    if not 1 <= sum(len(item["clips"]) for item in templates) <= MAX_CATALOG_CLIPS:
        raise ValueError("selected clip count out of range")
    media = {}
    tools = {}
    for index, item in enumerate(templates):
        slug = item["key"]
        if (not re.fullmatch("[a-z0-9]+(?:-[a-z0-9]+)*", slug) or slug in tools
                or item["source"] != SOURCE + slug):
            raise ValueError("invalid or duplicate template source: " + slug)
        name = required_text(item["name"])
        title = required_text(item.get("title") or name)
        if len(title) > 120 or not item["clips"]:
            raise ValueError("invalid title or clip count for " + slug)
        cover = verified_object(receipts, item["cover"], "image")
        directory_preview = verified_object(receipts, item["preview"], "video")
        media[cover["id"]] = dict(cover, width=0, height=0, duration=0)
        clips = []
        seen = set()
        for clip in item["clips"]:
            clip_id = required_text(clip["key"])
            if clip_id in seen:
                raise ValueError("duplicate clip in " + slug)
            seen.add(clip_id)
            full = verified_object(receipts, clip["full"], "video")
            image = verified_object(receipts, clip["cover"], "image")
            preview = verified_object(receipts, clip["preview"], "video")
            width, height, duration = (positive(clip[k]) for k in ("width", "height", "durationMs"))
            resource = dict(full, width=width, height=height, duration=duration)
            if media.setdefault(full["id"], resource) != resource:
                raise ValueError("conflicting metadata for video " + clip["full"])
            clips.append({"id": clip_id, "name": required_text(clip["name"]), "resourceId": full["id"],
                          "coverUrl": CDN + "/" + image["key"], "previewUrl": CDN + "/" + preview["key"],
                          "videoUrl": CDN + "/" + full["key"], "durationMs": duration,
                          "width": width, "height": height,
                          **{field: clip[field] for field in ("uploadDate", "latestRank") if field in clip}})
        origin = item["origin"]
        info = {"slug": slug, "title": name, "categories": item["categories"], "clips": clips,
                "coverUrl": CDN + "/" + cover["key"], "previewUrl": CDN + "/" + directory_preview["key"],
                "guides": item.get("guides", {}),
                "creator": origin.get("creator", ""), "originUrl": origin.get("url", ""),
                "sound": origin.get("sound", ""), "soundUrl": origin.get("soundUrl", ""),
                "sourceUrl": item["source"]}
        if "selection" in item:
            info["ranks"] = item["selection"]["charts"]
            info["hotPeriod"] = item["selection"]["hotPeriod"]
        plays = item.get("plays")
        if plays is not None:
            if type(plays) is not int or plays < 0:
                raise ValueError("invalid published play count for " + slug)
            info["plays"] = plays
        if item.get("likes") is not None:
            if type(item["likes"]) is not int or item["likes"] < 0:
                raise ValueError("invalid published like count for " + slug)
            info["likes"] = item["likes"]
        for field in ("publishedAt", "heatStage"):
            if item.get(field):
                info[field] = item[field]
        prompt = item["prompt"]["text"]
        if not isinstance(prompt, str):
            raise ValueError("invalid source prompt for " + slug)
        tools[slug] = {"id": native_id("video-template", slug), "name": title,
                       "cover": cover["id"], "sort": 15000 + index, "slug": slug,
                       "capability": capability_for(item),
                       "guide": {"resultExample": {"videoResourceId": clips[0]["resourceId"]},
                                 "videoTemplate": info},
                       "preset": native_id("video-template-preset", slug), "presetName": name[:120],
                       "prompt": prompt if prompt.strip() else FALLBACK_PROMPT}
    return list(tools.values()), list(media.values())


def stage(name, rows):
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n", quoting=csv.QUOTE_ALL)
    for row in rows:
        writer.writerow([json.dumps(row, ensure_ascii=False, separators=(",", ":"), allow_nan=False)])
    return ("CREATE TEMP TABLE " + name + "(v jsonb NOT NULL) ON COMMIT DROP;\n"
            "COPY " + name + "(v) FROM STDIN WITH (FORMAT CSV);\n" + buf.getvalue() + "\\.\n")


SQL = """
CREATE TEMP TABLE catalog_store ON COMMIT DROP AS
SELECT value_json::jsonb AS v FROM system_settings WHERE key='oss';
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM catalog_store WHERE v->>'enabled'='true' AND v->>'provider'='s3'
       AND v->>'bucket'='yingxue-canvas' AND v->>'cdnBaseUrl'='https://img.tianyayingxue.cn'
       AND coalesce(v->>'storageLocationId','')<>'' AND coalesce(v->>'endpoint','')<>'')
 THEN RAISE EXCEPTION 'unexpected platform object storage'; END IF;
END $$;

LOCK TABLE workbench_tools, workbench_presets IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE managed ON COMMIT DROP AS
SELECT t.id, (t.updated_by IS DISTINCT FROM 'system:creator-catalog'
  OR EXISTS(SELECT FROM workbench_presets p WHERE p.tool_id=t.id AND
     (p.updated_by IS DISTINCT FROM 'system:creator-catalog' OR p.created_by IS DISTINCT FROM 'system:creator-catalog'))
 ) AS protected
FROM workbench_tools t WHERE t.created_by='system:creator-catalog' AND t.kind='video'
 AND (t.guide_json::jsonb#>>'{videoTemplate,sourceUrl}')
     = 'https://dramacanva.com/zh/ai-video-templates/' || (t.guide_json::jsonb#>>'{videoTemplate,slug}');
DO $$ BEGIN
 IF EXISTS(SELECT FROM incoming x JOIN workbench_tools t ON t.id=x.v->>'id'
    LEFT JOIN managed m ON m.id=t.id WHERE m.id IS NULL OR
        t.guide_json::jsonb#>>'{videoTemplate,slug}' IS DISTINCT FROM x.v->>'slug')
 OR EXISTS(SELECT FROM incoming x JOIN workbench_presets p ON p.id=x.v->>'preset'
    WHERE p.tool_id IS DISTINCT FROM x.v->>'id' OR p.created_by IS DISTINCT FROM 'system:creator-catalog')
 THEN RAISE EXCEPTION 'catalog identity is already in use'; END IF;
END $$;
CREATE TEMP TABLE changes(operation text) ON COMMIT DROP;
WITH added AS (
 INSERT INTO resources(id,user_id,kind,status,provider,endpoint,bucket,storage_setting_id,object_key,public_url,
  mime_type,size,width,height,duration_ms,created_at,updated_at)
 SELECT m.v->>'id','system:creator-catalog',m.v->>'kind','ready','s3',s.v->>'endpoint',s.v->>'bucket',
  s.v->>'storageLocationId',m.v->>'key',(s.v->>'cdnBaseUrl')||'/'||(m.v->>'key'),m.v->>'mime',
  (m.v->>'bytes')::bigint,(m.v->>'width')::int,(m.v->>'height')::int,(m.v->>'duration')::bigint,now(),now()
 FROM incoming_media m CROSS JOIN catalog_store s ON CONFLICT(id) DO NOTHING RETURNING id)
INSERT INTO changes SELECT 'media' FROM added;
DO $$ BEGIN
 IF EXISTS(SELECT FROM incoming_media m JOIN resources r ON r.id=m.v->>'id' CROSS JOIN catalog_store s
    WHERE (r.user_id,r.kind,r.status,r.provider,r.bucket,r.storage_setting_id,r.object_key,r.mime_type,r.size,r.public_url)
      IS DISTINCT FROM ('system:creator-catalog',m.v->>'kind','ready','s3',s.v->>'bucket',s.v->>'storageLocationId',
        m.v->>'key',m.v->>'mime',(m.v->>'bytes')::bigint,(s.v->>'cdnBaseUrl')||'/'||(m.v->>'key')))
 THEN RAISE EXCEPTION 'catalog media conflicts with an existing resource'; END IF;
END $$;
WITH updated AS (
 INSERT INTO workbench_tools AS t(id,kind,category_id,name,subtitle,description,cover_resource_id,sort_order,
  capability_json,guide_json,enabled,version,created_by,updated_by,created_at,updated_at)
 SELECT v->>'id','video','short-video',v->>'name','','',v->>'cover',(v->>'sort')::int,
  v->>'capability',v->>'guide',true,1,'system:creator-catalog','system:creator-catalog',now(),now()
 FROM incoming x WHERE NOT EXISTS(SELECT FROM managed m WHERE m.id=x.v->>'id' AND m.protected)
 ON CONFLICT(id) DO UPDATE SET name=excluded.name,cover_resource_id=excluded.cover_resource_id,
  sort_order=excluded.sort_order,capability_json=excluded.capability_json,guide_json=excluded.guide_json,
  enabled=true,version=t.version+1,updated_at=now()
 WHERE (t.name,t.cover_resource_id,t.sort_order,t.capability_json::jsonb,t.guide_json::jsonb,t.enabled)
  IS DISTINCT FROM (excluded.name,excluded.cover_resource_id,excluded.sort_order,excluded.capability_json::jsonb,
                    excluded.guide_json::jsonb,true)
 RETURNING id)
INSERT INTO changes SELECT 'template' FROM updated;
WITH updated AS (
 INSERT INTO workbench_presets AS p(id,tool_id,name,summary,prompt_template,default_params_json,sort_order,
  enabled,version,created_by,updated_by,created_at,updated_at)
 SELECT v->>'preset',v->>'id',v->>'presetName','',v->>'prompt','{}',0,true,1,
  'system:creator-catalog','system:creator-catalog',now(),now()
 FROM incoming x WHERE NOT EXISTS(SELECT FROM managed m WHERE m.id=x.v->>'id' AND m.protected)
 ON CONFLICT(id) DO UPDATE SET name=excluded.name,prompt_template=excluded.prompt_template,enabled=true,
  version=p.version+1,updated_at=now()
 WHERE (p.name,p.prompt_template,p.enabled) IS DISTINCT FROM (excluded.name,excluded.prompt_template,true)
 RETURNING id)
INSERT INTO changes SELECT 'preset' FROM updated;
WITH retired AS (
 UPDATE workbench_tools t SET enabled=false,version=t.version+1,updated_at=now() FROM managed m
 WHERE t.id=m.id AND NOT m.protected AND t.enabled AND NOT EXISTS(SELECT FROM incoming x WHERE x.v->>'id'=t.id)
 RETURNING t.id)
INSERT INTO changes SELECT 'retired' FROM retired;
SELECT json_build_object(
 'enabled',(SELECT count(*) FROM incoming x JOIN workbench_tools t ON t.id=x.v->>'id' WHERE t.enabled),
 'clips',(SELECT sum(jsonb_array_length(v#>'{guide,videoTemplate,clips}')) FROM incoming),
 'changed',(SELECT count(*) FROM changes WHERE operation='template'),
 'presetsChanged',(SELECT count(*) FROM changes WHERE operation='preset'),
 'retired',(SELECT count(*) FROM changes WHERE operation='retired'),
 'resourcesAdded',(SELECT count(*) FROM changes WHERE operation='media'),
 'preservedAdmin',(SELECT count(*) FROM managed WHERE protected));
"""


def publication_sql(templates, receipts, apply):
    tools, media = catalog_rows(templates, receipts)
    return ("BEGIN;\nSET LOCAL lock_timeout='8s';\n" + stage("incoming", tools)
            + stage("incoming_media", media) + SQL + ("COMMIT;\n" if apply else "ROLLBACK;\n"))


def publish_catalog(templates, receipts, *, apply=False):
    sql = publication_sql(templates, receipts, apply)
    container = os.environ.get("CREATOR_SYNC_POSTGRES_CONTAINER", "open-ai-canvas-postgres-1")
    command = ["docker", "exec", "-i", container, "sh", "-c",
               'exec psql -X -Aqt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"']
    result = subprocess.run(command, input=sql, capture_output=True, encoding="utf-8", timeout=120)
    if result.returncode:
        raise RuntimeError("catalog transaction failed: " + result.stderr.split("CONTEXT:")[0].strip()[:600])
    summary = json.loads(result.stdout.strip())
    summary["applied"] = apply
    return summary
