"""Refresh the public video-template catalog from its licensed source."""

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile

from media_store import ensure_media
from publish_catalog import publish_catalog
from source_catalog import fetch_catalog


def refresh(state_dir=None):
    templates, objects = fetch_catalog()
    summary = {
        "selectedGroups": len(templates),
        "selectedClips": sum(len(row["clips"]) for row in templates),
        "latestGroups": sum("new" in row["selection"]["charts"] for row in templates),
        "latestClips": sum("latestRank" in clip for row in templates for clip in row["clips"]),
        "datedLatestClips": sum("latestRank" in clip and "uploadDate" in clip
                                 for row in templates for clip in row["clips"]),
        "hotGroups": sum("hot" in row["selection"]["charts"] for row in templates),
        "objects": len(objects),
        "hotPeriod": templates[0]["selection"]["hotPeriod"],
    }
    if state_dir is None:
        return summary

    receipts = ensure_media(objects)
    summary["selectedBytes"] = sum(row["bytes"] for row in receipts.values())
    uploaded = [row for row in receipts.values() if row["uploaded"]]
    summary.update(uploadedObjects=len(uploaded), uploadedBytes=sum(row["bytes"] for row in uploaded))
    summary["publication"] = publish_catalog(templates, receipts, apply=True)
    summary["completedAt"] = datetime.now(timezone.utc).isoformat()
    groups = [
        {"slug": row["key"], "ranks": row["selection"]["charts"], "clips": [
            {"id": clip["key"], **{field: clip[field] for field in
                                  ("cover", "preview", "full", "latestRank", "uploadDate") if field in clip}}
            for clip in row["clips"]
        ]}
        for row in templates
    ]
    with NamedTemporaryFile("w", dir=str(state_dir), encoding="utf-8", delete=False) as output:
        json.dump(dict(summary, groups=groups), output, ensure_ascii=False)
        output.flush()
        os.fsync(output.fileno())
    os.replace(output.name, state_dir / "last-success.json")
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="sync selected media and publish the catalog")
    parser.add_argument("--state-dir", type=Path, default=Path("/var/lib/yingxue-creator-template-sync"))
    args = parser.parse_args()
    if args.apply:
        import fcntl

        args.state_dir.mkdir(parents=True, exist_ok=True)
        with (args.state_dir / "sync.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            result = refresh(args.state_dir)
    else:
        result = refresh()
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
