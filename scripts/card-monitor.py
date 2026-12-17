"""Bounded public metadata checks. Only --publish may write the bot's issue."""

import argparse
import datetime as dt
import http.client
import json
import os
from pathlib import Path
import re
import sys
import time
from urllib.parse import urlencode

REPO = "tgoliveira11/zerocost-mcp"
ISSUES = f"/repos/{REPO}/issues"
BOT = "github-actions[bot]"
MARKER = "<!-- zerocost-mcp:provider-cards:v1 -->"
TITLE = "Provider review queue · public metadata"
SEARCH = "/search/repositories?" + urlencode({
    "q": "topic:free-tier is:public archived:false fork:false",
    "sort": "updated", "order": "desc", "per_page": 20,
})
QUEUE = Path(__file__).resolve().parents[1] / "data/source-queue.json"
PINS = {
    "Cloudflare": ("cloudflare/cloudflare-docs",
                   "ac27cafcef74a056c59b480295bb2009798a6f16",
                   "src/content/docs/workers/platform/limits.mdx"),
    "GitHub": ("github/docs", "c72952f0092799b95e55dac70aa51fa5c98b2f6a",
               "content/billing/concepts/product-billing/github-actions.md"),
    "Supabase": ("supabase/supabase", "7b5b05402ee7867e8a04368d9e8469fd1543dc48",
                 "apps/docs/content/guides/platform/billing-on-supabase.mdx"),
}
ROUTES = {"licensed_source": "License review", "independent_factual_record": "Manual research",
          "reference_only": "Reference only"}
SHA = re.compile(r"[a-f0-9]{40}")
SLUG = re.compile(r"[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}")
DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
MAX_LEADS = 30


def check(condition):
    if not condition:
        raise ValueError("Monitor safety check failed")


def authorize(env):
    check(env.get("GITHUB_ACTIONS") == "true" and env.get("GITHUB_REPOSITORY") == REPO
          and env.get("GITHUB_REF") == "refs/heads/main"
          and env.get("GITHUB_EVENT_NAME") in {"schedule", "workflow_dispatch"}
          and env.get("GITHUB_TOKEN"))


class GitHub:
    """Fixed TLS destination without redirect handling, proxies or retries."""

    def __init__(self, token, publish):
        self.token = token
        self.publish = publish
        self.deadline = time.monotonic() + 90
        self.calls = 0
        self.stopped = False

    def __call__(self, path, method="GET", body=None):
        self.calls += 1
        check(not self.stopped and self.calls <= 12 and time.monotonic() < self.deadline)
        if method != "GET":
            check(self.publish and ((method == "POST" and path == ISSUES)
                  or (method == "PATCH" and re.fullmatch(ISSUES + r"/[1-9][0-9]*", path))))
        headers = {"User-Agent": "ZeroCost-MCP-card-monitor", "Accept": "application/vnd.github+json"}
        if self.token:
            headers["Authorization"] = "Bearer " + self.token
        payload = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            payload = json.dumps(body).encode()
        conn = http.client.HTTPSConnection("api.github.com", timeout=8)
        try:
            conn.request(method, path, payload, headers)
            response = conn.getresponse()
            if response.status in (401, 403, 429) or response.getheader("Retry-After"):
                self.stopped = True
            check(response.status == (201 if method == "POST" else 200))
            data = response.read(2_000_001)
            check(len(data) <= 2_000_000)
            return json.loads(data)
        finally:
            conn.close()


def previous(api):
    # Never create a second issue after an incomplete or ambiguous lookup.
    found = []
    for page in range(1, 5):
        data = api(ISSUES + "?" + urlencode({"creator": BOT, "state": "all", "per_page": 25, "page": page}))
        check(isinstance(data, list) and len(data) <= 25)
        for issue in data:
            if "pull_request" in issue or issue["user"]["login"] != BOT or issue["user"]["type"] != "Bot":
                continue
            lines = (issue.get("body") or "").splitlines()
            if lines[:1] != [MARKER]:
                check(issue.get("title") != TITLE)
                continue
            check(issue["state"] == "open" and type(issue["number"]) is int and issue["number"] > 0)
            check(len(lines) >= 2 and lines[1].startswith("<!-- ") and lines[1].endswith(" -->"))
            state = json.loads(lines[1][5:-4])
            check(set(state) == {"signals", "leads", "searched"})
            check(isinstance(state["leads"], list) and len(state["leads"]) <= MAX_LEADS)
            check(all(SLUG.fullmatch(name) for name in state["leads"]))
            check(state["searched"] is None or DATE.fullmatch(state["searched"]))
            for name, (base, head, date) in state["signals"].items():
                check(name in PINS and SHA.fullmatch(base) and SHA.fullmatch(head) and DATE.fullmatch(date))
            found.append((issue["number"], state))
        if len(data) < 25:
            break
    else:
        raise ValueError("Issue lookup incomplete")
    check(len(found) <= 1)
    return found[0] if found else (None, {"signals": {}, "leads": [], "searched": None})


