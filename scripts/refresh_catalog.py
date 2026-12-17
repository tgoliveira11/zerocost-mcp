"""Refresh factual reference plans. Never write provider HTML or activate a proposal."""
import argparse
from decimal import Decimal
from semantic_gate import impact
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
import datetime as dt
import json
import os
from pathlib import Path
import re
import sys
import subprocess
import time

from evidence_conflicts import classify, bound
from source_candidates import candidates
from discover_providers import discover
from extract_facts import extract
from public_source import read_page
from quota_terms import observe_terms, apply_terms, validate

TARGET = Path(__file__).resolve().parents[1] / "data/references.json"


def observe(plan):
    return extract(plan, read_page(plan["source"]["url"]))


def refresh(original, today, scan=observe, search=discover, terms=None, evidence=None, known_candidates=frozenset()):
    result = deepcopy(original)
    plans = result["plans"]
    primary = [p for p in plans if not p["id"].startswith("index-")]
    ids = {p["id"] for p in plans}
    failures = []
    counts = {"checked": 0, "observed_rules": 0, "changed_rules": 0, "renewed": 0, "added": 0}
    try:
        indexed = {p["id"]: p for p in search(primary)}
    except Exception:
        indexed = {}
        failures.append("discovery")

    counts.update(term_observations=0, term_updates=0, term_fetch_failures=[])
    claims = {p["id"]: [] for p in plans}
    counts["disputed"] = []
    counts["dispute_updates"] = 0
    counts["source_candidates"] = []
    # Classify only existing provider observations. No extra requests.
    outcomes = {}
    def observations(plan):
        pages = {}
        issues = set()
        values = collect(plan, pages, issues)
        return values, candidates(plan, pages, today, known_candidates), issues

    def collect(plan, pages, issues):
        failed = set()
        def fetch(url):
            if url not in pages:
                try:
                    pages[url] = read_page(url)
                except Exception:
                    failed.add(url)
                    raise
            return pages[url]
        facts, urls = {}, []
        try:
            if terms:
                facts, urls = terms(plan, fetch, claims[plan["id"]]) if terms is observe_terms else terms(plan)
                for r in plan["rules"]:
                    if r["id"] in facts:
                        validate(facts[r["id"]], r)
        except Exception:
            issues.add("terms")
            facts, urls = {}, []
        if failed:
            issues.add("fetch")
            counts["term_fetch_failures"].append(plan["id"])
        direct = {key: f["limit"] for key, f in facts.items() if "limit" in f}
        if direct and urls and set(direct) == {r["id"] for r in plan["rules"]}:
            return direct, facts, urls, True
        # Never silently replace direct evidence with an older index value.
        if any("limit" in r.get("termEvidence", {}).get("fields", []) for r in plan["rules"]):
            return {}, facts, urls, True
        return numeric(plan, fetch, issues), facts, urls, False

    def numeric(plan, fetch, issues):
        try:
            if plan["id"].startswith("index-"):
                entry = indexed.get(plan["id"])
                if entry and entry["provider"] == plan["provider"] and entry["source"]["url"] == plan["source"]["url"]:
                    new, old = entry["rules"][0], plan["rules"][0]
                    if all(new[k] == old[k] for k in ("metric", "unit", "window", "scope", "id")):
                        return {old["id"]: new["limit"]}
                return {}
            return extract(plan, fetch(plan["source"]["url"])) if scan is observe else scan(plan)
        except Exception:
            issues.add("scan")
            return {}

    with ThreadPoolExecutor(max_workers=5) as pool:
        for before, plan, ((values, facts, urls, direct), links, issues) in zip(original["plans"], plans, pool.map(observations, plans)):
            provider = plan["provider"]
            state = outcomes.setdefault(provider, set())
            if issues:
                state.add("failed")
            counts["source_candidates"].extend(links[:max(0, 128 - len(counts["source_candidates"]))])
            rows = claims[plan["id"]]
            if evidence:
                rows.extend(evidence(plan))
            for rule in plan["rules"]:
                key = rule["id"]
                incoming = [row for row in rows if row["rule"] == key]
                if key in facts and len(urls) == 1:
                    incoming.extend(bound(plan, rule, {k: v for k, v in facts[key].items() if k != "resetAt"}, urls[0]))
                if values and key in values and not direct and not plan["id"].startswith("index-") and rule.get("fieldEvidence"):
                    incoming.extend(bound(plan, rule, {"limit": values[key]}, plan["source"]["url"]))
                disputes = classify(plan, rule, incoming, today.isoformat())
                if disputes:
                    if rule.get("disputes") != disputes:
                        counts["dispute_updates"] += 1
                    rule["disputes"] = disputes
                    counts["disputed"].append(key)
            counts["checked"] += 1
            if any(r.get("disputes") for r in plan["rules"]):
                state.add("quarantined")
                # Quarantine shared review dates until owner resolution.
                continue
            updates = 0
            old_limits = {r["id"]: r["limit"] for r in plan["rules"]}
            if terms:
                updates, missing = apply_terms(plan, facts, urls, today)
                counts["term_observations"] += len(facts)
                counts["term_updates"] += updates
                if missing:
                    state.add("unsupported")
                failures.extend("terms-" + key for key in missing)
            # The date belongs to the full card. Never renew partial evidence.
            if not values or set(values) != {r["id"] for r in plan["rules"]}:
                state.add("unsupported")
                failures.append(plan["id"])
                continue
            if not all(isinstance(v, str) and len(v) <= 64 and
                       re.fullmatch(r"(0|[1-9][0-9]*)(\.[0-9]+)?", v) for v in values.values()):
                state.add("unsupported")
                failures.append(plan["id"])
                continue
            counts["observed_rules"] += len(values)
            source = plan["source"]
            changed = [r for r in plan["rules"] if Decimal(values[r["id"]]) != Decimal(old_limits[r["id"]])]
            if changed or plan != before:
                state.add("updated")
            due = dt.date.fromisoformat(source["reviewDue"]) <= today + dt.timedelta(days=1)
            if not changed and not due and not (direct and updates):
                continue
            for rule in changed:
                rule["limit"] = values[rule["id"]]
            counts["changed_rules"] += len(changed)
            counts["renewed"] += 1
            if direct:
                source["locator"] = urls[0]
            elif plan["id"].startswith("index-"):
                source["locator"] = indexed[plan["id"]]["source"]["locator"]
            source.update(checkedAt=today.isoformat(), reviewDue=(today + dt.timedelta(days=7)).isoformat(),
                          method="automatic")

    counts["term_fetch_failures"].sort()
    names = {p["provider"].casefold() for p in plans}
    for key, entry in sorted(indexed.items()):
        if key not in ids and key.startswith("index-") and entry["provider"].casefold() not in names:
            plans.append(entry)
            names.add(entry["provider"].casefold())
            counts["added"] += 1
    counts["unresolved"] = [r["id"] for p in plans for r in p["rules"]
        if any((not d["from"] or d["from"] <= str(today)) and (not d["until"] or d["until"] > str(today)) for d in r.get("disputes", []))
        or r.get("aggregation") in (None, "pending") or r.get("resetZone") == "unknown"
        or (r["window"] in ("day","week","month","year") and not r.get("resetZone"))
        or r.get("termEvidence", {}).get("reviewDue", "9999") <= today.isoformat()
        or p["source"]["reviewDue"] <= today.isoformat()]
    if result != original:
        # Last component is a monotone revision, not necessarily a calendar day.
        year, month, revision = map(int, original["version"].split("."))
        if (today.year, today.month) > (year, month):
            year, month, revision = today.year, today.month, 0
        result["version"] = f"{year}.{month}.{revision+1}"
    counts['semantic_gate'] = impact(original, result, today)
    # A provider with several plans contributes once, with failures first.
    categories = ("failed", "quarantined", "unsupported", "updated", "unchanged")
    population = dict.fromkeys(categories, 0)
    for state in outcomes.values():
        population[next((key for key in categories if key in state), "unchanged")] += 1
    proposal = "none" if original == result else (
        "candidate" if counts["semantic_gate"]["eligible"] else "blocked")
    counts["operations"] = dict(inspected=len(outcomes), proposal=proposal, **population)
    return result, counts, failures


