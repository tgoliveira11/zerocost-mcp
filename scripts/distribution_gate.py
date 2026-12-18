"""Post-confirmation distribution. A detached approval is not a registry credential."""
import base64
import json
import os
from pathlib import Path
import re
import subprocess
import stat
from tempfile import TemporaryDirectory
import time

from scripts.distribution_manifest import REPO, NAME, ENDPOINT, check, current, github

WORKFLOW = "distribution.yml"
OWNER = "tgoliveira11"
NAMESPACE = "zerocost-release-distribution-v1"
POLICY = "approved-zero-increment-v1"
LIFETIME = 300


def cleared(env):
    return env.get("ZC_DISTRIBUTION") == "enabled-v1" and env.get("ZC_DISTRIBUTION_POLICY") == POLICY


def policy_preflight():
    policy = json.loads(github("actions/permissions"))
    check(policy.get("enabled") is True and policy.get("allowed_actions") == "selected")
    selected = json.loads(github("actions/permissions/selected-actions"))
    check(selected.get("github_owned_allowed") is True)
    workflow = Path(__file__).resolve().parents[1] / ".github/workflows/distribution.yml"
    steps = [line.strip() for line in workflow.read_text().splitlines() if "uses:" in line]
    check(steps == ["- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"] * 2)


def payload(record, expiry):
    return json.dumps(dict(action=NAMESPACE, repo=REPO, name=NAME, url=ENDPOINT, policy=POLICY,
                           production="aliases-ready-coordinator-confirmed", expires=expiry,
                           **vars(record)), separators=(",", ":"), sort_keys=True).encode()


def sign(data):
    # Dedicated public key file selects a previously authorized identity in the owner's SSH agent.
    key = Path.home() / ".zerocost-mcp-owner" / "distribution.pub"
    check(not key.is_symlink() and key.is_file() and key.read_bytes().startswith(b"ssh-ed25519 "))
    result = subprocess.run(["ssh-keygen", "-Y", "sign", "-n", NAMESPACE, "-f", str(key)],
                            input=data, capture_output=True, check=True, timeout=60)
    return base64.b64encode(result.stdout).decode()


def verify(data, signature, key):
    check(re.fullmatch(r"ssh-ed25519 [A-Za-z0-9+/=]{60,100}", key))
    with TemporaryDirectory() as tmp:
        allowed = Path(tmp) / "allowed"
        allowed.write_text(f"{OWNER} {key}\n")
        proof = Path(tmp) / "proof"
        proof.write_bytes(base64.b64decode(signature, validate=True))
        subprocess.run(["ssh-keygen", "-Y", "verify", "-n", NAMESPACE, "-I", OWNER,
                        "-f", str(allowed), "-s", str(proof)], input=data,
                       capture_output=True, check=True, timeout=10)


def production_ready(record):
    from scripts.reconcile_release import call, production
    state = call("inspect")
    check(state["phase"] == "confirmed" and state["releaseId"] == record.release_id
          and state["primary"] == state["candidate"] == record.sha == production())


def runs(workflow, sha):
    path = f"actions/workflows/{workflow}/runs?event=workflow_dispatch&head_sha={sha}&per_page=100"
    result = json.loads(github(path))
    check(result["total_count"] == len(result["workflow_runs"]))
    return result["workflow_runs"]


def official(run):
    return (run["head_branch"] == "main" and run["event"] == "workflow_dispatch"
            and run["actor"]["id"] == 46231393 and run["triggering_actor"]["id"] == 46231393)


def publication(record):
    latest = max(runs("release.yml", record.sha), key=lambda r: r["id"])
    check(official(latest) and latest["head_sha"] == record.sha and latest["conclusion"] == "success"
          and latest["display_title"] == "Release publish at " + record.sha
          and latest["run_attempt"] == 1)
    jobs = json.loads(github(f"actions/runs/{latest['id']}/jobs"))["jobs"]
    check(any(job["conclusion"] == "success" and job["head_sha"] == record.sha
              and any(s["name"] == "Production ref advanced" and s["conclusion"] == "success"
                      for s in job["steps"]) for job in jobs))


def reserve(record):
    root = Path.home() / ".zerocost-mcp-owner"
    state = root.lstat()
    check(stat.S_ISDIR(state.st_mode) and state.st_uid == os.getuid() and stat.S_IMODE(state.st_mode) == 0o700)
    receipt = root / f"distribution-{record.release_id}-{record.sha}.json"
    with receipt.open("x") as f:
        os.fchmod(f.fileno(), 0o600)
        json.dump(vars(record), f)
        f.flush()
        os.fsync(f.fileno())


def launch(sha):
    check(cleared(os.environ))
    record = current(sha)
    publication(record)
    production_ready(record)
    prior = runs(WORKFLOW, sha)
    if prior:
        return "Prior distribution attempt exists. Reconcile read-only."
    expiry = int(time.time()) + LIFETIME
    signature = sign(payload(record, expiry))
    production_ready(record)
    check(current(sha) == record and int(time.time()) < expiry)
    reserve(record)
    inputs = dict(release_id=str(record.release_id), expiry=str(expiry), proof=signature)
    result = subprocess.run(["gh", "workflow", "run", WORKFLOW, "--repo", REPO, "--ref", "main", "--json"],
                            input=json.dumps(inputs), text=True, capture_output=True, check=True, timeout=30)
    url = re.search(r"https://github\.com/tgoliveira11/zerocost-mcp/actions/runs/[1-9][0-9]*", result.stdout)
    check(url)
    return url[0]


def verify_request(env):
    check(cleared(env) and env["GITHUB_EVENT_NAME"] == "workflow_dispatch"
          and env["GITHUB_REPOSITORY"] == REPO and env["GITHUB_REPOSITORY_ID"] == "1499972621"
          and env["GITHUB_REF"] == "refs/heads/main" and env["GITHUB_RUN_ATTEMPT"] == "1"
          and env["GITHUB_ACTOR"] == env["GITHUB_TRIGGERING_ACTOR"] == OWNER
          and env["GITHUB_WORKFLOW_REF"] == f"{REPO}/.github/workflows/{WORKFLOW}@refs/heads/main")
    expiry = int(env["ZC_EXPIRY"])
    check(0 < expiry - time.time() <= LIFETIME)
    record = current(env["GITHUB_SHA"])
    check(str(record.release_id) == env["ZC_RELEASE_ID"])
    verify(payload(record, expiry), env["ZC_PROOF"], env["ZC_SIGNER"])
    check(time.time() < expiry)
    return record


def authorize(env):
    record = verify_request(env)
    expiry = int(env["ZC_EXPIRY"])
    publication(record)
    # One initial dispatch per SHA. A concurrent second run must not reach the writer.
    matches = runs(WORKFLOW, record.sha)
    check(len(matches) == 1 and official(matches[0]) and str(matches[0]["id"]) == env["GITHUB_RUN_ID"]
          and time.time() < expiry)
    return record


if __name__ == "__main__":
    try:
        record = authorize(os.environ)
        from scripts.distribution_report import summary, Observation
        from scripts.distribution_registry import Result
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as output:
            print(summary(record, Result("NOT_CHECKED"), Observation("NOT_CHECKED"), "AUTHORIZED"), file=output)
    except Exception:
        raise SystemExit("Distribution authorization denied") from None
