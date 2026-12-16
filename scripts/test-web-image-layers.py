"""Check the release paths and the actual compressed layers from independent BuildKit builds."""
import gzip
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ("production-library", "brand", "showcase", "public")


def build_release(context, revision, brand):
    files = {
        "production-library/video.mp4": b"video",
        "brand/icon.png": brand,
        "showcase/intro.webm": b"intro",
        "logo.png": b"logo",
        "canvas/fonts/font.woff": b"font",
        "assets/entry.js": b"script",
        "index.html": revision,
    }
    for name, data in files.items():
        dest = context / "dist" / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)

    # Run the production packaging commands with a tiny dist, without building the app.
    source = (ROOT / "Dockerfile").read_text(encoding="utf8")
    split = source[source.index("RUN mv dist /opt/canvas-public"):source.index("# 运行镜像")]
    copies = [s for s in source.splitlines() if s.startswith("COPY --link --from=web-build ")]
    dockerfile = "FROM nginx:1.27-alpine AS web-build\nWORKDIR /app/web\nCOPY dist/ dist/\n"
    (context / "Dockerfile").write_text(dockerfile + split + "FROM scratch\n" + "\n".join(copies) + "\n")
    archive = context.parent / "image.tar"
    subprocess.run(["docker", "buildx", "build", "--network=none", "--no-cache", "--provenance=false",
                    "--output", f"type=oci,dest={archive}", str(context)], check=True)
    actual = {}
    with tarfile.open(archive) as image:
        def blob(item):
            digest = item["digest"].split(":")[1]
            data = image.extractfile("blobs/sha256/" + digest).read()
            assert hashlib.sha256(data).hexdigest() == digest
            return data

        manifest = json.loads(image.extractfile("index.json").read())
        while "manifests" in manifest:
            manifest = json.loads(blob(manifest["manifests"][0]))
        diffs = json.loads(blob(manifest["config"]))["rootfs"]["diff_ids"]
        layers = manifest["layers"]
        for layer, diff in zip(layers, diffs, strict=True):
            raw = gzip.decompress(blob(layer))
            assert "sha256:" + hashlib.sha256(raw).hexdigest() == diff
            with tarfile.open(fileobj=io.BytesIO(raw), mode="r:") as contents:
                for item in contents:
                    if item.isfile():
                        path = Path(item.name).relative_to("opt/canvas-release").as_posix()
                        actual[path] = contents.extractfile(item).read()
    return actual, files, [s["digest"] for s in layers], diffs


class WebImageLayers(unittest.TestCase):
    def test_cold_rebuild_reuses_only_unchanged_layers(self):
        with tempfile.TemporaryDirectory() as tmp:
            previous = None
            for rev, brand, changes in [(b"1", b"dark", None), (b"2", b"dark", [4]), (b"3", b"blue", [1, 4])]:
                if previous:
                    # Archive headers have second resolution. Never rely on a same-second cache hit.
                    time.sleep(1.1)
                actual, expected, compressed, uncompressed = build_release(Path(tmp) / "build", rev, brand)
                self.assertEqual(actual, expected)
                for i, layers in enumerate((compressed, uncompressed)):
                    self.assertEqual(len(layers), len(ASSETS) + 1)
                    if previous:
                        changed = [j for j, layer in enumerate(layers) if previous[i][j] != layer]
                        self.assertEqual(changed, changes, "compressed" if i == 0 else "uncompressed")
                previous = (compressed, uncompressed)


if __name__ == "__main__":
    unittest.main()
