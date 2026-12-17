"""Submit one draft from a validated catalog. Default mode is fully offline.

Run after schema checks on a trusted main checkout. Only the submission step
needs GH_TOKEN. Never run provider-supplied programs or use a PR checkout.
"""
import argparse
from datetime import date, timedelta
from decimal import Decimal
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
FILE = "data/references.json"
PREVIOUS = "data/references-previous.json"
MAX_BYTES = 16 * 1024 * 1024
REPO = "tgoliveira11/zerocost-mcp"
PREFIX = "codex/catalog-auto-"
BOT = "github-actions[bot]"
TITLE = "Review automatic catalog changes"
SHA = re.compile("[0-9a-f]{40}")
MARK = "<!-- zerocost-catalog-v1:"
BRANCH = re.compile(PREFIX + "[a-f0-9]{64}")


def check(test):
    if not test:
        raise ValueError("Catalog proposal guard failed")


def authorize(env):
    check(env.get("GITHUB_ACTIONS") == "true" and env.get("GITHUB_REPOSITORY") == REPO
          and env.get("GITHUB_REF") == "refs/heads/main"
          and env.get("GITHUB_EVENT_NAME") in {"schedule", "workflow_dispatch"}
          and SHA.fullmatch(env.get("GITHUB_SHA", "")) and env.get("GH_TOKEN"))
    return env["GITHUB_SHA"]


def api(path, body=None, method="POST"):
    cmd = ["gh", "api", "--hostname", "github.com", f"repos/{REPO}/{path}"]
    if body is not None:
        cmd += ["--method", method, "--input", "-"]
    result = subprocess.run(cmd, input=None if body is None else json.dumps(body).encode(),
                            capture_output=True, timeout=30, check=True, cwd=ROOT)
    return json.loads(result.stdout)


