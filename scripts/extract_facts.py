"""Offline, fail-closed extraction of selected public plan indicators.

Output is a review signal only. This module never fetches URLs, evaluates markup,
reads saved plan limits, approves records or changes evidence dates.
"""

import re
from decimal import Decimal, localcontext
from html.parser import HTMLParser


class Visible(HTMLParser):
    skip = {"script", "style", "template", "noscript", "svg", "iframe", "textarea",
            "object", "head", "canvas", "code", "pre", "del", "s"}
    void = {"br", "img", "hr", "input", "link", "meta", "source", "area", "base",
            "col", "embed", "param", "track", "wbr"}

    def __init__(self):
        super().__init__()
        self.parts = []
        self.blocked = []

    def handle_starttag(self, tag, attrs):
        if tag in self.void:
            return
        if self.blocked:
            if tag == self.blocked[-1]:
                self.blocked.append(tag)
            return
        attributes = dict(attrs)
        style = re.sub(r"\s+", "", attributes.get("style") or "").lower()
        if (tag in self.skip or "hidden" in attributes or attributes.get("aria-hidden") == "true"
                or "display:none" in style or "visibility:hidden" in style):
            self.blocked.append(tag)

    def handle_endtag(self, tag):
        if self.blocked and self.blocked[-1] == tag:
            self.blocked.pop()

    def handle_data(self, data):
        if not self.blocked and data.strip():
            self.parts.append(data.strip())
            if len(self.parts) > 100000:
                raise ValueError("Oversized layout")


def visible(html):
    if not isinstance(html, (str, bytes)) or len(html) > 3 * 1024 * 1024:
        return ""
    if isinstance(html, bytes):
        html = html.decode("utf-8")
    if "\0" in html:
        return ""
    parser = Visible()
    parser.feed(html)
    parser.close()
    if parser.blocked:
        return ""
    return " ".join(" ".join(parser.parts).split())


# A compact count can have a thousands/millions suffix. Unit sizes never do.
NUM = r"(?<![\w.,+\-])(?P<n>[1-9]\d{0,2}(?:,\d{3}){1,8}|(?:0|[1-9]\d{0,24})(?:\.\d{1,12})?|one|two|three)"
SCALE = r"(?: *(?P<scale>million|thousand|[km]))?"
WORDS = {"one": "1", "two": "2", "three": "3"}


def amount(match):
    raw = match["n"].lower().replace(",", "")
    scale = (match.groupdict().get("scale") or "").lower()
    with localcontext() as ctx:
        ctx.prec = 64
        number = Decimal(WORDS.get(raw, raw))
        if scale:
            number *= 1000 if scale in ("k", "thousand") else 1000000
        return format(number.normalize(), "f")


