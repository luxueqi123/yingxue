"""Publish staged tutorial originals through the existing creator-media R2 client."""

from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import re
import sys

from media_store import BUCKET, head_size, open_store
import requests


CDN = "https://img.tianyayingxue.cn/"
OBJECT = re.compile(r"creator-guides/v1/([0-9a-f]{2})/([0-9a-f]{64})\.(jpg|png|webp|gif|mp4|webm)")
MIME = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp", "gif": "image/gif", "mp4": "video/mp4", "webm": "video/webm"}


def upload(client, folder, row):
    key = row["objectKey"]
    name = row["filename"]
    data = (folder / name).read_bytes()
    if hashlib.sha256(data).hexdigest() != row["sha256"] or len(data) != row["bytes"]:
        raise ValueError(f"Staged file does not match its manifest: {name}")
    exists = head_size(client, key, row["sha256"], len(data)) is not None
    if not exists:
        try:
            client.put_object(Bucket=BUCKET, Key=key, Body=data, ContentLength=len(data),
                              ContentType=row["contentType"], CacheControl="public, max-age=31536000, immutable",
                              Metadata={"sha256": row["sha256"]}, IfNoneMatch="*")
        except client.exceptions.ClientError as exc:
            if exc.response["ResponseMetadata"]["HTTPStatusCode"] != 412:
                raise
        if head_size(client, key, row["sha256"], len(data)) is None:
            raise IOError(f"Object is missing after upload: {key}")

    with requests.get(CDN + key, headers={"Range": "bytes=0-31"}, timeout=(10, 30), stream=True) as response:
        content_type = response.headers.get("content-type", "").partition(";")[0]
        partial = response.status_code == 206 and response.headers.get("content-range") == f"bytes 0-31/{len(data)}"
        if content_type != row["contentType"] or (not partial and (content_type.startswith("video/") or response.status_code != 200)):
            raise IOError(f"Unexpected CDN response for {key}: {response.status_code} {content_type}")
        if response.raw.read(min(32, len(data))) != data[:32]:
            raise IOError(f"CDN content does not match its upload: {key}")
    return not exists


def main():
    folder = Path(sys.argv[1])
    rows = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    objects = {}
    for row in rows:
        match = OBJECT.fullmatch(row["objectKey"])
        if (not match or match[1] != match[2][:2] or row["sha256"] != match[2]
                or row["filename"] != f"{match[2]}.{match[3]}" or row["contentType"] != MIME[match[3]]
                or type(row["bytes"]) is not int or row["bytes"] <= 0):
            raise ValueError("Invalid guide media manifest")
        objects[row["objectKey"]] = row
    if not objects:
        raise ValueError("Empty guide media manifest")
    client = open_store()
    try:
        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(lambda row: upload(client, folder, row), objects.values()))
    finally:
        client.close()
    print(json.dumps({"verified": len(results), "uploaded": sum(results), "bytes": sum(row["bytes"] for row in objects.values())}))


if __name__ == "__main__":
    main()