def parse(raw):
    check(len(raw) <= MAX_BYTES)
    data = json.loads(raw)
    check(set(data) == {"plans", "version"} and re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", data["version"]))
    plans = data["plans"]
    check(isinstance(plans, list) and len(plans) > 0)
    index = {}
    for p in plans:
        check(re.fullmatch(r"[A-Za-z0-9 .&+_-]{1,80}", p["provider"]) and p["id"] not in index)
        check(p["source"]["rights"] == "pending" and p["source"]["reviewer"] is None)
        check(p["source"]["method"] in ("manual", "automatic"))
        check(p["rules"] and len({r["id"] for r in p["rules"]}) == len(p["rules"]))
        for rule in p["rules"]:
            check(re.fullmatch(r"[0-9]{1,64}(?:\.[0-9]{1,64})?", rule["limit"]))
        index[p["id"]] = p
    return index


def amount(value):
    # Avoid Decimal.normalize rounding long limits to the ambient context.
    return value.rstrip("0").rstrip(".") if "." in value else value


def summary(original, candidate):
    old, new = parse(original), parse(candidate)
    check(old.keys() <= new.keys())
    changes = []
    providers = set()
    added = len(new) - len(old)
    refreshed = 0
    terms = 0
    conflicts = 0
    for key, plan in sorted(new.items()):
        if key not in old:
            changes.append(["new", plan])
            providers.add(plan["provider"])
            continue
        previous = old[key]
        prior, source = previous["source"], plan["source"]
        observed = date.fromisoformat(source["checkedAt"])
        if (source["method"] == "automatic" and observed > date.fromisoformat(prior["checkedAt"])
                and date.fromisoformat(prior["reviewDue"]) <= observed + timedelta(days=1)):
            changes.append(["refresh", key, prior["reviewDue"]])
            providers.add(plan["provider"])
            refreshed += 1
        for k in ("checkedAt", "reviewDue", "method", "locator"):
            previous["source"].pop(k, None)
            plan["source"].pop(k, None)
        for left, right in zip(previous["rules"], plan["rules"], strict=True):
            before, after = left.pop("disputes", []), right.pop("disputes", [])
            if before != after:
                check(len(after) <= 32 and all(d in after for d in before))
                changes.append(["disputed", key, right["id"], after])
                providers.add(plan["provider"])
                conflicts += 1
            prior_terms = left.pop("termEvidence", None)
            next_terms = right.pop("termEvidence", None)
            if next_terms:
                fields = next_terms["fields"]
                check(set(fields) <= {"aggregation", "resetZone", "resetBasis", "resetAt", "limit"}
                      and fields and all(k in right for k in fields)
                      and set((prior_terms or {}).get("fields", [])) <= set(fields)
                      and next_terms["urls"] and all(url.startswith("https://") for url in next_terms["urls"]))
                delta = {}
                for field in fields:
                    if field == "limit":
                        continue
                    pair = [left.pop(field, None), right.pop(field)]
                    if pair[0] != pair[1]:
                        delta[field] = pair
                if delta or prior_terms != next_terms:
                    # Stable across retry dates, including periodic evidence renewal.
                    changes.append(["terms", key, right["id"], delta, fields, next_terms["urls"],
                                    (prior_terms or {}).get("reviewDue")])
                    providers.add(plan["provider"])
                    terms += 1
            else:
                check(prior_terms is None)
            a, b = left.pop("limit"), right.pop("limit")
            if Decimal(a) != Decimal(b):
                changes.append([key, right["id"], amount(a), amount(b)])
                providers.add(plan["provider"])
        check(previous == plan)
    if not changes:
        return None
    # Dates and observation metadata must never create duplicate proposals.
    for change in changes:
        if len(change) == 2:
            for k in ("checkedAt", "reviewDue"):
                change[1]["source"].pop(k, None)
    digest = hashlib.sha256(json.dumps(changes, sort_keys=True).encode()).hexdigest()
    names = ", ".join(f"`{name}`" for name in sorted(providers))
    if len(names) > 45000:
        names = ", ".join(f"`{name}`" for name in sorted(providers)[:100]) + " (first 100, see full diff)"
    body = (f"{MARK}{digest} -->\n"
            f"Proposed changes for {len(providers)} providers · {len(changes)-added-refreshed-terms-conflicts} changed limits, {terms} quota evidence updates, "
            f"{conflicts} disputed rules, {refreshed} due refreshes and {added} new plans.\n\n{names}\n\n"
            "@tgoliveira11 please review this catalog proposal. Check first-party evidence, units, scopes, reset periods, eligibility, billing risks "
            "and redistribution rights. Run required checks on this head before owner review. "
            "These are unverified references. No deployment or approval is included.")
    check(len(body.encode()) < 60000)
    return digest, body


def current(call, base):
    commit = call("git/ref/heads/main")["object"]["sha"]
    check(commit == base)


def owned(pr):
    check(pr["user"]["login"] == BOT and pr["user"]["type"] == "Bot"
          and pr["head"]["repo"]["full_name"] == REPO
          and BRANCH.fullmatch(pr["head"]["ref"])
          and pr["base"]["ref"] == "main" and pr["title"] == TITLE
          and re.fullmatch(re.escape(MARK) + r"[0-9a-f]{64} -->", pr["body"].splitlines()[0]))


def publish(call, base, raw, proposal):
    digest, body = proposal
    current(call, base)
    # Include updated drafts subsequently closed under their original branch.
    pages = []
    for number in range(1, 11):
        page = call(f"pulls?state=all&base=main&sort=updated&direction=desc&per_page=100&page={number}")
        check(isinstance(page, list))
        for item in page:
            if (item["state"] == "closed" and item["user"]["login"] == BOT and
                    item["head"]["ref"].startswith(PREFIX) and
                    (item.get("body") or "").splitlines()[:1] == body.splitlines()[:1]):
                return "previously-reviewed"
        pages.extend(page)
        if len(page) < 100:
            break
    else:
        raise ValueError("Proposal history requires indexed lookup")
    pending = [pr for pr in pages if pr["state"]=="open" and pr["head"]["ref"].startswith(PREFIX)
               and (pr["head"].get("repo") or {}).get("full_name") == REPO]
    check(len(pending) <= 1)
    parent = base
    branch = PREFIX + digest
    if pending:
        pr = pending[0]
        owned(pr)
        if pr["body"].splitlines()[0] == body.splitlines()[0]:
            return "already-proposed"
        # Never overwrite human changes, stale branches or ready PRs.
        if not pr["draft"] or pr["base"]["sha"] != base:
            return "pending-owner-review"
        branch = pr["head"]["ref"]
        parent = pr["head"]["sha"]
        check(SHA.fullmatch(parent) and type(pr["number"]) is int and pr["number"] > 0)
        prior = call(f"commits/{parent}")
        if ((prior.get("author") or {}).get("login") != BOT or
                prior["commit"]["message"] != pr["body"].splitlines()[0]):
            return "pending-owner-review"
        comparison = call(f"compare/{base}...{parent}")
        if (comparison["status"] != "ahead" or
                sorted(f["filename"] for f in comparison["files"]) != sorted([FILE, PREVIOUS])):
            return "pending-owner-review"
    else:
        # A rejected or closed proposal must not be reopened by a later scan.
        if call(f"pulls?state=all&head={REPO.split('/')[0]}:{branch}&per_page=1"):
            return "previously-reviewed"
    tree = call(f"git/commits/{base}")["tree"]["sha"]
    check(SHA.fullmatch(tree))
    # Preserve the merged snapshot, never an intermediate bot draft.
    previous = call(f"contents/{FILE}?ref={base}")["sha"]
    check(SHA.fullmatch(previous))
    change = call("git/trees", {"base_tree": tree, "tree": [
        {"path": PREVIOUS, "mode": "100644", "type": "blob", "sha": previous},
        {"path": FILE, "mode": "100644", "type": "blob", "content": raw.decode("utf-8")}
    ]})["sha"]
    check(SHA.fullmatch(change))
    commit = call("git/commits", {"tree": change, "parents": [parent],
                                  "message": body.splitlines()[0]})["sha"]
    check(SHA.fullmatch(commit))
    current(call, base)
    if pending:
        refreshed = call(f"pulls/{pr['number']}")
        owned(refreshed)
        check(refreshed["state"] == "open" and refreshed["draft"]
              and refreshed["head"]["sha"] == parent and refreshed["head"]["ref"] == branch)
        call(f"git/refs/heads/{branch}", {"sha": commit, "force": False}, "PATCH")
        call(f"pulls/{pr['number']}", {"body": body}, "PATCH")
        return "updated-draft"
    call("git/refs", {"ref": f"refs/heads/{branch}", "sha": commit})
    call("pulls", {"head": branch, "base": "main", "title": TITLE, "body": body, "draft": True})
    return "created-draft"


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--publish", action="store_true")
    args = parser.parse_args()
    base = authorize(os.environ) if args.publish else None
    def git(*args):
        return subprocess.run(["git", *args], cwd=ROOT, capture_output=True,
                              timeout=10, check=True).stdout
    if base:
        check(git("rev-parse", "HEAD").decode().strip() == base)
    path = ROOT / FILE
    check(path.resolve() == path and path.is_file() and path.stat().st_size <= MAX_BYTES)
    raw = path.read_bytes()
    proposal = summary(git("show", "HEAD:" + FILE), raw)
    if not proposal:
        print("No material catalog changes.")
    elif base:
        print(publish(api, base, raw, proposal))
    else:
        print(proposal[1])


if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit("Catalog proposal failed. Verify branch identity, permissions and validated input.")
