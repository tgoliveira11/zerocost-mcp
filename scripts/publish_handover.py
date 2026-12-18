"""Owner-only release launcher. No owner credential or durable grant goes to Actions."""
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from http.client import HTTPException, HTTPSConnection

if __package__:
    from .handover_vercel import DeploymentPending
    from . import release as git
    from .reconcile_release import credential, recover, call, production
else:
    from handover_vercel import DeploymentPending
    import release as git
    from reconcile_release import credential, recover, call, production

OWNER = "tgoliveira11"
REPO = "tgoliveira11/zerocost-mcp"
HOST = "zerocost-fleet.tgoliveira11.workers.dev"


def signed_inputs(previous, head, version, expires, baseline=None):
    key = credential().encode("ascii")
    values = {"operation": "publish", "expires": str(expires)}
    for action in ("preflight", "stage"):
        message = "|".join(("zc-release-v1", REPO, previous, head, version, str(expires), action))
        if baseline and baseline != previous:
            values["serving"] = previous
            message += "|" + baseline
        values[action] = hmac.new(key, message.encode("ascii"), hashlib.sha256).hexdigest()
    return values


def request(action, previous, head, version):
    # Use the event file directly. No command expansion, credential logging or forwarding.
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    inputs = event["inputs"]
    expires = inputs.get("expires", "")
    proof = inputs.get(action, "")
    git.require(action in ("preflight", "stage") and inputs["operation"] == "publish"
                and event["repository"]["id"] == 1499972621
                and event["sender"]["id"] == 46231393
                and re.fullmatch("[0-9a-f]{64}", proof)
                and re.fullmatch("[0-9]{10}", expires)
                and (90 if action == "preflight" else 0) < int(expires) - time.time() <= 900,
                "Use the owner-local publisher with a fresh authorization")
    serving = inputs.get("serving") or previous
    git.require(re.fullmatch("[0-9a-f]{40}", serving), "Invalid primary")
    extra = {"x-production-sha": previous} if serving != previous else {}
    conn = HTTPSConnection(HOST, timeout=20)
    try:
        conn.request("POST", "/publication/" + action, body=b"", headers={
            "User-Agent": "ZeroCost-MCP-Release/1.0", "Cache-Control": "no-store",
            "x-authorization-proof": proof, "x-authorization-expires": expires,
            "x-candidate-sha": head, "x-release-sha": serving, **extra, "x-release-version": version})
        git.require(conn.getresponse().status == 204, "Coordinator did not authorize " + action)
    finally:
        conn.close()


def dispatch(inputs):
    result = subprocess.run(["gh", "workflow", "run", "release.yml", "--repo", REPO,
                             "--ref", "main", "--json"], input=json.dumps(inputs), text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=30, check=True)
    match = re.search(r"https://github\.com/tgoliveira11/zerocost-mcp/actions/runs/([1-9][0-9]*)\b",
                      result.stdout)
    git.require(match, "Dispatch unconfirmed. Inspect existing run before retrying.")
    return match[1]


def api(path):
    if not re.fullmatch(f"repos/{REPO}/actions/runs/[1-9][0-9]*", path):
        return json.loads(git.run("gh", "api", path))
    # A freshly returned run URL can precede API visibility. Retry this GET only.
    for attempt in range(4):
        try:
            raw = subprocess.check_output(["gh", "api", "--hostname", "github.com",
                                           "--include", path], text=True, timeout=15,
                                          stderr=subprocess.DEVNULL)
        except subprocess.CalledProcessError as error:
            if attempt == 3 or not re.match(r"HTTP/[^ ]+ 404(?: |\n)", error.output or ""):
                raise
            time.sleep(2 ** attempt)
            continue
        status, _, body = raw.partition("\n\n")
        git.require(re.match(r"HTTP/[^ ]+ 200(?: |$)", status.split("\n")[0]), "Missing run")
        return json.loads(body)


def validate_identity(head):
    user = api("user")
    repo = api("repos/" + REPO)
    git.require(user["id"] == 46231393 and user["login"] == OWNER
                and repo["id"] == 1499972621 and repo["owner"]["id"] == user["id"]
                and repo["full_name"] == REPO and repo["default_branch"] == "main",
                "Owner or project mismatch")
    git.require(re.fullmatch("[a-f0-9]{40}", head) and git.run("git", "rev-parse", "HEAD") == head
                and not git.run("git", "status", "--porcelain"), "Use clean reviewed release checkout")
    git.current(head)


def await_run(run_id, head):
    for _ in range(100):
        run = api(f"repos/{REPO}/actions/runs/{run_id}")
        git.require(run["run_attempt"] == 1 and str(run["id"]) == run_id and run["head_sha"] == head
                    and run["head_branch"] == "main" and run["event"] == "workflow_dispatch"
                    and run["path"] == ".github/workflows/release.yml"
                    and run["actor"]["id"] == run["triggering_actor"]["id"] == 46231393,
                    "Dispatch identity mismatch")
        if run["status"] == "completed":
            git.require(run["conclusion"] == "success", "Publication failed")
            return
        time.sleep(10)
    raise TimeoutError()


