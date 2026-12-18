"""Synthetic owner launcher and Actions fixtures. No external process or request."""
import hmac
import json
import os
from unittest import TestCase
from unittest.mock import patch

from scripts import publish_handover as launcher

OLD = "a" * 40
HEAD = "b" * 40
OTHER = "c" * 40
SECRET = "e" * 64
NOW = 1800000000
VERSION = "1.7.0-rc.1"
REPO = "tgoliveira11/zerocost-mcp"
OWNER = {"id": 46231393, "login": "tgoliveira11"}
REPOSITORY = {"id": 1499972621, "owner": OWNER, "default_branch": "main", "full_name": REPO}
RUN = dict(run_attempt=1, id=456, head_sha=HEAD, head_branch="main", event="workflow_dispatch",
           path=".github/workflows/release.yml", actor=OWNER, triggering_actor=OWNER,
           status="completed", conclusion="success")
RELEASE = dict(id=7, target_commitish=HEAD, tag_name="v" + VERSION,
               name="v" + VERSION, prerelease=True, draft=False, published_at="2026-12-17T12:00:00Z",
               author={"login": "github-actions[bot]", "id": 41898282})
PRIOR = dict(RELEASE, id=6, tag_name="v1.6.0-rc.1", name="v1.6.0-rc.1", target_commitish=OLD)
STABLE = dict(phase="stable", primary=OLD, candidate=None, previous=None, expiresAt=0, releaseId=0)
STAGED = dict(STABLE, phase="staged", candidate=HEAD, previous=OLD, releaseId=7)
CONFIRMED = dict(STAGED, phase="confirmed", primary=HEAD, expiresAt=(NOW+1800)*1000)


