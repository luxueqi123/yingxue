import hashlib
import json
import os
import runpy
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


RESOLVER = Path(__file__).with_name("resolve-yingxue-conflicts.py").resolve()
MIGRATIONS = "backend/internal/database/migrations.go"


class ConflictResolution(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="test-yingxue-merge-")
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.repo = self.root / "repo"
        self.repo.mkdir()
        self.git("init", "-b", "base")
        self.git("config", "user.name", "Merge rehearsal")
        self.git("config", "user.email", "test@example.invalid")
        self.git("config", "core.autocrlf", "false")
        self.write("backend/go.mod", "module infinite-canvas/backend\n")
        self.write("AGENTS.md", "deployment policy: base\n")
        self.write("backend/merge.txt", "before\nbase behavior\nafter\n")
        self.write("web/package.json", '{\n  "dependencies": {\n    "common": "1.0.0"\n  }\n}\n')
        self.write(MIGRATIONS, self.ledger(None))
        self.commit()

    def git(self, *args, check=True):
        return subprocess.run(["git", *args], cwd=self.repo, capture_output=True, text=True, encoding="utf-8", check=check)

    def write(self, name, content):
        path = self.repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8", newline="\n")

    def commit(self):
        self.git("add", ".")
        self.git("commit", "--no-gpg-sign", "-m", "Merge fixture")
        return self.git("rev-parse", "HEAD").stdout.strip()

    @staticmethod
    def ledger(extra):
        suffix = f'\n\t{{version: 2, name: "{extra}", checksum: "sha256:{extra}", apply: apply{extra}}},' if extra else ""
        return f'''package database

const CurrentSchemaVersion int64 = {2 if extra else 1}
const baseMigrationVersion int64 = 1
const baseMigrationName = "base"

var schemaMigrations = []migration{{
\t{{version: baseMigrationVersion, name: baseMigrationName, checksum: "sha256:base", apply: applybase}},{suffix}
}}

var yingceSchemaMigrations = []migration{{
\t{{version: 1, name: "official", checksum: "sha256:official", apply: applyofficial}},
}}
'''

    def resolve(self, upstream, baseline=None):
        report = self.root / "conflicts.txt"
        args = [sys.executable, str(RESOLVER), "--report", str(report), "--upstream", upstream]
        if baseline:
            args.extend(("--baseline", baseline))
        result = subprocess.run(args, cwd=self.repo, capture_output=True, text=True, encoding="utf-8", env={**os.environ, "PYTHONIOENCODING": "utf-8"})
        return result, report.read_text(encoding="utf-8")

    def test_clean_merge_keeps_reviewed_films_and_tests(self):
        paths = ("web/public/brand/yingxue-auth-full-desktop-1080.mp4", "backend/internal/app/worker_performance_test.go")
        for path in paths:
            self.write(path, "reviewed")
        self.commit()
        self.git("switch", "-c", "upstream")
        for path in paths:
            self.write(path, "unreviewed")
        upstream = self.commit()
        self.git("switch", "base")
        self.git("merge", "--no-ff", "--no-commit", upstream)
        result, conflicts = self.resolve(upstream)
        self.assertEqual(result.returncode, 0, result.stderr + conflicts)
        for path in paths:
            self.assertEqual(self.git("show", ":" + path).stdout, "reviewed")

    def test_merges_independent_dependencies_and_renumbers_migrations(self):
        self.git("switch", "-c", "fork")
        self.write("AGENTS.md", "deployment policy: Yingxue\n")
        self.write(MIGRATIONS, self.ledger("Local"))
        self.write("web/package.json", '{\n  "dependencies": {\n    "common": "1.0.0",\n    "fork": "2.0.0"\n  }\n}\n')
        self.commit()
        self.git("switch", "-c", "upstream", "base")
        self.write("AGENTS.md", "deployment policy: upstream\n")
        self.write(MIGRATIONS, self.ledger("Upstream"))
        self.write("backend/go.mod", "module yingce/backend\n")
        self.write("backend/feature/new.go", 'package feature\n\nimport "yingce/backend/internal/model"\n')
        self.write("web/package.json", '{\n  "dependencies": {\n    "common": "1.0.0",\n    "upstream": "3.0.0"\n  }\n}\n')
        upstream = self.commit()
        self.git("switch", "fork")
        self.assertNotEqual(self.git("merge", "--no-commit", "--no-ff", upstream, check=False).returncode, 0)
        result, conflicts = self.resolve(upstream)
        self.assertEqual(result.returncode, 0, result.stderr + conflicts)
        ledger = (self.repo / MIGRATIONS).read_text()
        self.assertIn('version: 2, name: "Local"', ledger)
        self.assertIn('version: 3, name: "Upstream", checksum: "sha256:Upstream"', ledger)
        self.assertIn("CurrentSchemaVersion int64 = 3", ledger)
        self.assertEqual((self.repo / "AGENTS.md").read_text(), "deployment policy: Yingxue\n")
        self.assertIn("infinite-canvas/backend/internal/model", (self.repo / "backend/feature/new.go").read_text())
        self.assertIn("infinite-canvas/backend", (self.repo / "backend/go.mod").read_text())
        self.assertEqual(json.loads((self.repo / "web/package.json").read_text())["dependencies"], {"common": "1.0.0", "fork": "2.0.0", "upstream": "3.0.0"})

    def test_reuses_only_a_reviewed_conflict_resolution(self):
        self.git("switch", "-c", "fork")
        self.write("backend/merge.txt", "before\nlocal behavior\nafter\n")
        local = self.commit()
        self.git("switch", "-c", "upstream", "base")
        self.write("backend/merge.txt", "before\nupstream behavior\nafter\n")
        upstream = self.commit()
        self.git("switch", "fork")
        self.assertNotEqual(self.git("merge", "--no-commit", "--no-ff", upstream, check=False).returncode, 0)
        result, conflicts = self.resolve(upstream)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(conflicts, "backend/merge.txt\n")
        self.write("backend/merge.txt", "before\nlocal and upstream behavior\nafter\n")
        reviewed = self.commit()
        self.git("switch", "upstream")
        self.write("next-release.txt", "a subsequent formal release\n")
        next_upstream = self.commit()
        self.git("switch", "-c", "rehearse", local)
        self.assertNotEqual(self.git("-c", "rerere.enabled=false", "merge", "--no-commit", "--no-ff", next_upstream, check=False).returncode, 0)
        result, conflicts = self.resolve(next_upstream, reviewed)
        self.assertEqual(result.returncode, 0, result.stderr + conflicts)
        self.assertEqual((self.repo / "backend/merge.txt").read_text(), "before\nlocal and upstream behavior\nafter\n")


