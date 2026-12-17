"""In-memory GitHub and Git boundaries. No CLI, release or remote calls."""
import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from scripts import release as r

HEAD = "b" * 40
OWNER = "tgoliveira11"
ENV = dict(GITHUB_EVENT_NAME="workflow_dispatch", GITHUB_ACTOR=OWNER,
           GITHUB_TRIGGERING_ACTOR=OWNER, GITHUB_REPOSITORY=r.REPO,
           GITHUB_REF="refs/heads/main", GITHUB_SHA=HEAD)


class Promotion(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(tmp.name)
        self.enterContext(patch.dict(os.environ, ENV))
        self.enterContext(patch.object(r, "run", side_effect=self.command))
        self.enterContext(patch.object(r, "read", side_effect=lambda *_: json.dumps({"version": self.version})))
        self.enterContext(patch.object(r, "verify", side_effect=lambda *_: (self.version, "Test notes")))
        self.enterContext(patch.object(r, "plan", return_value=("1.0.0", {}, "Test notes")))
        self.enterContext(patch("subprocess.check_output", side_effect=AssertionError("No subprocess")))
        self.sync = self.enterContext(patch.object(r, "synchronize"))
        self.version = "1.1.0-rc.1"
        self.production = r.INITIAL
        self.main = HEAD
        self.tag = None
        self.release = None
        self.calls = []
        self.error = None
        self.same_tree = False
        self.prepare_assets()

    def prepare_assets(self):
        folder = Path("release-artifacts")
        folder.mkdir(exist_ok=True)
        name = f"zerocost-mcp-{self.version}.tgz"
        data = b"offline fixture"
        (folder / name).write_bytes(data)
        (folder / "SHA256SUMS").write_text(hashlib.sha256(data).hexdigest() + "  " + name + "\n")

    def command(self, *args):
        self.calls.append(args)
        if args[:2] == ("git", "status"):
            return ""
        if args[:2] == ("git", "rev-parse"):
            if args[2].endswith("^{tree}"):
                return "same" if self.same_tree else args[2]
            return HEAD if args[2] == "HEAD" else self.tag
        if args[:2] == ("git", "merge-base"):
            if self.error == "non-ancestor":
                raise ValueError("not ancestor")
            return ""
        if args[:2] == ("git", "tag"):
            return self.tag or ""
        if args[:3] == ("gh", "pr", "list"):
            return "[{}]"
        if args[:3] == ("gh", "release", "create"):
            if self.error == "publish":
                raise ValueError("publish failed")
            assets = [dict(name=k, digest=v[0], size=v[1], state="uploaded")
                      for k,v in r.tested_assets(self.version).items()]
            self.release = dict(id=10, draft=False, published_at="2026-12-17T12:00:00Z",
                target_commitish=HEAD, prerelease="--prerelease" in args,
                tag_name=args[3], name=args[3], body=args[args.index("--notes")+1],
                author={"login":"github-actions[bot]"}, assets=assets)
            return "mock publication"
        self.assertEqual(args[:2], ("gh","api"))
        if "--paginate" in args:
            return json.dumps([[self.release] if self.release else []])
        if "PATCH" in args:
            self.assertEqual(args[2:], ("--method","PATCH",f"repos/{r.REPO}/git/refs/heads/vercel-production",
                                      "-f",f"sha={HEAD}","-F","force=false"))
            if self.error == "promotion":
                raise ValueError("update refused")
            self.production = HEAD
            return json.dumps(dict(ref="refs/heads/vercel-production",object={"sha": HEAD}))
        path=args[2]
        if path.endswith("/git/refs"):
            self.tag = HEAD
            return "{}"
        if "/releases/tags/" in path:
            return json.dumps(self.release)
        if path.endswith("/heads/main"):
            return self.main
        ref=path.split("/git/ref/")[1]
        target=self.production if ref.startswith("heads/") else self.tag
        return json.dumps(dict(ref="refs/"+ref,object=dict(type="commit",sha=target)))

    def writes(self):
        return [a for a in self.calls if "PATCH" in a]

    def test_prerelease_and_no_duplicate(self):
        r.main("publish")
        self.assertTrue(self.release["prerelease"])
        r.main("publish")
        self.assertEqual(len(self.writes()),1)
        self.assertEqual(sum(a[:3]==("gh","release","create") for a in self.calls),1)

    def test_stable(self):
        self.version="1.1.0"
        self.prepare_assets()
        r.main("publish")
        self.assertFalse(self.release["prerelease"])
        self.assertEqual(self.production,HEAD)

    def test_retry_after_failed_promotion(self):
        self.error="promotion"
        with self.assertRaises(ValueError):
            r.main("publish")
        self.assertEqual(self.production,r.INITIAL)
        self.error=None
        self.calls.clear()
        r.main("publish")
        self.assertEqual(len(self.writes()),1)
        self.assertFalse(any("create" in a for a in self.calls))

    def test_tampering_and_drift(self):
        self.error="promotion"
        with self.assertRaises(ValueError):
            r.main("publish")
        self.error=None
        self.calls.clear()
        for obj,key,bad in [(self.release,"draft",True),(self.release,"body","changed"),
            (self.release,"prerelease",False),(self.release,"target_commitish","main"),
            (self.release["author"],"login","untrusted"),(self.release,"assets",[]),
            (self.release["assets"][0],"digest","invalid"),(self.release["assets"][1],"state","new")]:
            with self.subTest(field=key), patch.dict(obj,{key:bad}), self.assertRaises(ValueError):
                r.main("publish")
        self.main="a"*40
        with self.assertRaises(ValueError):
            r.main("publish")
        self.assertFalse(self.writes())

    def test_denied_paths(self):
        for field,value in [("GITHUB_ACTOR","other"),("GITHUB_TRIGGERING_ACTOR","other"),
                ("GITHUB_REF","refs/tags/v1.0.0"),("GITHUB_EVENT_NAME","pull_request"),
                ("GITHUB_EVENT_NAME","push"),("GITHUB_REPOSITORY","other/repo")]:
            with patch.dict(os.environ,{field:value}),self.assertRaises(ValueError):
                r.main("publish")
        self.assertFalse(self.calls)
        r.main("prepare")
        self.same_tree=True
        r.main("publish")
        self.same_tree=False
        self.tag=HEAD
        with self.assertRaises(ValueError):
            r.main("publish")
        self.tag=None
        self.production="a"*40
        with self.assertRaises(ValueError):
            r.main("publish")
        self.production=r.INITIAL
        for self.error in ["non-ancestor","publish"]:
            with self.assertRaises(ValueError):
                r.main("publish")
        self.assertFalse(self.writes())

    def test_corrupt_local_package(self):
        Path("release-artifacts/SHA256SUMS").write_text("invalid")
        with self.assertRaises(ValueError):
            r.main("publish")
        self.assertFalse(self.writes())

    def test_remote_ref_drift_after_creation(self):
        for changed_path in ("tags/v", "heads/vercel-production"):
            self.setUpForDrift()
            real = r.reference
            def reference(path):
                value = real(path)
                if self.release and path.startswith(changed_path):
                    return "a"*40
                return value
            with self.subTest(path=changed_path), patch.object(r,"reference",side_effect=reference), self.assertRaises(ValueError):
                r.main("publish")
            self.assertFalse(self.writes())

    def setUpForDrift(self):
        self.calls.clear()
        self.release=None
        self.tag=None
        self.production=r.INITIAL

    def test_failure_after_publish_cannot_promote_another_head(self):
        self.error="promotion"
        with self.assertRaises(ValueError):
            r.main("publish")
        self.calls.clear()
        self.error=None
        self.main="c"*40
        with self.assertRaises(ValueError):
            r.main("publish")
        self.assertFalse(self.writes())

    def test_previous_published_release(self):
        prior="a"*40
        self.production=prior
        old=dict(id=7, draft=False, published_at="2026-12-16T10:00:00Z", tag_name="v1.0.0")
        real = self.command
        def history(*args):
            if "--paginate" in args:
                return json.dumps([[old]+([self.release] if self.release else [])])
            if args[:2]==("git","rev-parse") and "refs/tags/v1.0.0" in args[-1]:
                return prior
            if args[-1].endswith("git/ref/tags/v1.0.0"):
                return json.dumps(dict(ref="refs/tags/v1.0.0",object=dict(type="commit",sha=prior)))
            return real(*args)
        with patch.object(r,"run",side_effect=history),patch.object(r,"read",return_value='{"version":"1.0.0"}'):
            r.main("publish")
        self.assertEqual(self.production,HEAD)
        self.assertEqual(len(self.writes()),1)


    def test_missing_authorization_creates_no_tag_or_release(self):
        self.sync.side_effect = ValueError("no proof")
        with self.assertRaises(ValueError):
            r.main("publish")
        self.assertIsNone(self.release)
        self.assertFalse(any("/git/refs" in str(a) for a in self.calls))

    def test_failed_staging_keeps_production_and_retry_uses_same_release(self):
        self.sync.side_effect = [None, ValueError("unavailable")]
        with self.assertRaises(ValueError):
            r.main("publish")
        self.assertTrue(self.release)
        self.assertFalse(self.writes())
        self.sync.side_effect = None
        r.main("publish")
        self.assertEqual(self.production, HEAD)
        self.assertEqual([c.args[0] for c in self.sync.call_args_list],
                         ["preflight", "stage", "preflight", "stage"])
        self.sync.reset_mock()
        r.main("publish")
        self.sync.assert_not_called()
