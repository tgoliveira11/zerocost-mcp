import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from types import SimpleNamespace
from scripts import distribution_gate as g, publish_handover as launcher
from scripts.distribution_manifest import verify
from scripts import reconcile_release as owner
from test_distribution_manifest import sample, SHA

OLD = "b" * 40
RUN = dict(id=11, run_attempt=1, display_title="Release publish at "+SHA, head_branch="main",
           head_sha=SHA, event="workflow_dispatch", conclusion="success", path=".github/workflows/release.yml",
           actor=dict(id=46231393), triggering_actor=dict(id=46231393))
WRITER = dict(RUN, id=12, path=".github/workflows/distribution.yml", display_title="Distribution at "+SHA)
ENV = dict(GITHUB_SHA=SHA, GITHUB_ACTOR=g.OWNER, GITHUB_TRIGGERING_ACTOR=g.OWNER,
           GITHUB_REPOSITORY=g.REPO, GITHUB_REPOSITORY_ID="1499972621", GITHUB_REF="refs/heads/main",
           GITHUB_EVENT_NAME="workflow_dispatch", GITHUB_RUN_ATTEMPT="1", GITHUB_RUN_ID="12",
           GITHUB_WORKFLOW_REF=f"{g.REPO}/.github/workflows/distribution.yml@refs/heads/main",
           GITHUB_ACTOR_ID="46231393", GITHUB_WORKFLOW_SHA=SHA,
           ZC_DISTRIBUTION="automatic-v2", ZC_DISTRIBUTION_POLICY=g.POLICY)