class PerformanceConfig(unittest.TestCase):
    def test_reviewed_faststart_films(self):
        # SHA-256 pins the exact full-length encodes that cleared VMAF >= 85 and SSIM >= 0.97.
        brand = RESOLVER.parents[2] / "web/public/brand"
        for variant, digest in {
            "desktop-1080": "730ff5067f5fce34563348e07efcd8848e8d22de585921a677241a09d8a74391",
            "desktop": "1481efa1124d50d1c4da4aaeba0b20bfd7ade3e3386d59f60aff269b5b699337",
            "mobile": "965584375feb849e57972e0d157b9d17371dadf179f848ac745053d9ae378329",
        }.items():
            with self.subTest(variant=variant):
                data = (brand / f"yingxue-auth-full-{variant}.mp4").read_bytes()
                self.assertLess(data.index(b"moov"), data.index(b"mdat"))
                self.assertEqual(hashlib.sha256(data).hexdigest(), digest)

    def test_deployment_defaults_and_regressions(self):
        check = runpy.run_path(str(RESOLVER))["check_performance_config"]
        for name, markers in (
            ("docker-compose.deploy.yml", ("512mb", "noeviction")),
            ("nginx.conf", ("keepalive 64;", 'proxy_set_header Connection "";', "max-age=31536000, immutable", "no-store")),
        ):
            content = (RESOLVER.parents[2] / name).read_text(encoding="utf-8")
            check(name, content)
            for marker in markers:
                with self.subTest(marker=marker), self.assertRaises(ValueError):
                    check(name, content.replace(marker, "removed"))


if __name__ == "__main__":
    unittest.main()