class Launcher(TestCase):
    def setUp(self):
        def mock(target, name, **kwargs):
            return self.enterContext(patch.object(target, name, **kwargs))

        self.enterContext(patch.dict(os.environ, {"GITHUB_EVENT_PATH": "mock"}, clear=True))
        mock(launcher.time, "time", return_value=NOW)
        self.sleep = mock(launcher.time, "sleep")
        self.credential = mock(launcher, "credential", return_value=SECRET)
        self.call = mock(launcher, "call", side_effect=[STABLE, STAGED])
        self.production = mock(launcher, "production", side_effect=[OLD, HEAD])
        self.recover = mock(launcher, "recover")
        self.https = mock(launcher, "HTTPSConnection")
        self.process = mock(launcher.subprocess, "run")
        self.process.return_value.stdout = f"https://github.com/{REPO}/actions/runs/456\n"
        self.output = self.enterContext(patch("builtins.print"))
        self.api = mock(launcher, "api", side_effect=[OWNER, REPOSITORY, RUN])
        self.run = mock(launcher.git, "run", side_effect=[HEAD, ""])
        self.current = mock(launcher.git, "current")
        self.published = mock(launcher.git, "published", side_effect=[[PRIOR], [RELEASE, PRIOR]])
        mock(launcher.git, "verify", return_value=(VERSION, "notes"))
        self.branch = OLD
        self.tags = {"tags/" + PRIOR["tag_name"]: OLD, "tags/" + RELEASE["tag_name"]: HEAD}

        def reference(path):
            if path == "heads/vercel-production":
                return HEAD if self.process.called else self.branch
            return self.tags[path]

        self.reference = mock(launcher.git, "reference", side_effect=reference)

    def test_exact_dispatch_payload_and_confirm_only_after_both_aliases(self):
        self.production.side_effect = [OLD, OLD, HEAD]
        launcher.publish(HEAD)
        self.process.assert_called_once()
        args, opts = self.process.call_args
        self.assertEqual(args[0], ["gh", "workflow", "run", "release.yml", "--repo", REPO,
                                   "--ref", "main", "--json"])
        inputs = json.loads(opts["input"])
        self.assertEqual(set(inputs), {"operation", "stage", "expires", "preflight"})
        self.assertEqual(inputs["operation"], "publish")
        self.assertEqual(inputs["expires"], str(NOW + 900))
        for action in ("preflight", "stage"):
            text = f"zc-release-v1|{REPO}|{OLD}|{HEAD}|{VERSION}|{NOW + 900}|{action}"
            self.assertEqual(inputs[action], hmac.digest(SECRET.encode(), text.encode(), "sha256").hex())
            self.assertNotIn(inputs[action], str(self.output.call_args_list))
        self.assertNotIn(SECRET, str(self.process.call_args))
        self.assertEqual(self.production.call_count, 3)
        self.recover.assert_called_once_with("confirm", HEAD)
        self.assertTrue(all(c.args == ("inspect",) for c in self.call.call_args_list))

    def test_worker_gets_only_scoped_proof_and_empty_post(self):
        inputs = launcher.signed_inputs(OLD, HEAD, VERSION, NOW + 500)
        event = dict(inputs=inputs, sender=OWNER, repository=REPOSITORY)
        conn = self.https.return_value
        conn.getresponse.return_value.status = 204
        for action in ("preflight", "stage"):
            with patch.object(launcher.Path, "read_text", return_value=json.dumps(event)):
                launcher.request(action, OLD, HEAD, VERSION)
            self.https.assert_called_with("zerocost-fleet.tgoliveira11.workers.dev", timeout=20)
            args, kwargs = conn.request.call_args
            self.assertEqual(args, ("POST", f"/publication/{action}"))
            self.assertEqual(kwargs["body"], b"")
            self.assertEqual(kwargs["headers"]["x-authorization-proof"], inputs[action])
            self.assertEqual(kwargs["headers"]["x-release-sha"], OLD)
            self.assertEqual(kwargs["headers"]["x-candidate-sha"], HEAD)
            self.assertNotIn(SECRET, str(kwargs))
        conn.getresponse.return_value.status = 302
        with patch.object(launcher.Path, "read_text", return_value=json.dumps(event)):
            with self.assertRaises(ValueError):
                launcher.request("stage", OLD, HEAD, VERSION)
        self.assertEqual(conn.close.call_count, 3)

    def test_untrusted_event_and_expiry_fail_before_worker_call(self):
        inputs = launcher.signed_inputs(OLD, HEAD, VERSION, NOW + 500)
        base = dict(inputs=inputs, sender=OWNER, repository=REPOSITORY)
        for event in (dict(base, sender={"id": 0}), dict(base, repository={"id": 0}),
                      *(dict(base, inputs={**inputs, **change}) for change in (
                          dict(operation="prepare"), dict(preflight="invalid"),
                          dict(expires=str(NOW + 90)), dict(expires=str(NOW + 901))))):
            with patch.object(launcher.Path, "read_text", return_value=json.dumps(event)):
                with self.assertRaises(ValueError):
                    launcher.request("preflight", OLD, HEAD, VERSION)
        self.https.assert_not_called()

    def test_dirty_checkout_wrong_identity_or_revision_never_dispatches(self):
        for user, repo, head, dirty in (
                (dict(OWNER, id=1), REPOSITORY, HEAD, ""),
                (OWNER, dict(REPOSITORY, default_branch="dev"), HEAD, ""),
                (OWNER, REPOSITORY, "not-a-sha", ""),
                (OWNER, REPOSITORY, OTHER, ""),
                (OWNER, REPOSITORY, HEAD, " M changed")):
            self.api.side_effect = [user, repo]
            self.run.side_effect = [HEAD, dirty]
            with self.assertRaises(ValueError):
                launcher.publish(head)
        self.process.assert_not_called()
        self.credential.assert_not_called()
        self.recover.assert_not_called()

    def test_interrupted_publication_resumes_approved_staged_pair(self):
        self.published.side_effect = [[RELEASE, PRIOR], [RELEASE, PRIOR]]
        self.call.side_effect = [STAGED, STAGED]
        launcher.publish(HEAD)
        self.process.assert_called_once()
        self.recover.assert_called_once_with("confirm", HEAD)

    def test_promoted_retry_only_observes_and_confirms(self):
        self.published.side_effect = [[RELEASE, PRIOR], [RELEASE, PRIOR]]
        self.branch = HEAD
        self.call.side_effect = [STAGED, STAGED]
        launcher.publish(HEAD)
        self.process.assert_not_called()
        self.recover.assert_called_once_with("confirm", HEAD)

    def test_confirmed_retry_does_not_extend_overlap(self):
        self.published.side_effect = [[RELEASE, PRIOR], [RELEASE, PRIOR]]
        self.branch = HEAD
        self.production.side_effect = [HEAD]
        self.call.side_effect = [CONFIRMED, CONFIRMED]
        launcher.publish(HEAD)
        self.process.assert_not_called()
        self.recover.assert_not_called()

    def test_confirmed_retry_refuses_drift_before_success(self):
        self.branch = HEAD
        for release, pair, tag in (
                (RELEASE, CONFIRMED, OTHER),
                (dict(RELEASE, author=dict(login="other", id=1)), CONFIRMED, HEAD),
                (dict(RELEASE, target_commitish=OTHER), CONFIRMED, HEAD),
                (RELEASE, dict(CONFIRMED, releaseId=8), HEAD)):
            with self.subTest(release=release, pair=pair, tag=tag):
                self.run.side_effect = [HEAD, ""]
                self.api.side_effect = [OWNER, REPOSITORY]
                self.published.side_effect = [[release, PRIOR], [release, PRIOR]]
                self.production.side_effect = [HEAD]
                self.call.side_effect = [pair, pair]
                self.tags["tags/" + RELEASE["tag_name"]] = tag
                with self.assertRaises(ValueError):
                    launcher.publish(HEAD)
                self.process.assert_not_called()
                self.recover.assert_not_called()

    def test_unrelated_production_alias_prevents_dispatch(self):
        self.production.side_effect = [OTHER]
        with self.assertRaises(ValueError):
            launcher.publish(HEAD)
        self.process.assert_not_called()
        self.recover.assert_not_called()

    def test_readback_drift_never_confirms(self):
        self.tags["tags/" + RELEASE["tag_name"]] = OTHER
        with self.assertRaises(ValueError):
            launcher.publish(HEAD)
        self.recover.assert_not_called()

    def test_ambiguous_run_and_timeout_never_retry_or_confirm(self):
        self.process.return_value.stdout = ""
        with self.assertRaises(ValueError):
            launcher.publish(HEAD)
        self.process.assert_called_once()
        self.recover.assert_not_called()

    def test_network_timeout_releases_worker_connection_and_stops_dispatch(self):
        event = dict(inputs=launcher.signed_inputs(OLD, HEAD, VERSION, NOW + 500),
                     sender=OWNER, repository=REPOSITORY)
        conn = self.https.return_value
        conn.getresponse.side_effect = TimeoutError()
        with patch.object(launcher.Path, "read_text", return_value=json.dumps(event)):
            with self.assertRaises(TimeoutError):
                launcher.request("stage", OLD, HEAD, VERSION)
        conn.close.assert_called_once()
        self.process.assert_not_called()
        self.recover.assert_not_called()

    def test_run_mismatch_and_timeout(self):
        for change in (dict(run_attempt=2), dict(head_sha=OTHER), dict(head_branch="dev"), dict(triggering_actor={"id": 1}),
                       dict(conclusion="failure"), dict(event="push"), dict(path="other.yml")):
            self.api.side_effect = [{**RUN, **change}]
            with self.assertRaises(ValueError):
                launcher.await_run("456", HEAD)
        self.api.side_effect = None
        self.api.return_value = dict(RUN, status="queued")
        with self.assertRaises(TimeoutError):
            launcher.await_run("456", HEAD)
        self.recover.assert_not_called()

    def test_production_timeout_leaves_staging_intact(self):
        self.production.side_effect = None
        self.production.return_value = OLD
        with self.assertRaises(TimeoutError):
            launcher.publish(HEAD)
        self.process.assert_called_once()
        self.recover.assert_not_called()

    def test_forward_release_after_rollback_signs_both_serving_and_branch_revisions(self):
        rollback = dict(phase="rolled_back", primary=OTHER, previous=OTHER,
                        candidate=OLD, releaseId=PRIOR["id"], expiresAt=NOW*1000)
        self.call.side_effect = [rollback, dict(STAGED, primary=OTHER, previous=OTHER)]
        self.production.side_effect = [OTHER, OTHER, HEAD]
        launcher.publish(HEAD)
        self.recover.assert_called_once_with("confirm", HEAD)
        self.process.assert_called_once()
        inputs = json.loads(self.process.call_args.kwargs["input"])
        self.assertEqual(inputs["serving"], OTHER)
        event = dict(inputs=inputs, sender=OWNER, repository=REPOSITORY)
        conn = self.https.return_value
        conn.getresponse.return_value.status = 204
        for action in ("preflight", "stage"):
            text = f"zc-release-v1|{REPO}|{OTHER}|{HEAD}|{VERSION}|{NOW + 900}|{action}|{OLD}"
            proof = hmac.digest(SECRET.encode(), text.encode(), "sha256").hex()
            self.assertEqual(inputs[action], proof)
            with patch.object(launcher.Path, "read_text", return_value=json.dumps(event)):
                launcher.request(action, OLD, HEAD, VERSION)
            headers = conn.request.call_args.kwargs["headers"]
            self.assertEqual(headers["x-authorization-proof"], proof)
            self.assertEqual(headers["x-release-sha"], OTHER)
            self.assertEqual(headers["x-production-sha"], OLD)
            self.assertEqual(headers["x-candidate-sha"], HEAD)

    def test_rollback_grace_drift_or_unrecognized_primary_denies_new_publication(self):
        rollback = dict(phase="rolled_back", primary=OTHER, previous=OTHER,
                        candidate=OLD, releaseId=PRIOR["id"], expiresAt=NOW*1000)
        for change in (dict(expiresAt=NOW*1000+1), dict(previous=OLD), dict(candidate=HEAD),
                       dict(releaseId=99), dict(phase="stable")):
            with self.subTest(change=change):
                self.run.side_effect = [HEAD, ""]
                self.api.side_effect = [OWNER, REPOSITORY]
                self.published.side_effect = [[PRIOR]]
                self.call.side_effect = [{**rollback, **change}]
                self.production.side_effect = [OTHER]
                with self.assertRaises(ValueError):
                    launcher.publish(HEAD)
                self.process.assert_not_called()
                self.recover.assert_not_called()

    def test_forward_retry_after_rollback_resumes_only_matching_staged_candidate(self):
        pair = dict(STAGED, primary=OTHER, previous=OTHER)
        self.call.side_effect = [pair, pair]
        self.production.side_effect = [OTHER, HEAD]
        self.published.side_effect = [[RELEASE, PRIOR], [RELEASE, PRIOR]]
        launcher.publish(HEAD)
        self.process.assert_called_once()
        self.recover.assert_called_once_with("confirm", HEAD)
        self.assertEqual(json.loads(self.process.call_args.kwargs["input"])["serving"], OTHER)

    def test_candidate_in_flight_requires_fresh_ready_evidence(self):
        self.production.side_effect = [OLD, launcher.DeploymentPending(HEAD), HEAD]
        launcher.publish(HEAD)
        self.sleep.assert_called_once_with(15)
        self.process.assert_called_once()
        self.recover.assert_called_once_with("confirm", HEAD)

    def test_pending_drift_aborts(self):
        self.production.side_effect = [OLD, launcher.DeploymentPending(OTHER)]
        with self.assertRaises(ValueError):
            launcher.publish(HEAD)
        self.recover.assert_not_called()
        self.sleep.assert_not_called()

    def test_lost_confirmation_requires_exact_readback(self):
        self.call.side_effect = [STABLE, STAGED, CONFIRMED]
        self.production.side_effect = [OLD, HEAD, HEAD]
        self.recover.side_effect = TimeoutError()
        self.assertEqual(launcher.publish(HEAD), "Confirmed exact revision on both production aliases")
        self.process.assert_called_once()
        self.recover.assert_called_once_with("confirm", HEAD)
        self.assertTrue(all(c.args == ("inspect",) for c in self.call.call_args_list))

    def test_ambiguous_confirmation_never_repeats_write(self):
        self.recover.side_effect = ConnectionError()
        for change in (dict(phase="staged"), dict(previous=OTHER), dict(primary=OTHER),
                       dict(candidate=OTHER), dict(releaseId=8), dict(expiresAt=0)):
            self.recover.reset_mock()
            self.call.side_effect = [{**CONFIRMED, **change}]
            with self.assertRaises(ValueError):
                launcher.confirm_staged(STAGED)
            self.recover.assert_called_once_with("confirm", HEAD)
        self.process.assert_not_called()


