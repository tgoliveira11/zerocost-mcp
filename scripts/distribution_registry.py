"""Single-writer official MCP Registry delivery. Read reconciliation never dispatches."""
from dataclasses import dataclass
from http.client import HTTPSConnection
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import time
import sys
from urllib.parse import quote

from scripts.distribution_gate import event_context, verify_request
from scripts.distribution_manifest import NAME, TAG, check, digest, verified_tool

HOST = "registry.modelcontextprotocol.io"
ROOT = "/v0.1/servers/" + quote(NAME, safe="") + "/versions/"
OFFICIAL = "io.modelcontextprotocol.registry/official"


@dataclass(frozen=True)
class Result:
    status: str
    latest: str = "UNVERIFIED"


def unique(pairs):
    obj = dict(pairs)
    check(len(obj) == len(pairs))
    return obj


def document(data):
    obj = json.loads(data, object_pairs_hook=unique)
    check(type(obj) is dict)
    return obj


def read(version):
    check(version == "latest" or TAG.fullmatch("v" + version))
    conn = HTTPSConnection(HOST, timeout=8)
    try:
        conn.request("GET", ROOT + version + ("?include_deleted=true" if version != "latest" else ""), headers={"Accept": "application/json", "Cache-Control": "no-cache"})
        response = conn.getresponse()
        check(response.status in (200, 404))
        data = response.read(524289)
        check(len(data) <= 524288)
        obj = document(data)
        if response.status == 404:
            check(obj.get("status") == 404 and obj.get("title") == "Not Found"
                  and obj.get("detail") == "Server not found")
            return None
        return obj
    finally:
        conn.close()


def rank(version):
    check(TAG.fullmatch("v" + version))
    core, _, rc = version.partition("-rc.")
    return (*map(int, core.split(".")), not rc, int(rc or 0))


def inspect(record):
    return compare(record, read(record.version), lambda: read("latest"))


def compare(record, exact, read_latest):
    if exact is None:
        return Result("ABSENT")
    meta = exact["_meta"][OFFICIAL]
    if exact["server"] != json.loads(record.data()) or meta["status"] != "active":
        return Result("CONFLICT")
    latest = read_latest()
    check(latest["server"]["name"] == NAME and latest["_meta"][OFFICIAL]["isLatest"] is True
          and latest["_meta"][OFFICIAL]["status"] == "active")
    if meta["isLatest"] is True:
        return Result("ACTIVE", "YES") if latest["server"] == exact["server"] else Result("LATEST_DRIFT")
    check(meta["isLatest"] is False)
    if rank(latest["server"]["version"]) <= rank(record.version):
        return Result("LATEST_DRIFT")
    return Result("ACTIVE", "NEWER_VERSION")


def reconcile(record):
    """At most three observations. No credential or publish command in this path."""
    status = Result("UNKNOWN")
    for delay in (0, 2, 5):
        if delay:
            time.sleep(delay)
        try:
            status = inspect(record)
            if status.status != "ABSENT":
                break
        except Exception:
            status = Result("UNKNOWN")
    return Result("UNKNOWN") if status.status == "ABSENT" else status


def invoke(binary, args, folder, oidc=False):
    env = dict(PATH="/usr/bin:/bin", HOME=str(folder), TMPDIR=str(folder), XDG_CONFIG_HOME=str(folder))
    if oidc:
        for name in ("ACTIONS_ID_TOKEN_REQUEST_URL", "ACTIONS_ID_TOKEN_REQUEST_TOKEN"):
            env[name] = os.environ[name]
    subprocess.run([str(binary), *args], env=env, cwd=folder, stdin=subprocess.DEVNULL,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=45, check=True)


def deliver(record):
    # A timeout, malformed response or ambiguous absence never authorizes a write.
    try:
        first = inspect(record)
    except Exception:
        return reconcile(record)
    if first.status != "ABSENT":
        return first
    # This existing namespace must still have a healthy, older public record.
    previous = read("latest")
    check(previous["server"]["name"] == NAME and previous["_meta"][OFFICIAL]["status"] == "active"
          and previous["_meta"][OFFICIAL]["isLatest"] is True
          and rank(previous["server"]["version"]) < rank(record.version))
    cleanup_failed = False
    result = None
    with TemporaryDirectory() as tmp:
        work = Path(tmp)
        binary, path = verified_tool(record, work)
        check(verify_request(event_context(os.environ)) == record)
        try:
            invoke(binary, ["login", "github-oidc"], work, oidc=True)
            second = inspect(record)
            if second.status != "ABSENT":
                result = second
            else:
                check(previous == read("latest"))
                check(verify_request(event_context(os.environ)) == record)
                check(digest(path.read_bytes()) == record.manifest and path.read_bytes() == record.data())
                try:
                    invoke(binary, ["publish", "--retry-timeout", "0", "server.json"], work)
                except (OSError, subprocess.SubprocessError):
                    pass  # Never submit again, even if the client timed out.
        finally:
            try:
                invoke(binary, ["logout"], work)
            except (OSError, subprocess.SubprocessError):
                cleanup_failed = True
    result = result or reconcile(record)
    if cleanup_failed:
        return Result("CLEANUP_HOLD_" + result.status, result.latest)
    return result


def main():
    if sys.argv[1:]:
        from scripts.distribution_manifest import current
        check(len(sys.argv) == 3 and sys.argv[1] == "--reconcile")
        result = reconcile(current(sys.argv[2]))
        print("Registry", result.status, "latest", result.latest)
        check(result.status == "ACTIVE")
        return
    from scripts.distribution_glama import Observation, observe
    from scripts.distribution_report import report
    record = verify_request(event_context(os.environ))
    result = Result("HOLD")
    observation = Observation("NOT_CHECKED")
    try:
        result = deliver(record)
        check(result.status == "ACTIVE")
        observation = observe(record.version)
        if observation.accepted:
            with open(os.environ["GITHUB_OUTPUT"], "a") as output:
                print("visible=" + observation.version, file=output)
    finally:
        report(record, result, observation)
    check(observation.accepted)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        raise SystemExit("Distribution HOLD. Reconcile read-only before any further decision.") from None
