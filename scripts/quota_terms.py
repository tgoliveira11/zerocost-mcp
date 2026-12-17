"""Refresh only typed quota fields from reviewed, fixed first-party endpoints."""
from datetime import timedelta
from decimal import Decimal
import re
from zoneinfo import ZoneInfo
from public_source import read_page
import primary_terms
import index_terms

FIELDS = {"aggregation", "resetZone", "resetBasis", "resetAt", "limit"}


# Fixed sites reviewed during the initial gap audit. Do not add discovered URLs dynamically.
WATCH = {
    "Backblaze": "https://www.backblaze.com/cloud-storage/pricing",
    "Clerk": "https://clerk.com/pricing",
    "Convex": "https://docs.convex.dev/production/state/limits",
    "Deno": "https://deno.com/deploy/pricing",
    "DigitalOcean": "https://www.digitalocean.com/pricing/app-platform",
    "Grafana Labs": "https://grafana.com/pricing/",
    "Honeycomb": "https://www.honeycomb.io/pricing",
    "PostHog": "https://posthog.com/pricing",
    "Aserto": "https://www.aserto.com/pricing",
    "Bitbucket Pipelines": "https://support.atlassian.com/bitbucket-cloud/docs/manage-your-plan-and-billing/",
    "Bugsnag": "https://www.bugsnag.com/pricing",
    "CircleCI": "https://circleci.com/pricing/",
    "Elastic APM": "https://www.elastic.co/apm",
    "Elastic Email": "https://elasticemail.com/email-api-pricing",
    "LogBrew": "https://logbrew.co/",
    "Muscula": "https://www.muscula.com/",
    "PubNub": "https://www.pubnub.com/pricing/",
    "SendGrid": "https://support.sendgrid.com/hc/en-us/articles/35270136965403-Overview-of-60-Day-Free-Trial-Plans-for-New-SendGrid-Accounts",
    "SparkPost": "https://developers.sparkpost.com/api/"
}


MONTHLY = {
    "CloudAMQP": ("index-cloudamqp-com", "index-cloudamqp-com-quota", "messages", "resource", "count"),
    "Fly.io": ("fly-io-sample", "fly-io-quota", "included-usage", "organization", "USD"),
    "GitLab": ("gitlab-sample", "gitlab-quota", "compute-minutes", "namespace", "minutes"),
    "Render": ("render-free-web", "render-free-web-running-instance-hours", "running-instance-hours", "workspace", "hours"),
}


def scoped_month(plan, facts, pages, claims):
    """Require the reviewed base selector plus an exact scoped reset sentence."""
    from extract_facts import visible
    from evidence_conflicts import bound
    pid, key, metric, scope, unit = MONTHLY[plan["provider"]]
    row = facts.get(key, {})
    if plan["id"] != pid or row.get("resetBasis") != "calendar-month":
        return {}
    rule = next((r for r in plan["rules"] if r["id"] == key), None)
    if not rule or (rule["metric"], rule["scope"], rule["unit"], rule["window"]) != (metric, scope, unit, "month"):
        return {}
    zones = {"utc": "UTC", "pacific time": "America/Los_Angeles"}
    prefix = "free " + metric.replace("-", " ") + " quota per " + scope + " resets "
    schedule = r"on the first day of each month at (?:midnight|00:00) (utc|pacific time)"
    found = set()
    for url, page in pages.items():
        text = visible(page).lower()
        for sentence in re.split(r"[.!?] +", text):
            if not sentence.startswith(prefix):
                continue
            match = re.fullmatch(schedule + r"[.]?", sentence[len(prefix):])
            if not match:
                return {}
            zone = zones[match[1]]
            found.add(zone)
            if claims is not None:
                claims.extend(bound(plan, rule, {"resetZone": zone}, url))
    if len(found) == 1:
        row.update(resetZone=found.pop(), resetAt="first-day-midnight")
    elif len(found) > 1:
        return {}
    return facts


