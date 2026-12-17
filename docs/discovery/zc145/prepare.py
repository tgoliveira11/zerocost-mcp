"""ZC-145 offline, deterministic drafts. No transport, addresses or customer inputs."""
import csv
import hashlib
import io
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
PRIVATE = HERE.parents[2] / "private-evidence" / "zc145"
DATA = HERE.parents[2] / "data" / "references.json"
PIN = "c2e038e70c369cdcd2334ebeb69ac8769dbb047c01bf1b3055847898506e9672"
QUESTIONS = {
    "CloudAMQP": "Does Little Lemur count messages on publish, delivery or both, and is the first-day cutoff shared by all instances?",
    "Fly.io": "How does the first-month benefit differ from later renewals, and what triggers conversion to paid usage?",
    "GitLab": "Which runner weights and namespace transfers affect the first-day compute allocation?",
    "Render": "Are concurrent services summed across the workspace, including time before suspension, and does the month begin on day one?",
    "Cockroach Labs": "How do clusters share the organization benefit, and how are monetary credits rounded and prorated?",
    "FairValid": "Which validation operations consume credits, and can unused credits carry forward?",
    "Fastly": "Do cached requests, retries or other Compute components count separately across services?",
    "Netlify": "Which resource classes share credits, and what changes after a mid-cycle team plan change?",
    "Resend": "How do recipient counts, repeated sends and separate daily limits interact with the monthly allowance?",
    "Rollbar": "Does the anniversary follow signup or invoice date, and how are repeated events, filtering and Pacific daylight-saving changes handled?",
    "Codemagic": "Which machine classes qualify for individual build minutes, and how do parallel jobs count?",
    "Convex": "Which functions and internal invocations qualify, and which team resources have simultaneous limits?",
    "Deno": "Which Deploy generation is available to new accounts, and how do migrations affect inbound requests and eligibility?",
    "Emaillabs": "Can you confirm both daily and monthly limits and the counting rule for messages with multiple recipients?",
    "Honeycomb": "How do burst ceilings interact with the monthly event pool and sampling before ingestion?",
    "Mailazy": "Do accepted messages, recipients, retries and test sends count differently?",
    "Mailtrap": "How do daily restrictions interact with monthly live sending, and is sandbox testing excluded?",
    "Motomarks": "Which endpoints consume the recurring request quota, and how does it differ from throttling?",
    "PostHog": "Which analytics events count after filtering, and do other products share this allowance?",
    "Postmark": "Are inbound messages and integration tests included in the same counter as outbound delivery?",
    "Zuplo": "Does the meter count gateway requests, upstream calls, failures or retries, and how does throttling differ?",
    "anon.li": "Which API operations debit the allowance, and do any response headers actually describe that allowance?",
    "Auth0": "How are linked identities and repeat activity deduplicated across applications and tenants?",
    "Clerk": "What qualifies a retained user, over what interval, and how is distinct activity counted across applications?",
    "Descope": "Which identities qualify, how do tenant memberships overlap and which service accounts are excluded?",
    "Backblaze": "How are stored bytes integrated over time, which byte convention and month divisor apply, and when does rounding occur?",
    "DigitalOcean": "How does each application's runtime contribute to the team transfer pool, and how are partial periods and rounding handled?",
    "Grafana Labs": "What sampling cadence, activity definition, percentile algorithm, rounding and missing-slot policy apply to active series?",
    "Aserto": "Is the allowance based on directory seats or active users, and which editions still accept signups?",
    "Bitbucket Pipelines": "How do workspace boundaries, runner weights and self-hosted exclusions affect minutes?",
    "Bugsnag": "Are billable events measured before or after sampling, filtering and throttling?",
    "CircleCI": "What resource-specific credit schedule applies, and is there a separate fixed minute allowance?",
    "Elastic APM": "Is recurring hosted APM available, and do transactions or ingestion volumes determine the allowance?",
    "Elastic Email": "Does any daily sending allowance survive onboarding without upgrading?",
    "LogBrew": "Is the current product available, and is its meter based on log volume, events or grouped errors?",
    "Muscula": "Can new accounts join, and how do repeated errors within the same group count?",
    "PubNub": "Do transactions, messages or active users determine usage, and how is fan-out counted?",
    "SendGrid": "Which new accounts receive only a trial, when does it expire and which legacy accounts retain recurring access?",
    "SparkPost": "Can new accounts use the offer, and how do recipients, sends and API rate limits differ?",
}


