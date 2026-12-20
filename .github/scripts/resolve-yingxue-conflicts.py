#!/usr/bin/env python3
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile


MIGRATIONS = "backend/internal/database/migrations.go"
# Keep the reviewed films and performance tests even on a conflict-free merge.
# Production sources still merge normally and must pass these tests.
RELEASE_CONTROL = (
    "web/public/brand/yingxue-auth-full-desktop-1080.mp4",
    "web/public/brand/yingxue-auth-full-desktop.mp4",
    "web/public/brand/yingxue-auth-full-mobile.mp4",
    "web/test/auth-hero-media.test.tsx",
    "web/test/workspace-chunk-boundaries.test.ts",
    "backend/internal/repository/task_projection_test.go",
    "backend/internal/app/public_auth_performance_test.go",
    "backend/internal/app/worker_performance_test.go",
    "backend/internal/database/schema_status_performance_test.go",
    "AGENTS.md",
    ".github/workflows/sync-upstream-release.yml",
    ".github/workflows/publish-images.yml",
    ".github/workflows/quality.yml",
    ".github/scripts/check-yingxue-web-release.sh",
    ".github/scripts/rehearse-yingxue-upgrade.sh",
    ".github/scripts/promote-image.sh",
    ".github/scripts/resolve-yingxue-conflicts.py",
    ".github/scripts/merge-yingxue-migrations.go",
    ".github/scripts/test-yingxue-conflicts.py",
)
LOCKFILES = {"web/bun.lock", "docs/bun.lock"}
ABSENT = object()


def git(*args, cwd=None, check=True):
    return subprocess.run(["git", *args], cwd=cwd, check=check, capture_output=True)


def unmerged(cwd=None):
    paths = {}
    for line in git("ls-files", "-u", "-z", cwd=cwd).stdout.split(b"\0"):
        if not line:
            continue
        metadata, path = line.split(b"\t", 1)
        mode, _, stage = metadata.split()
        paths.setdefault(os.fsdecode(path), {})[int(stage)] = mode
    return paths


def merge_json(base, left, right):
    def same(a, b):
        if a is ABSENT or b is ABSENT:
            return a is b
        return json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)

    if same(left, right) or same(right, base):
        return left
    if same(left, base):
        return right
    if all(isinstance(item, dict) for item in (base, left, right)):
        merged = {}
        for key in dict.fromkeys([*left, *right, *base]):
            value = merge_json(*(item.get(key, ABSENT) for item in (base, left, right)))
            if value is not ABSENT:
                merged[key] = value
        return merged
    raise ValueError("both sides changed the same value")


def train_reviewed_resolution(baseline, upstream):
    # Only recorded resolutions from a published Yingxue merge are eligible.
    history = git("rev-list", "--first-parent", "--merges", "--parents", "-n", "12", baseline, "--").stdout.decode().splitlines()
    for line in history:
        parts = line.split()
        if len(parts) != 3:
            continue
        reviewed, previous, original_upstream = parts
        if (git("merge-base", "--is-ancestor", original_upstream, upstream, check=False).returncode == 0
                and git("merge-base", "--is-ancestor", previous, upstream, check=False).returncode == 1):
            break
    else:
        return

    with tempfile.TemporaryDirectory(prefix="yingxue-rerere-") as temp:
        tree = Path(temp) / "reviewed"
        git("worktree", "add", "--detach", str(tree), previous)
        try:
            result = git("-c", "rerere.enabled=true", "-c", "rerere.autoupdate=false", "merge", "--no-commit", "--no-ff", original_upstream, cwd=tree, check=False)
            if result.returncode != 0:
                for path in unmerged(tree):
                    if git("cat-file", "-e", f"{reviewed}:{path}", cwd=tree, check=False).returncode == 0:
                        git("restore", f"--source={reviewed}", "--worktree", "--", path, cwd=tree)
                git("-c", "rerere.enabled=true", "rerere", cwd=tree)
        finally:
            git("worktree", "remove", "--force", str(tree))


def merge_text(path, source, tool, modules):
    with tempfile.TemporaryDirectory(prefix="yingxue-conflict-") as temp:
        inputs = []
        for index, content in enumerate(source):
            file = Path(temp) / str(index)
            file.write_bytes(content)
            inputs.append(str(file))
        if path == MIGRATIONS or (path.startswith("backend/") and path.endswith(".go")):
            mode = "merge-ledgers" if path == MIGRATIONS else "merge-go"
            result = subprocess.run(["go", "run", str(tool), mode, *modules, *inputs], capture_output=True)
        else:
            base, left, right = inputs
            result = git("merge-file", "--stdout", "--diff-algorithm=histogram", left, base, right, check=False)
        if result.returncode == 0:
            return result.stdout
        if path == MIGRATIONS:
            sys.stderr.write(result.stderr.decode(errors="replace"))
        return None


def module_from(content):
    return next(line.split()[1] for line in content.decode().splitlines() if line.startswith("module "))


def normalize_go_modules(tool, modules):
    staged = [os.fsdecode(path) for path in git("diff", "--cached", "--name-only", "--diff-filter=ACM", "-z", "--", "backend").stdout.split(b"\0") if path]
    old, new = modules
    if "backend/go.mod" in staged:
        path = Path("backend/go.mod")
        contents = path.read_bytes()
        module = module_from(contents)
        if module not in modules:
            raise ValueError("unexpected backend module in the merged go.mod")
        if module == old:
            directive = rb"(?m)^module[ \t]+" + re.escape(old.encode()) + rb"(?=\r?$)"
            updated, count = re.subn(directive, f"module {new}".encode(), contents)
            if count != 1:
                raise ValueError("cannot set the Yingxue backend module")
            path.write_bytes(updated)
            git("add", "--", str(path))
    changed_go = [name for name in staged if name.endswith(".go") and not Path(name).is_symlink() and old.encode() in Path(name).read_bytes()]
    for offset in range(0, len(changed_go), 50):
        paths = changed_go[offset:offset + 50]
        subprocess.run(["go", "run", str(tool), "normalize", *modules, *paths], check=True)
        git("add", "--", *paths)