def explicit_reset(plan, html):
    """Accept only a counter-specific, unambiguous midnight declaration."""
    from extract_facts import visible
    text = visible(html).lower()
    results = {}
    zones = {"utc": "UTC", "pacific time": "America/Los_Angeles"}
    for r in plan["rules"]:
        if r["window"] not in ("month", "day"):
            continue
        metric = re.escape(r["metric"].replace("-", " "))
        boundary = " on the first day of each month" if r["window"] == "month" else " daily"
        pattern = (r"(?:^|[.!?] )free (?:tier |plan )?" + metric +
                   r" (?:allowance |quota )?resets?" + boundary +
                   r" at midnight (utc|pacific time)(?:[.]|$)")
        matches = set(re.findall(pattern, text))
        if len(matches) == 1:
            results[r["id"]] = dict(resetBasis="calendar-" + r["window"], resetZone=zones[matches.pop()])
        # A number alone cannot establish additivity. Require an explicit sum.
        if (r["metric"] in {"requests","emails","messages","events","minutes","function-calls","errors","transactions"}
                and re.search(r"(?:^|[.!?] )free (?:tier |plan )?" + metric +
                              r" usage is the sum of all " + metric + r" in the current "
                              + r["window"] + r"(?:[.]|$)", text)):
            results.setdefault(r["id"], {})["aggregation"] = "sum"
    return results


def observe_terms(plan, fetch=read_page, claims=None):
    module = index_terms if plan["id"].startswith("index-") else primary_terms
    if plan["provider"] in WATCH:
        url = WATCH[plan["provider"]]
        return explicit_reset(plan, fetch(url)), [url]
    urls = module.TERMS.get(plan["provider"], [])
    if not urls:
        return {}, []
    pages = {}
    for url in dict.fromkeys(urls):
        try:
            pages[url] = fetch(url)
        except Exception:
            continue
    facts = module.detect(plan, pages)
    if plan["provider"] in MONTHLY:
        return scoped_month(plan, facts, pages, claims), list(pages)
    if claims is not None:
        from evidence_conflicts import bound
        for url, page in pages.items():
            for key, values in explicit_reset(plan, page).items():
                rule = next(r for r in plan["rules"] if r["id"] == key)
                claims.extend(bound(plan, rule, values, url))
    # Supplemental boundary evidence is independent of how the price was found.
    if urls[0] in pages:
        for key, reset in explicit_reset(plan, pages[urls[0]]).items():
            row = facts.setdefault(key, {})
            if all(row.get(k, v) == v for k, v in reset.items()):
                row.update(reset)
            else:
                facts.pop(key)
    return facts, list(pages)


def validate(values, rule):
    if not values or not set(values) <= FIELDS:
        raise ValueError("Unexpected quota fields")
    if values.get("aggregation", "sum") not in {"sum", "current", "peak", "per-event"}:
        raise ValueError("Invalid aggregation")
    if "resetAt" in values and (values["resetAt"] != "first-day-midnight" or
            values.get("resetBasis") != "calendar-month" or "resetZone" not in values):
        raise ValueError("Incomplete calendar evidence")
    if "resetZone" in values:
        ZoneInfo(values["resetZone"])
    if "resetBasis" in values:
        periods = {"calendar-month": "month", "calendar-day": "day", "billing-cycle": "month"}
        if periods.get(values["resetBasis"]) != rule["window"]:
            raise ValueError("Inconsistent period")
    if "limit" in values and not re.fullmatch(r"(0|[1-9][0-9]*)(\.[0-9]+)?", values["limit"]):
        raise ValueError("Invalid allowance")


def apply_terms(plan, facts, urls, today):
    """Only renew when all previously managed fields are supported together."""
    changed = 0
    missing = []
    for rule in plan["rules"]:
        evidence = rule.get("termEvidence", {})
        fields = set(evidence.get("fields", []))
        values = facts.get(rule["id"], {})
        if not values or not fields <= values.keys() or not urls:
            if fields:
                missing.append(rule["id"])
            continue
        validate(values, rule)
        if "limit" in values and Decimal(values["limit"]) == Decimal(rule["limit"]):
            values = {**values, "limit": rule["limit"]}
        due = evidence.get("reviewDue", "") <= (today + timedelta(days=1)).isoformat()
        if (due or sorted(values) != sorted(fields) or set(urls) != set(evidence.get("urls", []))
                or any(rule.get(k) != v for k, v in values.items())):
            rule.update(values)
            rule["termEvidence"] = dict(fields=sorted(values), urls=urls,
                checkedAt=today.isoformat(), reviewDue=(today + timedelta(days=7)).isoformat())
            changed += 1
    return changed, missing