def prepare():
    raw = DATA.read_bytes()
    if hashlib.sha256(raw).hexdigest() != PIN:
        raise ValueError("Reassess evidence gaps before updating the pinned drafts")
    plans = json.loads(raw)["plans"]
    drafts = ["# Technical questions · unsent drafts", ""]
    register = io.StringIO()
    writer = csv.writer(register, lineterminator="\n")
    writer.writerow(["provider","plan","rules","source","state","response","authority","permitted_use","decision"])
    seen = set()
    for p in sorted(plans, key=lambda p: p["provider"].casefold()):
        name = p["provider"]
        rules = [r for r in p["rules"] if r.get("aggregation", "pending") == "pending"
                 or r.get("resetZone") == "unknown" or r.get("resetBasis") == "billing-cycle"]
        if not rules:
            continue
        if name in seen:
            raise ValueError("Consolidate provider plans")
        seen.add(name)
        focus = QUESTIONS[name]
        prompts = []
        for r in rules:
            prompts.append(f"Does the “{r['metric']}” meter apply per {r['scope']} for each {r['window']}? Is “{r['unit']}” the right unit, and what is the exact scope?")
            if r.get("resetBasis") == "billing-cycle":
                prompts.append("Which account date anchors the billing cycle, and how do short months, leap days and partial periods affect renewal?")
        prompts.extend([focus,
            "Is the interval fixed, calendar-based, rolling or account-specific? What exact reset instant, timezone, daylight-saving treatment and boundary exceptions apply?",
            "Which other limits, pooling rules, exceptions or paid prerequisites apply? Are new commercial users eligible for recurring access without a card, and can overages trigger charges?",
            "Could you point us to the official public source, applicable edition and effective date for each answer?"])
        drafts.extend([f"## {name}", "", f"**Subject** — Clarification of {name} usage accounting", "",
                       f"Hello {name} team,", "",
                       f"We are checking a public reference labeled “{p['name']}”. We cannot establish its complete current accounting rules. Could you clarify the following?", ""])
        drafts.extend(f"{i}. {q}" for i,q in enumerate(dict.fromkeys(prompts),1))
        drafts.extend(["","Thank you for your help.",""])
        writer.writerow([name,p["id"]," ".join(r["id"] for r in rules),p["source"]["url"],
                         "draft","none","unverified","none","pending"])
    assert seen == set(QUESTIONS)
    return {"drafts.md":"\n".join(drafts), "register.csv":register.getvalue()}


if __name__ == "__main__":
    out = prepare()
    assert out == prepare()
    if sys.argv[1:] not in ([], ["--write"]):
        raise SystemExit("Expected no argument or --write")
    if sys.argv[1:]:
        if PRIVATE.parent.is_symlink():
            raise ValueError("Unsafe destination")
        PRIVATE.mkdir(mode=0o700, parents=True, exist_ok=False)
        for name, body in out.items():
            with (PRIVATE / name).open("x", encoding="utf-8") as handle:
                handle.write(body)
    rows = list(csv.DictReader(io.StringIO(out["register.csv"])))
    messages = out["drafts.md"].split("\n## ")[1:]
    assert len(rows) == len(messages) == len({row["provider"] for row in rows}) == 39
    for row,message in zip(rows,messages):
        assert row["provider"] == message.splitlines()[0]
        assert row["state"] == "draft" and row["permitted_use"] == "none"
        assert all(k in message for k in ("reset instant","timezone","scope","exceptions","effective date"))
        assert "@" not in message and "://" not in message
    print("PASS 39 unique unsent drafts, no addresses, complete reset questions and matching register")
