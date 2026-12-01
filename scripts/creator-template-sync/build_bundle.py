"""Package the Linux host job with its pinned pure-Python S3 dependencies."""

import argparse
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parent
SCRIPTS = ("sync_catalog.py", "source_catalog.py", "media_store.py", "publish_catalog.py")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--wheel-dir", type=Path, help="build from an offline wheel directory")
    args = parser.parse_args()
    with TemporaryDirectory() as tmp:
        command = [sys.executable, "-m", "pip", "download", "--disable-pip-version-check", "--only-binary=:all:",
                   "--no-deps", "--require-hashes", "--dest", tmp, "-r", str(ROOT / "requirements.lock")]
        if args.wheel_dir:
            command.extend(["--no-index", "--find-links", str(args.wheel_dir)])
        subprocess.run(command, check=True)
        with ZipFile(args.output, "w", compression=ZIP_DEFLATED) as bundle:
            for source in [*(ROOT / name for name in SCRIPTS), *(ROOT / "systemd").glob("*.timer"),
                           *(ROOT / "systemd").glob("*.service")]:
                bundle.write(source, source.relative_to(ROOT).as_posix())
            for path in sorted(Path(tmp).glob("*.whl")):
                with ZipFile(path) as wheel:
                    for name in wheel.namelist():
                        # Only S3 needs a service definition. Keep shared endpoint, retry and partition data.
                        prefix = "botocore/data/"
                        if name.startswith(prefix) and "/" in name[len(prefix):] and not name.startswith(prefix + "s3/"):
                            continue
                        if not name.endswith("/"):
                            bundle.writestr("dependencies/" + name, wheel.read(name))


if __name__ == "__main__":
    main()
