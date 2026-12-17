"""Refresh factual reference plans. Never write provider HTML or activate a proposal."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
import datetime as dt
import json
import os
from pathlib import Path
import re
import sys

from discover_providers import discover
from extract_facts import extract
from public_source import read_page

TARGET = Path(__file__).resolve().parents[1] / "data/references.json"


def observe(plan):
    return extract(plan, read_page(plan["source"]["url"]))


def refresh(original, today, scan=observe, search=discover):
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

    def observations(plan):
        try:
            if plan["id"].startswith("index-"):
                entry = indexed.get(plan["id"])
                if entry and entry["provider"] == plan["provider"] and entry["source"]["url"] == plan["source"]["url"]:
                    new, old = entry["rules"][0], plan["rules"][0]
                    if all(new[k] == old[k] for k in ("metric", "unit", "window", "scope", "id")):
                        return {old["id"]: new["limit"]}
                return {}
            return scan(plan)
        except Exception:
            return {}

    with ThreadPoolExecutor(max_workers=5) as pool:
        for plan, values in zip(plans, pool.map(observations, plans)):
            counts["checked"] += 1
            # The date belongs to the full card. Never renew partial evidence.
            if not values or set(values) != {r["id"] for r in plan["rules"]}:
                failures.append(plan["id"])
                continue
            if not all(isinstance(v, str) and len(v) <= 64 and
                       re.fullmatch(r"(0|[1-9][0-9]*)(\.[0-9]+)?", v) for v in values.values()):
                failures.append(plan["id"])
                continue
            counts["observed_rules"] += len(values)
            source = plan["source"]
            changed = [r for r in plan["rules"] if values[r["id"]] != r["limit"]]
            due = dt.date.fromisoformat(source["reviewDue"]) <= today + dt.timedelta(days=1)
            if not changed and not due:
                continue
            for rule in changed:
                rule["limit"] = values[rule["id"]]
            counts["changed_rules"] += len(changed)
            counts["renewed"] += 1
            if plan["id"].startswith("index-"):
                source["locator"] = indexed[plan["id"]]["source"]["locator"]
            source.update(checkedAt=today.isoformat(), reviewDue=(today + dt.timedelta(days=7)).isoformat(),
                          method="automatic")

    names = {p["provider"].casefold() for p in plans}
    for key, entry in sorted(indexed.items()):
        if key not in ids and key.startswith("index-") and entry["provider"].casefold() not in names:
            plans.append(entry)
            names.add(entry["provider"].casefold())
            counts["added"] += 1
    if result != original:
        # Last component is a monotone revision, not necessarily a calendar day.
        year, month, revision = map(int, original["version"].split("."))
        if (today.year, today.month) > (year, month):
            year, month, revision = today.year, today.month, 0
        result["version"] = f"{year}.{month}.{revision+1}"
    return result, counts, failures


def main():
    parser = argparse.ArgumentParser(allow_abbrev=False)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    original = json.loads(TARGET.read_text())
    data, counts, failures = refresh(original, dt.datetime.now(dt.timezone.utc).date())
    report = json.dumps({**counts, "retry_next_run": failures}, sort_keys=True)
    print(report)
    if os.getenv("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
            summary.write("### Catalog observations\n\n```json\n" + report + "\n```\n")
    if not counts["observed_rules"] and not counts["added"]:
        sys.exit("No usable observations")
    if args.write and data != original:
        TARGET.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