class Visibility(TestCase):
    def test_short_lived_404_retries_only_exact_read(self):
        failure = launcher.subprocess.CalledProcessError(1, "gh", output="HTTP/2.0 404 Not Found\n")
        success = "HTTP/2.0 200 OK\nX: test\n\n" + json.dumps(RUN)
        with patch.object(launcher.subprocess, "check_output", side_effect=[failure, success]) as read, \
                patch.object(launcher.time, "sleep") as sleep:
            launcher.await_run("456", HEAD)
            self.assertEqual(read.call_count, 2)
            self.assertEqual(read.call_args_list[0], read.call_args_list[1])
            self.assertEqual(read.call_args.args[0][-1], f"repos/{REPO}/actions/runs/456")
            sleep.assert_called_once_with(1)

    def test_visibility_exhaustion_and_other_errors(self):
        for status, attempts in ((404, 4), (403, 1), (502, 1)):
            failure = launcher.subprocess.CalledProcessError(1, "gh", output=f"HTTP/2.0 {status} error\n")
            with patch.object(launcher.subprocess, "check_output", side_effect=failure) as read, \
                    patch.object(launcher.time, "sleep") as sleep:
                with self.assertRaises(launcher.subprocess.CalledProcessError):
                    launcher.await_run("456", HEAD)
                self.assertEqual(read.call_count, attempts)
                self.assertEqual(sleep.call_count, attempts - 1)
