import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from types import SimpleNamespace
from scripts import distribution_gate as g
from scripts.distribution_manifest import verify
from scripts import reconcile_release as owner
from test_distribution_manifest import sample, SHA

E = verify(*sample())
RUN = dict(id=11, run_attempt=1, display_title="Release publish at "+SHA, head_branch="main", head_sha=SHA, event="workflow_dispatch", conclusion="success",
           actor=dict(id=46231393), triggering_actor=dict(id=46231393))
ENV = dict(GITHUB_SHA=SHA, GITHUB_ACTOR=g.OWNER, GITHUB_TRIGGERING_ACTOR=g.OWNER,
           GITHUB_REPOSITORY=g.REPO, GITHUB_REPOSITORY_ID="1499972621", GITHUB_REF="refs/heads/main",
           GITHUB_EVENT_NAME="workflow_dispatch", GITHUB_RUN_ATTEMPT="1", GITHUB_RUN_ID="11",
           GITHUB_WORKFLOW_REF=f"{g.REPO}/.github/workflows/distribution.yml@refs/heads/main",
           ZC_EXPIRY="1250", ZC_RELEASE_ID="5", ZC_SIGNER="fixture", ZC_PROOF="fixture",
           ZC_DISTRIBUTION="enabled-v1", ZC_DISTRIBUTION_POLICY=g.POLICY)


class Gate(TestCase):
    def setUp(self):
        tmp = Path(self.enterContext(TemporaryDirectory()))
        (tmp / ".zerocost-mcp-owner").mkdir(mode=0o700)
        self.enterContext(patch.object(Path, "home", return_value=tmp))
        self.jobs = self.enterContext(patch.object(g, "github", return_value=json.dumps({"jobs":[dict(
            head_sha=SHA, conclusion="success", steps=[dict(name="Production ref advanced", conclusion="success")])]})))
        self.enterContext(patch.dict(g.os.environ, ENV))
        self.enterContext(patch.object(g.time, "time", return_value=1000))
        self.enterContext(patch.object(g, "current", return_value=E))
        self.runs = self.enterContext(patch.object(g, "runs", return_value=[RUN]))
        self.verify = self.enterContext(patch.object(g, "verify"))
        self.sign = self.enterContext(patch.object(g, "sign", return_value="proof"))
        self.run = self.enterContext(patch.object(g.subprocess, "run", return_value=SimpleNamespace(
            stdout=f"https://github.com/{g.REPO}/actions/runs/11")))
        self.state = self.enterContext(patch.object(owner, "call", return_value=dict(
            phase="confirmed", primary=SHA, candidate=SHA, releaseId=5)))
        self.live = self.enterContext(patch.object(owner, "production", return_value=SHA))

    def test_once(self):
        self.runs.side_effect = [[RUN], [], [RUN], [RUN]]
        self.assertTrue(g.launch(SHA).endswith("/11"))
        self.assertIn("Prior", g.launch(SHA))
        self.run.assert_called_once()
        signed = json.loads(self.sign.call_args.args[0])
        self.assertLessEqual({"action","repo","url","release_id","tag","sha","archive","manifest","policy","expires"}, signed.keys())
        self.assertEqual(set(json.loads(self.run.call_args.kwargs["input"])), {"release_id","expiry","proof"})

    def test_preconditions(self):
        for state in ("staged", "rolled_back", "stable"):
            self.state.return_value["phase"] = state
            self.assertRaises(ValueError, g.launch, SHA)
        self.state.return_value["phase"] = "confirmed"
        self.live.return_value = "different"
        self.assertRaises(ValueError, g.launch, SHA)
        self.runs.return_value = [dict(RUN, conclusion="failure")]
        self.assertRaises(ValueError, g.launch, SHA)
        self.run.assert_not_called()

    def test_actions(self):
        self.assertEqual(g.authorize(ENV), E)
        for key in ENV:
            if key in ("ZC_PROOF","ZC_SIGNER","GITHUB_SHA"):
                continue
            self.assertRaises(ValueError, g.authorize, dict(ENV, **{key:"0"}))
        for event in ("push","pull_request","release","prepare","tag","noop"):
            self.assertRaises(ValueError, g.authorize, dict(ENV,GITHUB_EVENT_NAME=event))
        self.runs.return_value = [RUN,RUN]
        self.assertRaises(ValueError, g.authorize, ENV)
        self.verify.side_effect = ValueError()
        self.assertRaises(ValueError, g.authorize, ENV)

    def test_noop_and_prepare_are_not_promotion(self):
        self.runs.return_value = [dict(RUN,display_title="Release prepare at "+SHA)]
        self.assertRaises(ValueError, g.launch, SHA)
        self.runs.return_value = [RUN,dict(RUN,id=12,conclusion="failure")]
        self.assertRaises(ValueError, g.launch, SHA)
        self.runs.return_value = [RUN]
        self.jobs.return_value = self.jobs.return_value.replace('"conclusion": "success"', '"conclusion": "skipped"')
        self.assertRaises(ValueError, g.launch, SHA)
        self.run.assert_not_called()

    def test_unknown_dispatch_never_replays_even_if_github_lags(self):
        self.runs.side_effect = [[RUN], [], [RUN], []]
        self.run.side_effect = TimeoutError()
        self.assertRaises(TimeoutError, g.launch, SHA)
        self.assertRaises(FileExistsError, g.launch, SHA)
        self.run.assert_called_once()


class Policy(TestCase):
    @patch.object(g, "github")
    def test_repository_policy(self, read):
        selected = b'{"enabled":true,"allowed_actions":"selected"}'
        owned = b'{"github_owned_allowed":true}'
        read.side_effect = [selected,owned]
        g.policy_preflight()
        for values in [[b'{}'], [b'{"enabled":true,"allowed_actions":"all"}'], [selected,b'{}']]:
            read.side_effect = values
            self.assertRaises(ValueError,g.policy_preflight)
        with patch.object(Path, "read_text", return_value="- uses: thirdparty/install@main"):
            read.side_effect = [selected,owned]
            self.assertRaises(ValueError,g.policy_preflight)
