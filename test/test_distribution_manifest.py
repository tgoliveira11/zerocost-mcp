import json
import tempfile
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch
from dataclasses import replace
from scripts import distribution_manifest as m

SHA = "a" * 40


def sample(tag="v1.9.0-rc.1"):
    filename = f"zerocost-mcp-{tag[1:]}.tgz"
    archive = b"offline-test"
    sums = f"{m.digest(archive)}  {filename}\n".encode()
    assets = [dict(id=i, name=name, state="uploaded", digest="sha256:" + m.digest(data), size=len(data))
              for i, (name, data) in enumerate([(filename, archive), ("SHA256SUMS", sums)], 1)]
    row = dict(id=5, name=tag, tag_name=tag, target_commitish=SHA, draft=False,
               published_at="2026-12-18T04:00:02Z", prerelease="-rc." in tag,
               author=dict(id=41898282, login="github-actions[bot]"),
               body="Release\nPublished commit " + SHA, assets=assets)
    return row, SHA, SHA, archive, sums


class Manifest(TestCase):
    def test_release(self):
        for tag in ("v1.9.0-rc.1", "v2.0.0", "v11.21.9-rc.10"):
            e = m.verify(*sample(tag))
            data = json.loads(e.data())
            self.assertEqual(data["version"], tag[1:])
            self.assertEqual(data["remotes"], [{"type": "streamable-http", "url": m.ENDPOINT}])
            self.assertNotIn("packages", data)
            with tempfile.TemporaryDirectory() as d:
                self.assertEqual(e.write(Path(d)).read_bytes(), e.data())
                self.assertRaises(FileExistsError, e.write, Path(d))
                self.assertRaises(ValueError, replace(e, manifest="x").write, Path(d))
        self.assertEqual(m.verify(*sample()).manifest, m.HISTORICAL)

    def test_reject(self):
        row, *args = sample()
        for change in [dict(draft=True), dict(author=dict(id=1, login="github-actions[bot]")),
                       dict(prerelease=False), dict(body="other"), dict(assets=[]), dict(id=True)]:
            self.assertRaises(ValueError, m.verify, {**row, **change}, *args)
        for tag in ["1.0.0", "vv1.0.0", "v01.2.3", "v1.2.3-rc.01", "v1.2.3/path"]:
            self.assertRaises(ValueError, m.verify, *sample(tag))
        for i in range(4):
            changed = args.copy()
            changed[i] = "0" * 40 if i < 2 else b"drift"
            self.assertRaises(ValueError, m.verify, row, *changed)

    def test_download(self):
        row, _, _, archive, sums = sample()
        with patch.object(m, "reference", return_value=SHA), patch.object(
                m, "github", side_effect=[json.dumps([[row]]), archive, sums]):
            self.assertEqual(m.current(SHA), m.verify(*sample()))
        with patch.dict(m.os.environ, GH_HOST="example.invalid"), patch.object(m.subprocess, "run") as run:
            self.assertRaises(ValueError, m.current, SHA)
            run.assert_not_called()

    def test_candidate_tamper(self):
        record = m.verify(*sample())
        def mutate(folder, path):
            path.write_bytes(b"{}")
            return path
        with tempfile.TemporaryDirectory() as d, patch.object(m, "publisher", side_effect=mutate):
            self.assertRaises(ValueError, m.verified_tool, record, Path(d))
        with tempfile.TemporaryDirectory() as d, patch.object(m.Evidence, "write") as write, patch.object(m, "publisher") as tool:
            path = Path(d) / "server.json"
            path.write_bytes(b"{}")
            write.return_value = path
            self.assertRaises(ValueError, m.verified_tool, record, Path(d))
            tool.assert_not_called()
