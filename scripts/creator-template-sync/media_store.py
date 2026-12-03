"""Store the selected template media in the platform's configured R2 bucket."""

import base64
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import json
import re
import subprocess
import tempfile
from urllib.parse import urlsplit

import requests

from source_catalog import CLIP_MEDIA_ROLES, DIRECTORY_MEDIA_ROLES, MAX_CATALOG_CLIPS, MAX_CATALOG_GROUPS, media_object


BUCKET = "yingxue-canvas"
PREFIX = "creator-materials/v1/"
WORKERS = 4
MAX_OBJECTS = MAX_CATALOG_CLIPS * len(CLIP_MEDIA_ROLES) + MAX_CATALOG_GROUPS * len(DIRECTORY_MEDIA_ROLES)
CONTENT_TYPES = {"webp": "image/webp", "jpg": "image/jpeg", "png": "image/png",
                 "mp4": "video/mp4", "webm": "video/webm"}
BACKENDS = {"open-ai-canvas-backend-1", "open-ai-canvas-blue-slot-backend-1",
            "open-ai-canvas-green-slot-backend-1"}


def docker(*args, stdin=None):
    result = subprocess.run(["docker", *args], input=stdin, capture_output=True, timeout=30)
    if result.returncode != 0:
        raise RuntimeError("failed to read production storage configuration")
    return result.stdout


def active_backend():
    names = docker("ps", "--filter", "health=healthy", "--format", "{{.Names}}").decode().splitlines()
    candidates = BACKENDS.intersection(names)
    if len(candidates) > 1:
        # During blue/green rollout only the active slot owns the worker activation file.
        check = 'if [ -n "$CANVAS_WORKER_ACTIVATION_FILE" ] && [ -f "$CANVAS_WORKER_ACTIVATION_FILE" ]; then echo active; fi'
        candidates = {name for name in candidates if docker("exec", name, "sh", "-c", check).strip() == b"active"}
    if len(candidates) != 1:
        raise RuntimeError("cannot identify the active healthy backend")
    return candidates.pop()


def open_store():
    from botocore.config import Config
    from botocore.session import get_session
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    sql = b"select value_json from system_settings where key='oss';"
    psql = 'exec psql -X -Aqt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
    settings = json.loads(docker("exec", "-i", "open-ai-canvas-postgres-1", "sh", "-c", psql, stdin=sql))
    endpoint = settings["endpoint"].rstrip("/")
    if (settings.get("enabled") is not True or settings.get("provider") != "s3"
            or settings.get("bucket") != BUCKET
            or settings.get("cdnBaseUrl", "").rstrip("/") != "https://img.tianyayingxue.cn"
            or not re.fullmatch(r"https://[a-z0-9-]+\.r2\.cloudflarestorage\.com", endpoint)):
        raise ValueError("unexpected production object storage configuration")
    cipher = AESGCM(docker("exec", active_backend(), "cat", "/data/.settings-key"))

    def decrypt(value):
        if not value.startswith("enc:v1:"):
            return value
        payload = value[len("enc:v1:"):]
        raw = base64.b64decode(payload + "=" * (-len(payload) % 4), validate=True)
        return cipher.decrypt(raw[:12], raw[12:], None).decode()

    return get_session().create_client(
        "s3", endpoint_url=endpoint, region_name=settings.get("region") or "auto",
        aws_access_key_id=decrypt(settings["accessKeyId"]), aws_secret_access_key=decrypt(settings["accessKeySecret"]),
        aws_session_token=decrypt(settings["sessionToken"]) if settings.get("sessionToken") else None,
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}, max_pool_connections=WORKERS,
                      connect_timeout=12, read_timeout=120, retries={"max_attempts": 3, "mode": "standard"},
                      request_checksum_calculation="when_required", response_checksum_validation="when_required"),
    )


def head_size(client, key, digest, expected):
    try:
        row = client.head_object(Bucket=BUCKET, Key=key)
    except client.exceptions.ClientError as exc:
        if exc.response["ResponseMetadata"]["HTTPStatusCode"] == 404:
            return None
        raise
    size = row["ContentLength"]
    if (row.get("Metadata", {}).get("sha256") != digest or type(size) is not int or size <= 0
            or (expected is not None and size != expected)):
        raise ValueError("immutable object metadata mismatch for " + key)
    return size


def store_object(client, obj):
    digest = obj["sha256"]
    key = PREFIX + digest[:2] + "/" + digest + "." + obj["extension"]
    size = head_size(client, key, digest, obj.get("size"))
    uploaded = False
    if size is None:
        with tempfile.TemporaryFile() as spool:
            hasher = hashlib.sha256()
            with requests.get(obj["source"], stream=True, timeout=(12, 60), allow_redirects=False) as response:
                if response.status_code != 200:
                    raise IOError("source returned HTTP {} for {}".format(response.status_code, digest))
                for chunk in response.iter_content(256 * 1024):
                    spool.write(chunk)
                    hasher.update(chunk)
            size = spool.tell()
            if not size or hasher.hexdigest() != digest or (obj.get("size") is not None and size != obj["size"]):
                raise ValueError("downloaded media digest or size mismatch for " + digest)
            spool.seek(0)
            try:
                client.put_object(Bucket=BUCKET, Key=key, Body=spool, ContentLength=size,
                                  ContentType=CONTENT_TYPES[obj["extension"]], CacheControl="public, max-age=31536000, immutable",
                                  Metadata={"sha256": digest}, IfNoneMatch="*")
                uploaded = True
            except client.exceptions.ClientError as exc:
                if exc.response["ResponseMetadata"]["HTTPStatusCode"] != 412:
                    raise
            if head_size(client, key, digest, size) is None:
                raise IOError("missing object after upload for " + digest)
    return {"sha256": digest, "bytes": size, "objectKey": key, "role": obj["role"], "uploaded": uploaded}


def ensure_media(objects):
    """Return receipts for the whole selection only after every object is verified."""
    if not 1 <= len(objects) <= MAX_OBJECTS:
        raise ValueError("selected media count out of range")
    by_digest = {}
    for obj in objects:
        parts = urlsplit(obj["source"]).path.split("/", 3)
        parsed = media_object(parts[2] if len(parts) > 2 else "", obj["role"], obj["source"])
        if parsed["sha256"] != obj["sha256"] or parsed["extension"] != obj["extension"]:
            raise ValueError("source media descriptor does not match its URL")
        if obj.get("size") is not None and (type(obj["size"]) is not int or obj["size"] <= 0):
            raise ValueError("invalid expected media size")
        if obj["sha256"] in by_digest:
            raise ValueError("duplicate digest in selected media")
        by_digest[obj["sha256"]] = obj

    client = open_store()
    try:
        receipts = {}
        with ThreadPoolExecutor(max_workers=WORKERS) as workers:
            pending = [workers.submit(store_object, client, obj) for obj in by_digest.values()]
            try:
                for future in as_completed(pending):
                    receipt = future.result()
                    receipts[receipt["sha256"]] = receipt
            finally:
                for future in pending:
                    future.cancel()
        return receipts
    finally:
        client.close()
