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
            observe.return_value = report.Observation("VISIBLE")
            registry.main()
            self.assertIn("PENDING",target.read_text())
            self.assertFalse(output.exists())
            observe.return_value = report.Observation("VISIBLE","VERIFIED")
            registry.main()
            self.assertEqual(output.read_text(),"visible=yes\n")
            self.assertNotIn("PRIVATE-DATA",target.read_text())