def main():
    parser = argparse.ArgumentParser(allow_abbrev=False)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    original = json.loads(TARGET.read_text())
    today = dt.datetime.now(dt.timezone.utc).date()
    started = time.monotonic()
    data, counts, failures = refresh(original, today, terms=observe_terms)
    health = dict(durationMs=int((time.monotonic()-started)*1000),
                  failed=not any(counts.get(k) for k in ("observed_rules", "added", "term_updates", "dispute_updates")),
                  failures=len(failures), termFailures=len(counts["term_fetch_failures"]),
                  discovered=counts["added"], operations=counts["operations"])
    counts["unresolved_definition"] = "Legacy aggregation, reset and freshness checks plus active disputes. See currentUnresolved for account-aware coverage."
    report = json.dumps({**counts, "retry_next_run": failures}, sort_keys=True)
    print(report)
    if os.getenv("GITHUB_STEP_SUMMARY"):
        coverage = subprocess.run(
            ["node", str(TARGET.parents[1]/"scripts/coverage.ts"), today.isoformat(), "monitor"],
            input=json.dumps(health), capture_output=True, text=True, check=True, timeout=15)
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
            summary.write(coverage.stdout + "\n")
            summary.write("### Catalog observations\n\n```json\n" + report + "\n```\n")
    if not counts["observed_rules"] and not counts["added"] and not counts["term_updates"] and not counts["dispute_updates"]:
        sys.exit("No usable observations")
    if args.write and data != original:
        TARGET.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
