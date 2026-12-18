"""Post-confirmation distribution. Redeem only a verified promotion commitment."""
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import subprocess
import stat
import time

from scripts.distribution_manifest import REPO, NAME, ENDPOINT, check, current, github

WORKFLOW = "distribution.yml"
OWNER = "tgoliveira11"
NAMESPACE = "zerocost-release-distribution-v2"
POLICY = "approved-zero-increment-v1"
GRACE = 600
ENVIRONMENT = "mcp-registry-automatic"


def cleared(env):
    return env.get("ZC_DISTRIBUTION") == "automatic-v2" and env.get("ZC_DISTRIBUTION_POLICY") == POLICY


def policy_preflight():
    policy = json.loads(github("actions/permissions"))
    check(policy.get("enabled") is True and policy.get("allowed_actions") == "selected")
    selected = json.loads(github("actions/permissions/selected-actions"))
    check(selected.get("github_owned_allowed") is True)
    workflow = Path(__file__).resolve().parents[1] / ".github/workflows/distribution.yml"
    steps = [line.strip() for line in workflow.read_text().splitlines() if "uses:" in line]
    check(steps == ["- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"] * 2)


def configured():
    result = json.loads(github("actions/variables?per_page=100"))
    check(result["total_count"] == len(result["variables"]))
    return cleared({item["name"]: item["value"] for item in result["variables"]})


def preflight():
    policy_preflight()
    repo = json.loads(github("").decode())
    check(repo["id"] == 1499972621 and repo["visibility"] == "public")
    path = "environments/" + ENVIRONMENT
    env = json.loads(github(path))
    check(env["name"] == ENVIRONMENT and env["can_admins_bypass"] is False
          and env["deployment_branch_policy"] == dict(custom_branch_policies=True, protected_branches=False)
          and [rule["type"] for rule in env["protection_rules"]] == ["branch_policy"])
    rules = json.loads(github(path + "/deployment-branch-policies"))
    check(rules["total_count"] == len(rules["branch_policies"]) == 1)
    rule = rules["branch_policies"][0]
    check(rule["name"] == "main" and rule["type"] == "branch")
    check(json.loads(github(path + "/secrets"))["total_count"] == 0)


def payload(record, expiry, source):
    return json.dumps(dict(action=NAMESPACE, repo=REPO, name=NAME, url=ENDPOINT, policy=POLICY,
                           production="aliases-ready-coordinator-confirmed", expires=expiry,
                           source=source, **vars(record)), separators=(",", ":"), sort_keys=True).encode()


def proof(stage, data):
    check(re.fullmatch("[0-9a-f]{64}", stage))
    return hmac.new(bytes.fromhex(stage), data, hashlib.sha256).hexdigest()


def commitment(token, data):
    check(re.fullmatch("[0-9a-f]{64}", token))
    return hashlib.sha256(token.encode() + data).hexdigest()


def marker(row, head, directory, env):
    from scripts.distribution_manifest import verify
    inputs = json.loads(Path(env["GITHUB_EVENT_PATH"]).read_text())["inputs"]
    expiry = int(inputs["expires"])
    archive = directory / ("zerocost-mcp-" + row["tag_name"][1:] + ".tgz")
    record = verify(row, head, head, archive.read_bytes(), (directory / "SHA256SUMS").read_bytes())
    data = payload(record, expiry, env["GITHUB_RUN_ID"])
    return str(expiry) + "-" + commitment(proof(inputs["stage"], data), data)


def production_ready(record):
    from scripts.reconcile_release import call, production
    state = call("inspect")
    check(state["phase"] == "confirmed" and state["releaseId"] == record.release_id
          and state["primary"] == state["candidate"] == record.sha == production())
    return state["previous"]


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
          and latest["path"] == ".github/workflows/release.yml" and latest["run_attempt"] == 1)
    jobs = json.loads(github(f"actions/runs/{latest['id']}/jobs"))["jobs"]
    check(any(job["conclusion"] == "success" and job["head_sha"] == record.sha
              and any(s["name"] == "Production ref advanced" and s["conclusion"] == "success"
                      for s in job["steps"]) for job in jobs))
    names = [job["name"] for job in jobs if job["head_sha"] == record.sha
             and job["conclusion"] == "success" and job["name"].startswith("Distribution ")]
    check(len(names) == 1)
    match = re.fullmatch(r"Distribution ([0-9]{10})-([0-9a-f]{64})", names[0])
    check(match)
    return str(latest["id"]), int(match[1]), match[2]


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


def correlated(run, sha):
    return (official(run) and run["head_sha"] == sha and run["run_attempt"] == 1
            and run["path"] == ".github/workflows/" + WORKFLOW
            and run["display_title"] == "Distribution at " + sha)


def fresh(expiry):
    check(-GRACE < expiry - time.time() <= 900)