def revision(api, repo, path, ref=None):
    args = {"path": path, "per_page": 1}
    if ref:
        args["sha"] = ref
    result = api(f"/repos/{repo}/commits?" + urlencode(args))
    check(isinstance(result, list) and len(result) == 1 and SHA.fullmatch(result[0]["sha"]))
    return result[0]["sha"]


def discover(api, cards):
    result = api(SEARCH)
    check(result["incomplete_results"] is False and isinstance(result["items"], list)
          and len(result["items"]) <= 20)
    excluded = {REPO.lower(), *(repo.lower() for repo, _, _ in PINS.values())}
    known = {c["name"].lower().replace(" ", "") for c in cards}
    leads = []
    for item in result["items"]:
        slug = item["full_name"]
        if item["private"] is not False or item["fork"] is not False or item["archived"] is not False:
            continue
        if not SLUG.fullmatch(slug) or slug.lower() in excluded:
            continue
        if slug.split("/")[0].lower() not in known:
            leads.append(slug)
    return leads


def report(api, state, today):
    cards = json.loads(QUEUE.read_text(encoding="utf-8"))
    names = {card["name"] for card in cards}
    check(len(cards) == len(names) == 31 and PINS.keys() <= names)
    signals = state["signals"]
    failures = set()
    for name, (repo, pin, path) in PINS.items():
        try:
            # The repository pin may touch unrelated files. Compare the latest
            # commit for this path at both refs, never the repository heads.
            base = revision(api, repo, path, pin)
            head = revision(api, repo, path)
            signals[name] = [base, head, today]
        except (OSError, http.client.HTTPException, ValueError, TypeError, KeyError, RecursionError):
            failures.add(name)
    try:
        fresh = discover(api, cards)
        merged = {}
        for slug in fresh + state["leads"]:
            merged.setdefault(slug.lower(), slug)
        state["leads"] = list(merged.values())[:MAX_LEADS]
        state["searched"] = today
    except (OSError, http.client.HTTPException, ValueError, TypeError, KeyError, RecursionError):
        failures.add("Discovery")

    rows = [MARKER, "<!-- " + json.dumps(state, sort_keys=True) + " -->", "",
            f"## Provider review · {today} UTC", "",
            "All 31 cards await human review. GitHub file history is checked for three sources. "
            "The other links are manual pointers. No provider websites are fetched. "
            "A revision signal cannot establish a quota change, renew evidence or approve a plan.", ""]
    if failures:
        rows.extend(["**Incomplete checks** — " + ", ".join(sorted(failures))
                     + ". Previous observations are retained where available.", ""])
    rows.extend(["| Provider | Route | Revision signal | Last observed (UTC) |",
                 "|---|---|---|---|"])
    for card in cards:
        name, url = card["name"], card["url"]
        check(re.fullmatch(r"[A-Za-z0-9 .-]{1,64}", name)
              and re.fullmatch(r"https://[a-zA-Z0-9./?=_&-]{1,512}", url))
        signal, date = "Manual review pending", "—"
        if name in PINS:
            repo, pin, path = PINS[name]
            signal = "No signal"
            if name in signals:
                base, head, date = signals[name]
                label = "**Revision differs**" if base != head else "Same file revision"
                signal = (f"{label} · [pin](https://github.com/{repo}/blob/{pin}/{path})"
                          f" · [`{head[:10]}`](https://github.com/{repo}/blob/{head}/{path})")
            if name in failures:
                signal = "**Check failed** · " + signal
        rows.append(f"| [{name}]({url}) | {ROUTES[card['mode']]} | {signal} | {date} |")
    rows.extend(["", "## Discovery leads", "", "Public GitHub topic matches only. "
                 "Review ownership, recurring eligibility and rights before suggesting a provider. "
                 "No candidate was visited or admitted.", "",
                 "Last successful search (UTC) · " + (state["searched"] or "No successful search"), ""])
    rows.extend(f"- [`{slug}`](https://github.com/{slug})" for slug in state["leads"])
    if not state["leads"]:
        rows.append("No leads recorded.")
    body = "\n".join(rows)
    check(len(body.encode()) < 60000)
    return body


def run(api, publish=False):
    number, state = previous(api)
    body = report(api, state, dt.datetime.now(dt.timezone.utc).date().isoformat())
    if publish:
        authorize(os.environ)
        if number is None:
            api(ISSUES, "POST", {"title": TITLE, "body": body})
        else:
            api(f"{ISSUES}/{number}", "PATCH", {"body": body})
    return body


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--publish", action="store_true")
    args = parser.parse_args()
    try:
        if args.publish:
            authorize(os.environ)
        api = GitHub(os.getenv("GITHUB_TOKEN"), args.publish)
        markdown = run(api, args.publish)
        if not args.publish:
            print(markdown)
    except Exception:
        sys.exit("Monitor failed. Check issue identity, permissions and API availability.")


if __name__ == "__main__":
    main()
