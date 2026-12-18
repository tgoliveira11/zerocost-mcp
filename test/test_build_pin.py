"""No GitHub, coordinator, account or hosted requests. Use a fresh private build."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from unittest import TestCase
from unittest.mock import patch

from scripts import build_pin as pin

SHA = "a" * 40
VERSION = "1.2.3-rc.1"
ENV = dict(VERCEL="1", VERCEL_ENV="production", VERCEL_GIT_COMMIT_REF="vercel-production",
           VERCEL_GIT_COMMIT_SHA=SHA, ZEROCOST_FLEET="operations-v1",
           ZEROCOST_FLEET_TOKEN="b" * 64, ZEROCOST_FLEET_ORIGIN="https://" + pin.HOST,
           ZEROCOST_FLEET_SHA="c" * 40, ZEROCOST_PEER_POLICY="direct-vercel-v1",
           ZEROCOST_PEER_KEY="e"*64)


class BuildPin(TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.stage = self.root / "stage"
        self.marker = self.root / "public/zerocost-release.json"
        self.marker.parent.mkdir()
        self.github = self.enterContext(patch.object(pin, "public_json"))
        self.github.return_value = {"ref": "refs/heads/vercel-production",
                                    "object": {"type": "commit", "sha": SHA}}
        self.https = self.enterContext(patch.object(pin, "HTTPSConnection"))
        self.client = self.https.return_value
        self.response = self.client.getresponse.return_value
        self.response.status = 204
        self.response.getheader.side_effect = {"x-valid-until":"0","x-peer-policy":"shared-v1"}.get
        for path in (self.root, self.stage):
            (path / "dist").mkdir(parents=True)
            (path / "api").mkdir()
            shutil.copyfile("api/index.js", path / "api/index.js")
            (path / "dist/fleet.js").write_text(pin.MARKER)
            for module in ("http", "hosted-metrics"):
                (path / f"dist/{module}.js").write_text('import { reserve } from "./fleet.js";')

    def verify(self, env=ENV):
        pin.pin_production(env, VERSION, self.root, self.stage)

    def denied(self, env=ENV):
        with self.assertRaises((ValueError, KeyError, OSError)):
            self.verify(env)
        self.assertFalse(self.marker.exists())
        self.assertEqual((self.root / "dist/fleet.js").read_text(), pin.MARKER)

    def test_invalid_context_or_stage_never_sends_credentials(self):
        for key, value in dict(VERCEL="0", VERCEL_ENV="preview", VERCEL_GIT_COMMIT_REF="main",
                               VERCEL_GIT_COMMIT_SHA="short", ZEROCOST_FLEET="enforce-v1",
                               ZEROCOST_FLEET_TOKEN="invalid",
                               ZEROCOST_FLEET_ORIGIN="https://other.invalid").items():
            self.denied({**ENV, key: value})
        (self.stage / "dist/fleet.js").write_text(pin.MARKER * 2)
        self.denied()
        self.github.assert_not_called()
        self.https.assert_not_called()

    def test_policy_gate_and_worker_capability(self):
        for key in ("ZEROCOST_PEER_KEY", "ZEROCOST_PEER_POLICY"):
            self.denied({k:v for k,v in ENV.items() if k != key})
        self.denied({**ENV, "ZEROCOST_PEER_KEY": ENV["ZEROCOST_FLEET_TOKEN"]})
        self.denied({**ENV, "ZEROCOST_PEER_WITNESS":"retired"})
        self.https.assert_not_called()
        self.response.getheader.side_effect = {"x-valid-until":"0"}.get
        self.denied()

    def test_stale_branch_or_wrong_ref_type(self):
        for key, value in (("sha", "c" * 40), ("type", "tag")):
            with patch.dict(self.github.return_value["object"], {key: value}):
                self.denied()
        self.https.assert_not_called()

    def test_redirect_expiring_grant_missing_header_and_timeout_fail_closed(self):
        for status, header in ((302, "0"), (503, "0"), (204, None), (204, "123"), (204, "0, 0")):
            self.response.status = status
            self.response.getheader.side_effect = {"x-valid-until":header,"x-peer-policy":"shared-v1"}.get
            self.denied()
        self.client.getresponse.side_effect = TimeoutError()
        self.denied()
        self.assertEqual(self.client.close.call_count, 6)

    def test_real_compiled_entry_and_stage_stay_pinned_despite_runtime_drift(self):
        subprocess.run(["node_modules/.bin/tsc", "-p", "tsconfig.build.json",
                        "--outDir", self.root / "dist"], check=True, timeout=60)
        shutil.copytree(self.root / "dist", self.stage / "dist", dirs_exist_ok=True)
        self.verify()
        self.github.assert_called_once_with("git/ref/heads/vercel-production")
        self.https.assert_called_once_with(pin.HOST, timeout=5)
        self.client.request.assert_called_once_with("POST", "/operations/check", body=b"", headers={
            "Authorization": "Bearer " + ENV["ZEROCOST_FLEET_TOKEN"],
            "x-release-sha": SHA, "Cache-Control": "no-store", "User-Agent": "ZeroCost-MCP-Release/1.0"})
        self.response.getheader.assert_any_call("x-valid-until")
        self.response.getheader.assert_any_call("x-peer-policy")
        self.assertEqual(json.loads(self.marker.read_text()), {"sha": SHA, "version": VERSION})
        active = (self.root / "dist/fleet.js").read_text()
        self.assertEqual(active, (self.stage / "dist/fleet.js").read_text())
        self.assertNotIn(pin.MARKER, active)
        self.assertNotIn(ENV["ZEROCOST_FLEET_TOKEN"], active)
        # Exercise the exact patched artifact without a production connection.
        subprocess.run(["node", "--input-type=module", "-e", """
import assert from "node:assert/strict";
import {fleetConfigured, operationsMode, reserveOperation} from "./dist/fleet.js";
const env = process.env;
const sha = env.VERCEL_GIT_COMMIT_SHA;
let calls = 0;
globalThis.fetch = async (url, {headers}) => {
  calls++;
  assert.equal(headers["x-release-sha"], sha);
  return new Response(null, {status:204,headers:{"x-reservation-id":headers["x-reservation-id"]}});
};
const status = async () => (await reserveOperation("health",false)).status;
assert.equal(await status(),204);
delete env.ZEROCOST_FLEET_SHA;
assert.equal(await status(),204);
env.VERCEL_GIT_COMMIT_SHA = "d".repeat(40);
env.ZEROCOST_FLEET_SHA = env.VERCEL_GIT_COMMIT_SHA;
assert.equal(await status(),503);
env.VERCEL_GIT_COMMIT_SHA = sha;
env.ZEROCOST_FLEET = "enforce-v1";
assert.equal(await status(),503);
for (const key of Object.keys(env)) if(key.startsWith("ZEROCOST_FLEET")) delete env[key];
assert.ok(fleetConfigured() && operationsMode());
assert.equal(await status(),503);
assert.equal(calls,2);
"""], env={**ENV, "PATH": os.environ["PATH"]}, cwd=self.root,
                       timeout=15, check=True)