# Each selector names the provider, expected rule dimensions, mandatory context
# and a local observation. {n} is an exact quantity, {k} permits a compact count.
# Do not relax selectors when a source changes layout. Review a new fixture first.
SELECTORS = {
    "aiven-quota": ("Aiven", "disk-storage", "GB", "instant", "",
        r"Free PostgreSQL services include:.{0,120}?\bRAM {n} GB disk storage\b"),
    "aws-quota": ("AWS", "requests", "count", "month", "Lambda",
        r"free tier includes {k} requests(?: and [\d,]+ GB-seconds)? per month\b"),
    "backblaze-quota": ("Backblaze", "storage", "GB", "month", "",
        r"First {n} *GB storage is always free\b"),
    "clerk-quota": ("Clerk", "monthly-retained-users", "count", "month", "Included in Hobby",
        r"{k} MRU limit per app\b"),
    "cloudflare-workers-free-requests": ("Cloudflare", "requests", "count", "day", "",
        r"Workers Free plan (?:have|has) a daily request limit of {k} requests\b"),
    "cockroach-labs-quota": ("Cockroach Labs", "monthly-resource-benefit", "USD", "month", "Basic",
        r"pay-as-you-go CockroachDB Cloud organization.{0,105}?is given \${n} of resource consumption.{0,150}?for free each month\b"),
    "convex-quota": ("Convex", "function-calls", "count", "month", "",
        r"Function calls Free: {k}/month total\b"),
    "deno-quota": ("Deno", "inbound-http-requests", "count", "month", "",
        r"Free \$0 ?/month.{0,100}?Requests/month: Allowed inbound HTTP requests to your deployments per month {k}(?= Egress)"),
    "digitalocean-quota": ("DigitalOcean", "outbound-transfer-contribution", "GiB", "month", "",
        r"Each free app includes {n} GiB of outbound data transfer per month\b"),
    "fastly-quota": ("Fastly", "compute-requests", "count", "month", "Compute Requests (per month)",
        r"{k} Compute requests free\b"),
    "firebase-spark-firestore-document-reads": ("Firebase", "firestore-document-reads", "count", "day", "",
        r"Free tier Quota.{0,70}?Document reads {k} per day\b"),
    "fly-io-quota": ("Fly.io", "included-usage", "USD", "month", "Free plan",
        r"With a credit card: you get \${n} of usage every month\b"),
    "github-free-actions-cache-storage": ("GitHub", "actions-cache-storage", "GiB", "hour", "gibibyte (GiB)",
        r"(?:Actions cache storage is a separate allowance of|peak usage for each hour\. The included allowance is) {n} GB per repository\b"),
    "gitlab-quota": ("GitLab", "compute-minutes", "minutes", "month", "",
        r"Free tier namespaces receive {k} compute minutes per month\b"),
    "grafana-labs-quota": ("Grafana Labs", "active-series", "count", "month", "",
        r"Free\b.{0,260}?Limited to {k} active series per month\b"),
    "honeycomb-quota": ("Honeycomb", "events", "count", "month", "",
        r"Free Event Volume: Up to {k}(?: events)? per month\b"),
    "ibm-cloud-quota": ("IBM Cloud", "data-storage", "GB", "instant", "Cloudant",
        r"Lite plan includes {n} GB of storage\b"),
    "koyeb-quota": ("Koyeb", "free-instances", "count", "instant", "",
        r"Each organization is limited to {n} Free Instances?\b"),
    "microsoft-azure-quota": ("Microsoft Azure", "data-storage", "GB", "instant", "",
        r"free tier is enabled on an account.{0,64}?RU/s and {n} GB of storage in the account for free\b"),
    "mongodb-quota": ("MongoDB", "data-storage", "GB", "instant", "",
        r"data storage space as follows: Free clusters: {n} GB\b"),
    "neon-free-account-storage": ("Neon", "storage", "GB", "instant", "Plan feature Free Launch",
        r"Storage [0-9.,]+ GB/project, {n} GB account total\b"),
    "neon-free-postgres-storage": ("Neon", "postgres-storage", "GB", "instant", "Plan feature Free Launch",
        r"Storage {n} GB/project, [0-9.,]+ GB account total\b"),
    "netlify-free-usage-credits": ("Netlify", "usage-credits", "credits", "month", "",
        r"Feature Free Personal Pro Enterprise Included credits per month[^0-9]{0,145}? {k} credit limit\b"),
    "oracle-always-free-combined-volume-storage": ("Oracle Cloud", "combined-volume-storage", "GB", "instant", "",
        r"Your account comes with {n} GB of Always Free block volume storage\b"),
    "posthog-quota": ("PostHog", "analytics-events", "count", "month", "",
        r"Analytics (?:Remove )?The first {k} events are free ?, every month\b"),
    "render-free-web-running-instance-hours": ("Render", "running-instance-hours", "hours", "month", "",
        r"Render grants {n} Free instance hours to each workspace per calendar month\b"),
    "resend-monthly-emails": ("Resend", "emails", "count", "month", "Free accounts have the following",
        r"Transactional emails: daily email quota of [0-9,]+ emails/day and {k} emails/month\b"),
    "resend-quota": ("Resend", "emails", "count", "day", "Free accounts have the following",
        r"Transactional emails: daily email quota of {k} emails/day\b"),
    "sentry-quota": ("Sentry", "users", "count", "instant", "",
        r"Feature Developer Team Business Enterprise Users {n} Unlimited\b"),
    "supabase-free-database-size": ("Supabase", "database-size", "MB", "instant", "",
        r"Usage Item Free Pro/Team Enterprise.{0,145}?Database Size {n} MB per project\b"),
    "turso-database-count": ("Turso", "databases", "count", "instant", "",
        r"Free \$0/month Databases {k} Storage\b"),
    "upstash-redis-free-redis-databases": ("Upstash", "redis-databases", "count", "instant", "Redis",
        r"A free account can have {n} databases?\b"),
    "vercel-hobby-domains": ("Vercel", "domains", "count", "instant", "Feature Hobby Pro",
        r"Domains per project {n} Unlimited\b"),
}


def extract(plan, html):
    """Return unique normalized observations only, with no stale-value fallback."""
    try:
        text = visible(html)
    except (ValueError, AssertionError, RecursionError):
        return {}
    if not text:
        return {}
    results = {}
    for rule in plan["rules"]:
        key = rule["id"]
        if key not in SELECTORS:
            continue
        provider, metric, unit, window, context, selector = SELECTORS[key]
        if (plan["provider"], rule["metric"], rule["unit"], rule["window"]) != (
                provider, metric, unit, window):
            continue
        if context and context.casefold() not in text.casefold():
            continue
        pattern = selector.replace("{n}", NUM).replace("{k}", NUM + SCALE)
        # Bytes (B) and bits (b) cannot be compared as the same unit.
        for symbol in ("GiB", "GB", "MB"):
            pattern = pattern.replace(symbol, "(?-i:" + symbol + ")")
        matches = set()
        for observation in re.finditer(pattern, text, re.IGNORECASE | re.ASCII):
            matches.add(amount(observation))
            if len(matches) > 1:
                break
        if len(matches) == 1:
            value = matches.pop()
            if unit != "count" or "." not in value:
                results[key] = value
    return results
