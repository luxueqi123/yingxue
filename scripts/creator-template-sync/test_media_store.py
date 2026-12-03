import hashlib
import io
import unittest
from unittest.mock import patch

import requests

import media_store as store


class StorageError(Exception):
    def __init__(self, status):
        self.response = {"ResponseMetadata": {"HTTPStatusCode": status}}


class Storage:
    class exceptions:
        ClientError = StorageError

    def __init__(self):
        self.rows = {}
        self.uploads = []
        self.closed = False
        self.concurrent_put = False

    def head_object(self, Bucket, Key):
        if Key not in self.rows:
            raise StorageError(404)
        return self.rows[Key]

    def put_object(self, **kwargs):
        body = kwargs["Body"].read()
        self.uploads.append((kwargs, body))
        self.rows[kwargs["Key"]] = {"ContentLength": len(body), "Metadata": kwargs["Metadata"]}
        if self.concurrent_put:
            raise StorageError(412)

    def close(self):
        self.closed = True


def obj_for(content, role="full"):
    sha = hashlib.sha256(content).hexdigest()
    ext = "webp" if role == "cover" else "mp4"
    return {"source": "https://cdn.dramacanva.com/templates/example/v2/{}-{}.{}".format(sha, role, ext),
            "sha256": sha, "extension": ext, "role": role}


def response(status, content):
    result = requests.Response()
    result.raw = io.BytesIO(content)
    result.status_code = status
    return result


class MediaStoreTests(unittest.TestCase):
    def setUp(self):
        self.storage = Storage()
        self.open = self.enter_patch(patch.object(store, "open_store", return_value=self.storage))
        self.get = self.enter_patch(patch.object(store.requests, "get"))
        self.content = b"template sample"
        self.obj = obj_for(self.content)
        self.sha = self.obj["sha256"]
        self.key = "creator-materials/v1/{}/{}.mp4".format(self.sha[:2], self.sha)

    def enter_patch(self, patcher):
        self.addCleanup(patcher.stop)
        return patcher.start()

    def test_hit_uses_head_without_fetching_or_writing(self):
        self.storage.rows[self.key] = {"Metadata": {"sha256": self.sha}, "ContentLength": len(self.content)}
        self.assertEqual(store.ensure_media([self.obj]), {
            self.sha: {"sha256": self.sha, "bytes": len(self.content), "objectKey": self.key, "role": "full",
                       "uploaded": False}})
        self.get.assert_not_called()
        self.assertFalse(self.storage.uploads)
        self.assertTrue(self.storage.closed)

    def test_miss_writes_verified_bytes_and_retry_reuses_key(self):
        self.get.return_value = response(200, self.content)
        receipt = store.ensure_media([self.obj])
        self.get.assert_called_once_with(self.obj["source"], stream=True, timeout=(12, 60), allow_redirects=False)
        args, body = self.storage.uploads[0]
        self.assertEqual(body, self.content)
        self.assertEqual(args["ContentLength"], len(body))
        self.assertEqual(args["ContentType"], "video/mp4")
        self.assertEqual(args["IfNoneMatch"], "*")
        self.assertEqual(args["Bucket"], store.BUCKET)
        self.assertIn("immutable", args["CacheControl"])
        self.assertIs(receipt[self.sha]["uploaded"], True)
        self.assertEqual(store.ensure_media([self.obj]), {self.sha: dict(receipt[self.sha], uploaded=False)})
        self.assertEqual(len(self.storage.uploads), 1)
        self.assertEqual(self.get.call_count, 1)

    def test_concurrent_conditional_creation_is_reverified(self):
        self.get.return_value = response(200, self.content)
        self.storage.concurrent_put = True
        receipt = store.ensure_media([self.obj])[self.sha]
        self.assertEqual(receipt["bytes"], len(self.content))
        self.assertIs(receipt["uploaded"], False)

    def test_mismatching_or_empty_stored_object_fails_without_overwriting(self):
        for digest, size, expected in ((self.sha, 0, None), ("bad", 1, None), (self.sha, 1, 2)):
            with self.subTest(digest=digest, size=size, expected=expected):
                self.storage.rows[self.key] = {"Metadata": {"sha256": digest}, "ContentLength": size}
                with self.assertRaisesRegex(ValueError, "immutable object"):
                    store.ensure_media([dict(self.obj, size=expected)])
        self.get.assert_not_called()
        self.assertFalse(self.storage.uploads)

    def test_invalid_download_or_redirect_does_not_write(self):
        for status, body, size in ((302, b"", None), (200, b"incorrect", None), (200, self.content, 999)):
            with self.subTest(status=status, size=size):
                self.get.return_value = response(status, body)
                with self.assertRaises((ValueError, IOError)):
                    store.ensure_media([dict(self.obj, size=size)])
        self.assertFalse(self.storage.uploads)

    def test_failed_batch_returns_no_partial_receipts(self):
        self.storage.rows[self.key] = {"Metadata": {"sha256": self.sha}, "ContentLength": len(self.content)}
        self.get.return_value = response(404, b"")
        with self.assertRaisesRegex(IOError, "404"):
            store.ensure_media([self.obj, obj_for(b"second", "cover")])
        self.assertTrue(self.storage.closed)

    def test_scope_and_count_checked_before_any_io(self):
        for items in ([], [self.obj] * (store.MAX_OBJECTS + 1), [self.obj, self.obj],
                      [dict(self.obj, source=self.obj["source"].replace("cdn.dramacanva.com", "example.org"))],
                      [dict(self.obj, source=self.obj["source"] + "?other=asset")],
                      [dict(self.obj, sha256="a" * 64)], [dict(self.obj, role="toolbox")],
                      [dict(self.obj, extension="webp")]):
            with self.subTest(count=len(items)), self.assertRaises(ValueError):
                store.ensure_media(items)
        self.open.assert_not_called()

    def test_full_rankings_allow_distinct_directory_artwork(self):
        selected = []
        for group, clips in enumerate([3] * 12 + [1] * 200):
            roles_per_group = ("cover", "preview", "full") * clips + ("cover", "preview")
            for position, role in enumerate(roles_per_group):
                content = f"group-{group}-media-{position}".encode()
                item = obj_for(content, role)
                digest = item["sha256"]
                key = f"{store.PREFIX}{digest[:2]}/{digest}.{item['extension']}"
                self.storage.rows[key] = {"ContentLength": len(content), "Metadata": {"sha256": digest}}
                selected.append(item)

        self.assertEqual(1132, len(store.ensure_media(selected)))
        self.get.assert_not_called()
        self.assertFalse(self.storage.uploads)

    def test_overlapping_deployment_uses_slot_with_active_workers(self):
        blue = "open-ai-canvas-blue-slot-backend-1"
        green = "open-ai-canvas-green-slot-backend-1"

        def docker(*args):
            if args[0] == "ps":
                self.assertIn("health=healthy", args)
                return (blue + "\n" + green + "\nunrelated\n").encode()
            return b"active\n" if args[1] == green else b""

        with patch.object(store, "docker", side_effect=docker):
            self.assertEqual(store.active_backend(), green)


if __name__ == "__main__":
    unittest.main()
