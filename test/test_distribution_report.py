from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from scripts import distribution_report as report, distribution_registry as registry
from test_distribution_registry import E, listing
from test_distribution_glama import PAGE
from test_distribution_manifest import sample


class Reporting(TestCase):
    @patch("socket.socket", side_effect=AssertionError)
    @patch("subprocess.run", side_effect=AssertionError)
    def test_offline_replay(self, run, connect):
        row, sha, _, archive, sums = sample()
        row["id"] = 487258298
        tag = dict(ref="refs/tags/"+E.tag,object=dict(type="commit",sha=sha))
        args = (row,tag,archive,sums,listing(),listing(),PAGE.encode())
        with patch.multiple(report, BASE=sha, ARCHIVE=E.archive):
            text = report.replay(*args)
            for field in ("487258298",E.archive,E.manifest,E.version,E.sha,"ACTIVE","UNVERIFIED"):
                self.assertIn(field,text)
            row["draft"] = True
            self.assertRaises(ValueError,report.replay,*args)
        connect.assert_not_called()
        run.assert_not_called()

    @patch.object(registry.sys,"argv",["registry"])
    @patch.object(registry, "event_context", new=lambda env: {})
    @patch.object(registry,"verify_request",return_value=E)
    @patch.object(registry,"deliver")
    @patch("scripts.distribution_glama.observe")
    def test_job_output(self, observe, deliver, gate):
        self.enterContext(redirect_stdout(StringIO()))
        with TemporaryDirectory() as tmp:
            target = Path(tmp)/"summary"
            output = Path(tmp)/"output"
            self.enterContext(patch.dict(report.os.environ, GITHUB_STEP_SUMMARY=str(target),
                                         GITHUB_OUTPUT=str(output), ZC_PROOF="PRIVATE-DATA"))
            deliver.return_value = registry.Result("CONFLICT")
            self.assertRaises(ValueError,registry.main)
            observe.assert_not_called()
            self.assertIn("HOLD",target.read_text())
            deliver.return_value = registry.Result("ACTIVE","YES")
            for status in ("MISSING", "DUPLICATE", "UNAVAILABLE", "STALE"):
                target.write_text("")
                observe.return_value = report.Observation(status)
                self.assertRaises(ValueError, registry.main)
                text = target.read_text()
                self.assertIn("HOLD", text)
                self.assertIn("ACTIVE", text)
                self.assertIn(status, text)
                self.assertFalse(output.exists())
            observe.return_value = report.Observation("VISIBLE")
            registry.main()
            self.assertEqual(output.read_text(), "visible=UNVERIFIED\n")
            self.assertIn("CONNECTOR VISIBLE", target.read_text())
            self.assertIn("version UNVERIFIED", target.read_text())
            output.write_text("")
            observe.return_value = report.Observation("VISIBLE","VERIFIED")
            registry.main()
            self.assertEqual(output.read_text(),"visible=VERIFIED\n")
            self.assertNotIn("PRIVATE-DATA",target.read_text())

    @patch.object(registry.sys, "argv", ["registry"])
    @patch.object(registry, "event_context", new=lambda env: {})
    @patch.object(registry, "verify_request", return_value=E)
    @patch.object(registry, "deliver", return_value=registry.Result("ACTIVE", "YES"))
    @patch("scripts.distribution_glama.observe")
    def test_mismatch_alert_redacts_untrusted_version(self, observe, deliver, gate):
        body = PAGE + "<dt>Version</dt><dd>UNTRUSTED-CANARY</dd>"
        observe.return_value = report.parse(body.encode(), E.version)
        with TemporaryDirectory() as tmp, redirect_stdout(StringIO()) as alerts:
            target = Path(tmp) / "summary"
            output = Path(tmp) / "output"
            with patch.dict(report.os.environ, GITHUB_STEP_SUMMARY=str(target), GITHUB_OUTPUT=str(output)):
                self.assertRaises(ValueError, registry.main)
            summary = target.read_text()
            self.assertIn("STALE", summary)
            self.assertIn("MISMATCH", summary)
            self.assertNotIn("UNTRUSTED-CANARY", summary + alerts.getvalue())
            self.assertIn("::error::", alerts.getvalue())
            self.assertFalse(output.exists())
            deliver.assert_called_once_with(E)
            observe.assert_called_once_with(E.version)