def check_performance_config(path, text):
    # Reject a regression instead of discarding unrelated upstream changes.
    if path == "docker-compose.deploy.yml":
        redis = re.search(r"^  redis:\s*\n((?:    [^\n]*\n|\n)+)", text + "\n", re.M)
        command = re.search(r"^    command: (.+)$", redis[1], re.M) if redis else None
        args = json.loads(command[1]) if command else []
        for flag, value in (("--maxmemory", "${CANVAS_REDIS_MAXMEMORY:-512mb}"), ("--maxmemory-policy", "noeviction")):
            if args.count(flag) != 1 or args[args.index(flag) + 1:args.index(flag) + 2] != [value]:
                raise ValueError(f"{path}: redis {flag} must be {value}")
    elif path == "nginx.conf":
        blocks = {
            "upstream backend": ("server backend:8080;", "keepalive 64;", "keepalive_requests 1000;", "keepalive_timeout 60s;"),
            "location ^~ /assets/": ('add_header Cache-Control "public, max-age=31536000, immutable";',),
            "location @missing_asset": ('add_header Cache-Control "no-store" always;',),
            "location /api/": ("proxy_http_version 1.1;", "proxy_pass http://backend;", 'proxy_set_header Connection "";'),
        }
        for label, directives in blocks.items():
            block = re.search(r"^\s*" + re.escape(label) + r"\s*\{([^}]*)", text, re.M)
            lines = {line.strip() for line in block[1].splitlines()} if block else set()
            if not lines.issuperset(directives):
                raise ValueError(f"{path}: check {label} pooling/cache policy")


def resolve(upstream, baseline, tool):
    local_module = module_from(git("show", "HEAD:backend/go.mod").stdout)
    incoming_module = module_from(git("show", f"{upstream}:backend/go.mod").stdout) if upstream else local_module
    modules = (incoming_module, local_module)
    if upstream:
        tracked = git("ls-files", "-z", "--", *RELEASE_CONTROL).stdout
        previous = git("ls-tree", "-r", "--name-only", "-z", "HEAD", "--", *RELEASE_CONTROL).stdout
        paths = sorted({os.fsdecode(path) for path in (tracked + previous).split(b"\0") if path})
        if paths:
            git("restore", "--source=HEAD", "--staged", "--worktree", "--", *paths)
    if baseline and upstream and unmerged():
        train_reviewed_resolution(baseline, upstream)
        git("-c", "rerere.enabled=true", "-c", "rerere.autoupdate=true", "rerere")
    for path, stages in unmerged().items():
        if path in LOCKFILES or set(stages) != {1, 2, 3} or len(set(stages.values())) != 1 or stages[1] not in (b"100644", b"100755"):
            continue
        source = [git("show", f":{stage}:{path}").stdout for stage in (1, 2, 3)]
        if any(b"\0" in value for value in source):
            continue
        if Path(path).name == "package.json":
            try:
                merged = merge_json(*(json.loads(value) for value in source))
            except ValueError:
                continue
            content = (json.dumps(merged, ensure_ascii=False, indent=4) + "\n").encode()
        else:
            content = merge_text(path, source, tool, modules)
            if content is None:
                continue
        Path(path).write_bytes(content)
        git("add", "--", path)
        print(f"自动合并 {path}")

    remaining = unmerged()
    for path in sorted(LOCKFILES & remaining.keys()):
        directory = Path(path).parent
        if any(other != path and other.startswith(f"{directory.as_posix()}/") and other.endswith("package.json") for other in remaining):
            continue
        git("checkout", "--ours", "--", path)
        subprocess.run(["bun", "install", "--lockfile-only", "--ignore-scripts"], cwd=directory, check=True)
        git("add", "--", path)
        print(f"按合并后的依赖声明重新生成 {path}")

    if upstream and not unmerged():
        for path in ("docker-compose.deploy.yml", "nginx.conf"):
            if git("ls-tree", "HEAD", "--", path).stdout:
                check_performance_config(path, git("show", f":{path}").stdout.decode())
        if incoming_module != local_module:
            normalize_go_modules(tool, modules)
        if git("diff", "--cached", "--quiet", "--", MIGRATIONS, check=False).returncode == 1:
            with tempfile.TemporaryDirectory(prefix="yingxue-ledger-prefix-") as temp:
                previous = Path(temp) / "previous"
                previous.write_bytes(git("show", f"HEAD:{MIGRATIONS}").stdout)
                subprocess.run(["go", "run", str(tool), "check-ledgers", str(previous), MIGRATIONS], check=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--upstream")
    parser.add_argument("--baseline")
    args = parser.parse_args()
    tool = Path(__file__).with_name("merge-yingxue-migrations.go")
    try:
        resolve(args.upstream, args.baseline, tool)
    finally:
        remaining = unmerged()
        args.report.write_text("".join(f"{path}\n" for path in sorted(remaining)), encoding="utf-8")
    return 1 if remaining else 0


if __name__ == "__main__":
    raise SystemExit(main())