def launch(sha):
    from scripts.publish_handover import signed_inputs, published_sha, git
    check(configured())
    preflight()
    record = current(sha)
    source, expiry, expected = publication(record)
    previous = production_ready(record)
    if runs(WORKFLOW, sha):
        return "Prior distribution attempt exists. Reconcile read-only."
    fresh(expiry)
    baseline = published_sha(git.published()[1])
    stage = signed_inputs(previous, sha, record.version, expiry, baseline)["stage"]
    data = payload(record, expiry, source)
    token = proof(stage, data)
    check(hmac.compare_digest(commitment(token, data), expected))
    check(current(sha) == record and production_ready(record) == previous and configured())
    fresh(expiry)
    reserve(record)
    inputs = dict(release_id=str(record.release_id), expiry=str(expiry), proof=token, source=source)
    try:
        result = subprocess.run(["gh", "workflow", "run", WORKFLOW, "--repo", REPO, "--ref", "main", "--json"],
                                input=json.dumps(inputs), text=True, capture_output=True, check=True, timeout=30)
        url = re.search(r"https://github\.com/tgoliveira11/zerocost-mcp/actions/runs/[1-9][0-9]*", result.stdout)
        if url:
            return url[0]
    except (OSError, subprocess.SubprocessError):
        pass
    # Lost response. Never issue another POST, even if indexing is delayed.
    for delay in (1, 2, 4):
        time.sleep(delay)
        found = runs(WORKFLOW, sha)
        if found:
            check(len(found) == 1 and correlated(found[0], sha))
            return f"https://github.com/{REPO}/actions/runs/{found[0]['id']}"
    raise TimeoutError()


def event_context(env):
    # Do not expose dispatch proofs in step environment dumps or shell arguments.
    event = json.loads(Path(env["GITHUB_EVENT_PATH"]).read_text())
    inputs = event["inputs"]
    check(set(inputs) == {"source", "release_id", "expiry", "proof"})
    check(event["sender"]["id"] == 46231393 and event["repository"]["id"] == 1499972621
          and event["repository"]["private"] is False)
    return dict(env, **{"ZC_" + key.upper(): value for key, value in inputs.items()})


def request_record(env):
    check(cleared(env) and env["GITHUB_EVENT_NAME"] == "workflow_dispatch"
          and env["GITHUB_REPOSITORY"] == REPO and env["GITHUB_REPOSITORY_ID"] == "1499972621"
          and env["GITHUB_REF"] == "refs/heads/main" and env["GITHUB_RUN_ATTEMPT"] == "1"
          and env["GITHUB_ACTOR"] == env["GITHUB_TRIGGERING_ACTOR"] == OWNER
          and env["GITHUB_WORKFLOW_REF"] == f"{REPO}/.github/workflows/{WORKFLOW}@refs/heads/main")
    expiry = int(env["ZC_EXPIRY"])
    fresh(expiry)
    record = current(env["GITHUB_SHA"])
    check(str(record.release_id) == env["ZC_RELEASE_ID"])
    check(env["GITHUB_ACTOR_ID"] == "46231393" and env["GITHUB_WORKFLOW_SHA"] == env["GITHUB_SHA"] == record.sha)
    fresh(expiry)
    return record


def ticket(record, env):
    data = payload(record, int(env["ZC_EXPIRY"]), env["ZC_SOURCE"])
    return commitment(env["ZC_PROOF"], data + b":" + env["GITHUB_RUN_ID"].encode())


def verify_request(env):
    record = request_record(env)
    check(hmac.compare_digest(ticket(record, env), env["ZC_VERIFIED"]))
    return record


def authorize(env):
    record = request_record(env)
    source, expiry, expected = publication(record)
    check(source == env["ZC_SOURCE"] and str(expiry) == env["ZC_EXPIRY"])
    check(hmac.compare_digest(commitment(env["ZC_PROOF"], payload(record, expiry, source)), expected))
    for delay in (0, 1, 2, 4):
        if delay:
            time.sleep(delay)
        matches = runs(WORKFLOW, record.sha)
        if matches:
            break
    check(len(matches) == 1 and correlated(matches[0], record.sha)
          and str(matches[0]["id"]) == env["GITHUB_RUN_ID"])
    fresh(expiry)
    return record


if __name__ == "__main__":
    try:
        env = event_context(os.environ)
        record = authorize(env)
        with open(os.environ["GITHUB_OUTPUT"], "a") as output:
            print("verified=" + ticket(record, env), file=output)
        from scripts.distribution_report import summary, Observation
        from scripts.distribution_registry import Result
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as output:
            print(summary(record, Result("NOT_CHECKED"), Observation("NOT_CHECKED"), "AUTHORIZED"), file=output)
    except Exception:
        raise SystemExit("Distribution authorization denied") from None
