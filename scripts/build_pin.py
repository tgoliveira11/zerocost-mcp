"""Pin only a published build whose release ref and coordinator agree."""
from http.client import HTTPSConnection
import json
import re

if __package__:
    from .release_evidence import public_json
else:
    from release_evidence import public_json

HOST = "zerocost-fleet.tgoliveira11.workers.dev"
MARKER = '"__ZEROCOST_PRODUCTION_REVISION__"'
BRANCH = "vercel-production"


def _require(condition):
    if not condition:
        raise ValueError("Production pin verification failed")


def _verify(sha, token):
    ref = public_json(f"git/ref/heads/{BRANCH}")
    _require(ref["ref"] == f"refs/heads/{BRANCH}"
             and ref["object"]["type"] == "commit" and ref["object"]["sha"] == sha)
    connection = HTTPSConnection(HOST, timeout=5)
    try:
        connection.request("POST", "/operations/check", body=b"", headers={
            "Authorization": f"Bearer {token}",
            "x-release-sha": sha,
            "Cache-Control": "no-store", "User-Agent": "ZeroCost-MCP-Release/1.0",
        })
        response = connection.getresponse()
        _require(response.status == 204 and response.getheader("x-valid-until") == "0"
                 and response.getheader("x-peer-policy") == "shared-v1")
    finally:
        connection.close()


def pin_production(env, version, root, stage):
    """Run after authorize_build, compilation and the public adapter parity check."""
    sha = env["VERCEL_GIT_COMMIT_SHA"]
    token = env["ZEROCOST_FLEET_TOKEN"]
    _require(env["VERCEL"] == "1" and env["VERCEL_ENV"] == "production"
             and env["VERCEL_GIT_COMMIT_REF"] == BRANCH
             and re.fullmatch(r"[a-f0-9]{40}", sha)
             and re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:-rc\.[0-9]+)?", version)
             and env["ZEROCOST_FLEET"] == "operations-v1"
             and env.get("ZEROCOST_PEER_POLICY") == "direct-vercel-v1"
             and re.fullmatch(r"[a-f0-9]{64}", env.get("ZEROCOST_PEER_KEY", ""))
             and env["ZEROCOST_PEER_KEY"] != token
             and "ZEROCOST_PEER_WITNESS" not in env
             and env["ZEROCOST_FLEET_ORIGIN"] == f"https://{HOST}"
             and re.fullmatch(r"[a-f0-9]{64}", token))
    files = [directory / "dist/fleet.js" for directory in (root, stage)]
    source = files[0].read_text()
    _require(source.count(MARKER) == 1)
    for directory, path in zip((root, stage), files):
        _require(not path.is_symlink() and path.read_text() == source)
        adapter = (directory / "api/index.js").read_text()
        for module in ("http", "hosted-metrics"):
            _require(f'from "../dist/{module}.js"' in adapter)
            _require('from "./fleet.js"' in (directory / f"dist/{module}.js").read_text())
    _verify(sha, token)
    pinned = source.replace(MARKER, json.dumps(sha))
    for path in files:
        path.write_text(pinned)
        _require(path.read_text() == pinned)
    with (root / "public/zerocost-release.json").open("x") as output:
        json.dump({"sha": sha, "version": version}, output)
        output.write("\n")