class Gate(TestCase):
    def setUp(self):
        self.tmp = Path(self.enterContext(TemporaryDirectory()))
        (self.tmp / ".zerocost-mcp-owner").mkdir(mode=0o700)
        self.enterContext(patch.object(Path, "home", return_value=self.tmp))
        self.enterContext(patch.object(launcher, "credential", return_value="offline-only"))
        self.enterContext(patch.object(launcher.git, "published", return_value=[{},{}]))
        self.enterContext(patch.object(launcher, "published_sha", return_value=OLD))
        self.enterContext(patch.object(launcher, "validate_identity"))
        self.enabled = self.enterContext(patch.object(g, "configured", return_value=True))
        self.guard = self.enterContext(patch.object(g, "preflight"))
        self.jobs = self.enterContext(patch.object(g, "github"))
        self.clock = self.enterContext(patch.object(g.time, "time", return_value=1800000000))
        self.enterContext(patch.object(g.time, "sleep"))
        self.current = self.enterContext(patch.object(g, "current"))
        self.source = [RUN]
        self.attempts = []
        self.enterContext(patch.object(g, "runs", side_effect=lambda workflow, sha:
                                     self.attempts if workflow == g.WORKFLOW else self.source))
        self.run = self.enterContext(patch.object(g.subprocess, "run", return_value=SimpleNamespace(
            stdout=f"https://github.com/{g.REPO}/actions/runs/12")))
        self.state = self.enterContext(patch.object(owner, "call", return_value=dict(
            phase="confirmed", primary=SHA, previous=OLD, candidate=SHA, releaseId=5)))
        self.live = self.enterContext(patch.object(owner, "production", return_value=SHA))
        self.promotion("v1.9.0-rc.1")

    def promotion(self, tag):
        row, _, _, archive, sums = sample(tag)
        self.record = self.current.return_value = verify(*sample(tag))
        (self.tmp / row["assets"][0]["name"]).write_bytes(archive)
        (self.tmp / "SHA256SUMS").write_bytes(sums)
        event = self.tmp / "event"
        inputs = launcher.signed_inputs(OLD, SHA, tag[1:], 1800000250)
        event.write_text(json.dumps(dict(inputs=inputs)))
        marker = g.marker(row, SHA, self.tmp, dict(GITHUB_EVENT_PATH=str(event), GITHUB_RUN_ID="11"))
        self.assertNotIn(inputs["stage"], marker)
        self.jobs.return_value = json.dumps(dict(jobs=[
            dict(head_sha=SHA, name="release", conclusion="success",
                 steps=[dict(name="Production ref advanced", conclusion="success")]),
            dict(head_sha=SHA, name="Distribution " + marker, conclusion="success", steps=[])]))

    def dispatch(self):
        self.assertTrue(g.launch(SHA).endswith("/12"))
        self.attempts.append(WRITER)
        inputs = json.loads(self.run.call_args.kwargs["input"])
        self.assertEqual(set(inputs), {"release_id","expiry","proof","source"})
        event = self.tmp / "distribution-event"
        body = dict(inputs=inputs, sender=dict(id=46231393), repository=dict(id=1499972621, private=False))
        event.write_text(json.dumps(body))
        env = g.event_context(dict(ENV, GITHUB_EVENT_PATH=str(event)))
        del env["GITHUB_EVENT_PATH"]
        body["repository"]["private"] = True
        event.write_text(json.dumps(body))
        self.assertRaises(ValueError, g.event_context, dict(ENV, GITHUB_EVENT_PATH=str(event)))
        self.assertEqual(g.authorize(env), self.record)
        env["ZC_VERIFIED"] = g.ticket(self.record, env)
        self.assertEqual(g.verify_request(env), self.record)
        return env

    def test_stable(self):
        self.promotion("v2.0.0")
        self.dispatch()

    def test_delayed_indexing(self):
        env = self.dispatch()
        with patch.object(g, "runs", side_effect=[[RUN], [], [], [WRITER]]):
            self.assertEqual(g.authorize(env), self.record)

    def test_once(self):
        env = self.dispatch()
        self.assertIn("Prior", g.launch(SHA))
        self.run.assert_called_once()
        for key in env:
            if key != "ZC_VERIFIED":
                self.assertRaises(ValueError, g.authorize, dict(env, **{key:"0"}))
            self.assertRaises(ValueError, g.verify_request, dict(env, **{key:"0"}))
        for event in ("push","pull_request","release","prepare","tag","noop"):
            self.assertRaises(ValueError, g.authorize, dict(env,GITHUB_EVENT_NAME=event))
        self.attempts.append(WRITER)
        self.assertRaises(ValueError, g.authorize, env)
        self.clock.return_value += 850
        self.assertRaises(ValueError, g.verify_request, env)

    def test_preconditions(self):
        for state in ("staged", "rolled_back", "stable"):
            self.state.return_value["phase"] = state
            self.assertRaises(ValueError, g.launch, SHA)
        self.state.return_value["phase"] = "confirmed"
        self.live.return_value = "different"
        self.assertRaises(ValueError, g.launch, SHA)
        self.live.return_value = SHA
        self.state.return_value["previous"] = "c"*40
        self.assertRaises(ValueError, g.launch, SHA)
        self.run.assert_not_called()

    def test_noop_and_prepare_are_not_promotion(self):
        for delta in (dict(display_title="Release prepare at "+SHA),dict(conclusion="failure"),
                      dict(run_attempt=2),dict(path="other"),dict(actor=dict(id=1))):
            self.source = [dict(RUN,**delta)]
            self.assertRaises(ValueError, g.launch, SHA)
        self.source = [RUN]
        self.jobs.return_value = self.jobs.return_value.replace('"conclusion": "success"', '"conclusion": "skipped"')
        self.assertRaises(ValueError, g.launch, SHA)
        self.run.assert_not_called()

    def test_unknown_dispatch_never_replays_even_if_github_lags(self):
        self.run.side_effect = TimeoutError()
        self.assertRaises(TimeoutError, g.launch, SHA)
        self.assertRaises(FileExistsError, g.launch, SHA)
        self.run.assert_called_once()

    def test_reconcile_response_loss(self):
        def dispatch(*args, **kwargs):
            self.attempts.append(WRITER)
            raise TimeoutError()
        self.run.side_effect = dispatch
        self.assertTrue(g.launch(SHA).endswith("/12"))
        self.run.assert_called_once()

    @patch.object(launcher, "publish")
    def test_permanent(self, publish):
        self.enabled.return_value = False
        launcher.orchestrate(SHA)
        self.guard.assert_not_called()
        self.run.assert_not_called()
        self.enabled.return_value = True
        publish.return_value = "Already confirmed"
        launcher.orchestrate(SHA)
        self.run.assert_not_called()
        launcher.orchestrate(SHA, resume=True)
        self.run.assert_called_once()

    @patch.object(launcher, "publish", return_value="Confirmed exact revision on both production aliases")
    def test_no_flag(self, publish):
        launcher.orchestrate(SHA)
        self.run.assert_called_once()

    def test_kill_before_post(self):
        self.enabled.side_effect = [True, False]
        self.assertRaises(ValueError, g.launch, SHA)
        self.run.assert_not_called()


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

    @patch.object(g, "policy_preflight")
    @patch.object(g, "github")
    def test_automatic_environment(self, read, policy):
        evidence = [
            dict(id=1499972621, visibility="public"),
            dict(name=g.ENVIRONMENT, can_admins_bypass=False,
                 deployment_branch_policy=dict(custom_branch_policies=True, protected_branches=False),
                 protection_rules=[dict(type="branch_policy")]),
            dict(total_count=1, branch_policies=[dict(type="branch", name="main")]),
            dict(total_count=0)]
        read.side_effect = [json.dumps(item).encode() for item in evidence]
        g.preflight()
        for i, changes in [(0,dict(visibility="private")), (1,dict(can_admins_bypass=True)),
                           (1,dict(protection_rules=[dict(type="required_reviewers")])),
                           (2,dict(branch_policies=[dict(type="tag", name="main")])),
                           (2,dict(branch_policies=[dict(type="branch", name="*")])),
                           (3,dict(total_count=1))]:
            altered = evidence.copy()
            altered[i] = dict(altered[i], **changes)
            read.side_effect = [json.dumps(item).encode() for item in altered]
            self.assertRaises(ValueError, g.preflight)

    @patch.object(g, "github")
    def test_standing_switches(self, read):
        for value, policy, allowed in [("automatic-v2",g.POLICY,True),("enabled-v1",g.POLICY,False),
                                       ("automatic-v2","",False),("",g.POLICY,False)]:
            read.return_value = json.dumps(dict(total_count=2, variables=[
                dict(name="ZC_DISTRIBUTION",value=value), dict(name="ZC_DISTRIBUTION_POLICY",value=policy)]))
            self.assertIs(g.configured(), allowed)
