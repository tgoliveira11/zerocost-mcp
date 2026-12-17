"""Exercise preparation and publication against a disposable local Git history."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from scripts import release as r


class Release(unittest.TestCase):
    def test_branch(self):
        for name in ["codex/release-workflow", "release/v1-1-0-rc-1-abcdef", "feat/47-add-api"]:
            self.assertTrue(r.branch(name))
        for name in ["main", "a/b", "feat/Bad", "fix/double--dash", "docs/x/y"]:
            self.assertFalse(r.branch(name))

    def test_versions(self):
        self.assertEqual(r.bump("1.0.0-rc.4", {"fix"}), "1.0.0-rc.5")
        self.assertEqual(r.bump("1.0.0-rc.4", {"feat"}), "1.1.0-rc.1")
        self.assertEqual(r.bump("1.2.3", {"feat", "breaking"}), "2.0.0")
        self.assertEqual(r.bump("1.2.3", {"docs"}), "1.2.4")
        self.assertEqual(r.bump("1.2.3", {"feat"}), "1.3.0")

    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(self.folder.name)
        r.run("git", "init", "-q")
        r.run("git", "config", "user.name", "Local Test")
        r.run("git", "config", "user.email", "test@example.org")
        for name in r.FILES:
            p = Path(name)
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text('{"version":"1.0.0"}')
        Path("package-lock.json").write_text('{"version":"1.0.0","packages":{"":{"version":"1.0.0"},"lib":{"version":"1.0.0"}}}')
        Path("data").mkdir()
        Path("data/references.json").write_text('{"plans":[]}')
        Path(r.LOG).write_text(r.HEADER + "## History\n\nEarlier changes.\n")
        self.initial = self.commit()

    def commit(self):
        r.run("git", "add", ".")
        r.run("git", "commit", "-qm", "fixture")
        return r.run("git", "rev-parse", "HEAD")

    def test_catalog_and_review(self):
        self.assertIsNone(r.plan(self.initial, self.initial))
        Path("data/references.json").write_text('{"plans":[{"id":"new"}]}')
        source = self.commit()
        version, files, notes = r.plan(self.initial, source)
        self.assertEqual(version, "1.1.0")
        self.assertIn("added 1", notes)
        self.assertIn("Earlier changes", files[r.LOG])
        self.assertEqual(json.loads(files["package-lock.json"])["packages"]["lib"]["version"], "1.0.0")
        for name, content in files.items():
            Path(name).write_text(content)
        head = self.commit()
        self.assertEqual(r.verify(self.initial, head), (version, notes))
        Path("extra").write_text("unrelated")
        with self.assertRaises(ValueError):
            r.verify(self.initial, self.commit())
        with self.assertRaises(subprocess.CalledProcessError):
            r.plan(head, source)

    def test_missing_notes(self):
        Path("readme").write_text("new")
        with self.assertRaises(ValueError):
            r.plan(self.initial, self.commit())
