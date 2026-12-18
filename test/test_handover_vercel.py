"""Synthetic metadata only. Never invoke an installed CLI in this suite."""
import json
import os
import subprocess
from copy import deepcopy
from unittest import TestCase
from unittest.mock import patch

from scripts import handover_vercel as verifier

TEAM = "team_hidden"
PROJECT = "prj_hidden"
DEPLOY = "dpl_hidden"
SHA = "d" * 40
META = dict(githubCommitSha=SHA, githubCommitOrg="tgoliveira11",
            githubCommitRepo="zerocost-mcp", githubCommitRef="vercel-production")
TARGET = dict(id=DEPLOY, meta=META)
CURRENT = dict(id=PROJECT, accountId=TEAM, name="zerocost-mcp", targets={"production": TARGET})
DETAILS = dict(id=DEPLOY, name="zerocost-mcp", projectId=PROJECT, target="production",
               readyState="READY", meta=META,
               alias=["zerocost-mcp.vercel.app", "zerocost.tgoliveira11.tech"],
               env=["ZEROCOST_FLEET", "ZEROCOST_FLEET_ORIGIN", "ZEROCOST_FLEET_TOKEN",
                    "ZEROCOST_FLEET_SHA", "CANARY"])


class HandoverVercel(TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {"HANDOVER_TEAM": TEAM,
                                                "HANDOVER_PROJECT": PROJECT}, clear=True))
        self.run_cli = self.enterContext(patch.object(verifier.subprocess, "run"))

    def query(self, project=CURRENT, details=DETAILS):
        self.run_cli.side_effect = [
            subprocess.CompletedProcess([], 0, stdout=json.dumps(item).encode())
            for item in (project, details)]
        return verifier.production()

    def denied(self, project=CURRENT, details=DETAILS):
        with self.assertRaises(ValueError) as caught:
            self.query(project, details)
        self.assertNotRegex(str(caught.exception), "hidden|CANARY|zerocost")
        self.assertIsNone(caught.exception.__context__)

    def test_scoped_metadata_only(self):
        os.environ["OPS_OWNER"] = "CANARY"
        self.assertEqual(self.query(), SHA)
        self.assertEqual(len(self.run_cli.call_args_list), 2)
        for call, path in zip(self.run_cli.call_args_list,
                              [f"/v9/projects/{PROJECT}", f"/v13/deployments/{DEPLOY}"]):
            self.assertEqual(call.args[0], ["vercel", "api", path, "--scope", TEAM])
            self.assertEqual(call.kwargs["stderr"], subprocess.DEVNULL)
            self.assertEqual(call.kwargs["stdin"], subprocess.DEVNULL)
            self.assertEqual(call.kwargs["stdout"], subprocess.PIPE)
            self.assertTrue(call.kwargs["check"])
            self.assertNotIn("OPS_OWNER", call.kwargs["env"])
            self.assertLessEqual(call.kwargs["timeout"], 20)

    def test_bad_operator_configuration_never_invokes_cli(self):
        for key in ("HANDOVER_TEAM", "HANDOVER_PROJECT"):
            for invalid in ("", "--token", "team_abc/../../", "prj_test?secret"):
                with patch.dict(os.environ, {key: invalid}):
                    self.denied()
        self.run_cli.assert_not_called()

    def test_project_and_deployment_binding(self):
        for change in ({"accountId": "other"}, {"id": "prj_other"}, {"name": "other"},
                       {"targets": {}}, {"link": {"type": "gitlab"}},
                       {"targets": {"production": dict(TARGET, id="dpl_foo?CANARY")}},
                       {"targets": {"production": dict(TARGET, readyState="ERROR")}}):
            self.denied({**CURRENT, **change})
        for change in ({"id": "dpl_other"}, {"projectId": "prj_other"}, {"name": "other"},
                       {"readyState": "BUILDING"}, {"target": "preview"},
                       {"alias": DETAILS["alias"][:1]}, {"alias": DETAILS["alias"][1:]},
                       {"env": {}}, {"env": [{"key": "CANARY"}]}):
            self.denied(details={**DETAILS, **change})
        for key in DETAILS["env"][:4]:
            self.denied(details=dict(DETAILS, env=[k for k in DETAILS["env"] if k != key]))

    def test_source_drift_and_missing_provenance(self):
        for change in ({"githubCommitOrg": "other"}, {"githubCommitRepo": "fork"},
                       {"githubCommitRef": "main"}, {"githubCommitSha": "a" * 40},
                       {"githubCommitSha": "short"}):
            self.denied(details=dict(DETAILS, meta={**META, **change}))
        bare = {"githubCommitSha": SHA}
        project = deepcopy(CURRENT)
        project["targets"]["production"]["meta"] = bare
        self.denied(project, dict(DETAILS, meta=bare))
        self.denied(details=dict(DETAILS, gitSource={"ref": "main"}))
        self.assertEqual(self.query(dict(project, link=dict(type="github", org="tgoliveira11",
                                                           repo="zerocost-mcp")),
                                    dict(DETAILS, meta=bare, gitSource={"ref": "vercel-production"})), SHA)

    def test_no_sensitive_errors(self):
        for failure in (FileNotFoundError("CANARY"), subprocess.TimeoutExpired("CANARY", 20),
                        subprocess.CalledProcessError(1, "CANARY"),
                        subprocess.CompletedProcess([], 0, stdout=b"CANARY")):
            self.run_cli.side_effect = [failure]
            with self.assertRaisesRegex(ValueError, "^Production deployment evidence unavailable or inconsistent$"):
                verifier.production()

    def test_pending_is_never_ready_and_requires_bound_source(self):
        for change in ({"readyState": "BUILDING"}, {"readyState": "QUEUED"}, {"alias": []}):
            with self.assertRaises(verifier.DeploymentPending) as error:
                self.query(details={**DETAILS, **change})
            self.assertEqual(error.exception.sha, SHA)
        for change in ({"readyState": "ERROR"}, {"readyState": "CANCELED"},
                       {"readyState": "BUILDING", "projectId": "prj_other"},
                       {"readyState": "QUEUED", "env": []},
                       {"readyState": "BUILDING", "meta": dict(META, githubCommitRef="main")}):
            with self.assertRaises(ValueError) as error:
                self.query(details={**DETAILS, **change})
            self.assertNotIsInstance(error.exception, verifier.DeploymentPending)