def published_sha(row):
    tag = row["tag_name"]
    git.require(re.fullmatch("v" + git.VERSION, tag) and row["name"] == tag
                and row["author"]["login"] == "github-actions[bot]"
                and row["author"]["id"] == 41898282 and row["draft"] is False
                and row["published_at"] and row["prerelease"] is ("-rc." in tag),
                "Untrusted release")
    sha = git.reference("tags/" + tag)
    git.require(sha == row["target_commitish"], "Release tag drift")
    return sha


def confirm_staged(pair):
    head = pair["candidate"]
    started = int(time.time() * 1000)
    try:
        recover("confirm", head)
        return
    except (OSError, HTTPException):
        # The coordinator might have committed before the connection dropped.
        # Never issue another confirm. Require fresh proof of the exact transition.
        pass
    final = call("inspect")
    git.require(final["phase"] == "confirmed" and final["primary"] == final["candidate"] == head
                and final["previous"] == pair["previous"] and final["releaseId"] == pair["releaseId"]
                and type(final["expiresAt"]) is int
                and started - 5000 <= final["expiresAt"] - 1800000 <= time.time() * 1000 + 5000
                and git.reference("heads/vercel-production") == head and production() == head,
                "Confirmation unverified. Inspect existing pair.")
    git.current(head)


def publish(head):
    validate_identity(head)
    history = git.published()
    git.require(history, "Require an existing release")
    latest = published_sha(history[0])
    retry = latest == head
    baseline = published_sha(history[1]) if retry else latest
    version, _ = git.verify(baseline, head)
    branch = git.reference("heads/vercel-production")
    pair = call("inspect")
    previous = pair["primary"]
    if branch == head:
        previous = pair["previous"]
        git.require(retry and pair["candidate"] == head and pair["releaseId"] == history[0]["id"]
                    and pair["phase"] in ("staged", "confirmed"), "Unrecognized production revision")
    else:
        if pair["phase"] == "staged":
            git.require(retry and pair["previous"] == previous and pair["candidate"] == head
                        and history[0]["id"] == pair["releaseId"], "Another pending publication")
        elif previous != baseline:
            prior = history[1] if retry else history[0]
            git.require(pair["phase"] == "rolled_back" and pair["previous"] == previous
                        and pair["candidate"] == baseline and pair["releaseId"] == prior["id"],
                        "Unexpected rollback base")
        git.require(branch == baseline and previous == production()
                    and pair["expiresAt"] <= time.time() * 1000, "Deployment or ledger mismatch")
        git.current(head)
        run_id = dispatch(signed_inputs(previous, head, version, int(time.time()) + 900, baseline))
        print("https://github.com/" + REPO + "/actions/runs/" + run_id, flush=True)
        await_run(run_id, head)
    git.current(head)
    current = git.published()[0]
    pair = call("inspect")
    git.require(current["tag_name"] == "v" + version and published_sha(current) == head
                and current["id"] == pair["releaseId"] and pair["previous"] == previous
                and pair["candidate"] == head and pair["phase"] in ("staged", "confirmed")
                and git.reference("heads/vercel-production") == head, "Release evidence drift")
    if pair["phase"] == "confirmed":
        git.require(pair["primary"] == head and production() == head, "Alias mismatch")
        return "Already confirmed"
    git.require(pair["primary"] == previous, "Staging mismatch")
    for _ in range(20):
        try:
            live = production()
        except DeploymentPending as pending:
            git.require(pending.sha == head, "Unexpected pending deployment")
            time.sleep(15)
            continue
        if live == head:
            confirm_staged(pair)
            return "Confirmed exact revision on both production aliases"
        git.require(live == previous, "Unexpected production deployment")
        time.sleep(15)
    raise TimeoutError()


def orchestrate(head, resume=False):
    from scripts.distribution_gate import configured, launch, preflight
    validate_identity(head)
    enabled = configured()
    if enabled:
        preflight()
    if resume:
        git.require(enabled, "Distribution disabled")
    else:
        result = publish(head)
        print(result, flush=True)
        if not enabled or result == "Already confirmed":
            return
    url = launch(head)
    git.require(url.startswith("https://"), "Prior dispatch. Reconcile read-only.")
    print(url, flush=True)


if __name__ == "__main__":
    try:
        if (sys.argv[2:] not in ([], ["--resume-distribution"]) or len(sys.argv) < 2 or not sys.stdin.isatty()
                or "CI" in os.environ or any(k.startswith(("GITHUB_", "VERCEL")) for k in os.environ)):
            raise ValueError()
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
        orchestrate(sys.argv[1], bool(sys.argv[2:]))
    except Exception:
        sys.exit("HOLD. Verify existing workflow, release and aliases before resuming the same revision.")
