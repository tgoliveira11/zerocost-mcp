"""Synthetic observations with deliberately different values from provider data."""

import unittest

from scripts.extract_facts import extract


# Each fixture pins its own identity and dimensional expectation independently.
# The placeholder is substituted twice to detect constant outputs or stale fallback.
CASES = [
    ("Aiven", "aiven-quota", "disk-storage", "GB", "instant",
     "Free PostgreSQL services include: 8 GB RAM # GB disk storage"),
    ("AWS", "aws-quota", "requests", "count", "month",
     "Lambda free tier includes # requests per month"),
    ("Backblaze", "backblaze-quota", "storage", "GB", "month",
     "First #GB storage is always free"),
    ("Clerk", "clerk-quota", "monthly-retained-users", "count", "month",
     "Included in Hobby: # MRU limit per app"),
    ("Cloudflare", "cloudflare-workers-free-requests", "requests", "count", "day",
     "Workers Free plan has a daily request limit of # requests"),
    ("Cockroach Labs", "cockroach-labs-quota", "monthly-resource-benefit", "USD", "month",
     "Basic pay-as-you-go CockroachDB Cloud organization is given $# of resource consumption for free each month"),
    ("Convex", "convex-quota", "function-calls", "count", "month",
     "Function calls Free: #/month total Starter: 7/month"),
    ("Deno", "deno-quota", "inbound-http-requests", "count", "month",
     "Free $0/month Requests/month: Allowed inbound HTTP requests to your deployments per month # Egress"),
    ("DigitalOcean", "digitalocean-quota", "outbound-transfer-contribution", "GiB", "month",
     "Each free app includes # GiB of outbound data transfer per month"),
    ("Fastly", "fastly-quota", "compute-requests", "count", "month",
     "Compute Requests (per month) # Compute requests free"),
    ("Firebase", "firebase-spark-firestore-document-reads", "firestore-document-reads", "count", "day",
     "Free tier Quota Document reads # per day Document writes 7 per day"),
    ("Fly.io", "fly-io-quota", "included-usage", "USD", "month",
     "Free plan With a credit card: you get $# of usage every month"),
    ("GitHub", "github-free-actions-cache-storage", "actions-cache-storage", "GiB", "hour",
     "gibibyte (GiB) Actions cache storage is a separate allowance of # GB per repository"),
    ("GitLab", "gitlab-quota", "compute-minutes", "minutes", "month",
     "Free tier namespaces receive # compute minutes per month"),
    ("Grafana Labs", "grafana-labs-quota", "active-series", "count", "month",
     "Free metrics Limited to # active series per month"),
    ("Honeycomb", "honeycomb-quota", "events", "count", "month",
     "Free Event Volume: Up to # per month Metrics Data Points: 7"),
    ("IBM Cloud", "ibm-cloud-quota", "data-storage", "GB", "instant",
     "Cloudant Lite plan includes # GB of storage"),
    ("Koyeb", "koyeb-quota", "free-instances", "count", "instant",
     "Each organization is limited to # Free Instances"),
    ("Microsoft Azure", "microsoft-azure-quota", "data-storage", "GB", "instant",
     "Free tier is enabled on an account with 123 RU/s and # GB of storage in the account for free"),
    ("MongoDB", "mongodb-quota", "data-storage", "GB", "instant",
     "Data storage space as follows: Free clusters: # GB"),
    ("Neon", "neon-free-account-storage", "storage", "GB", "instant",
     "Plan feature Free Launch Storage 7 GB/project, # GB account total"),
    ("Neon", "neon-free-postgres-storage", "postgres-storage", "GB", "instant",
     "Plan feature Free Launch Storage # GB/project, 7 GB account total"),
    ("Netlify", "netlify-free-usage-credits", "usage-credits", "credits", "month",
     "Feature Free Personal Pro Enterprise Included credits per month # credit limit"),
    ("Oracle Cloud", "oracle-always-free-combined-volume-storage", "combined-volume-storage", "GB", "instant",
     "Your account comes with # GB of Always Free block volume storage"),
    ("PostHog", "posthog-quota", "analytics-events", "count", "month",
     "Analytics The first # events are free, every month"),
    ("Render", "render-free-web-running-instance-hours", "running-instance-hours", "hours", "month",
     "Render grants # Free instance hours to each workspace per calendar month"),
    ("Resend", "resend-monthly-emails", "emails", "count", "month",
     "Free accounts have the following: Transactional emails: daily email quota of 7 emails/day and # emails/month"),
    ("Resend", "resend-quota", "emails", "count", "day",
     "Free accounts have the following: Transactional emails: daily email quota of # emails/day and 7 emails/month"),
    ("Sentry", "sentry-quota", "users", "count", "instant",
     "Feature Developer Team Business Enterprise Users # Unlimited"),
    ("Supabase", "supabase-free-database-size", "database-size", "MB", "instant",
     "Usage Item Free Pro/Team Enterprise Database Size # MB per project"),
    ("Turso", "turso-database-count", "databases", "count", "instant",
     "Free $0/month Databases # Storage 7GB"),
    ("Upstash", "upstash-redis-free-redis-databases", "redis-databases", "count", "instant",
     "Redis A free account can have # databases"),
    ("Vercel", "vercel-hobby-domains", "domains", "count", "instant",
     "Feature Hobby Pro Domains per project # Unlimited"),
]


def fixture(case):
    provider, key, metric, unit, window, _ = case
    return {"provider": provider, "rules": [
        {"id": key, "metric": metric, "unit": unit, "window": window, "limit": "98765"}
    ]}


class Extraction(unittest.TestCase):
    def test_observed_changes_and_ambiguity(self):
        self.assertEqual(len({c[0] for c in CASES}), 31)
        self.assertEqual(len({c[1] for c in CASES}), 33)
        for case in CASES:
            with self.subTest(rule=case[1]):
                plan = fixture(case)
                first, second = (case[-1].replace("#", n) for n in ("23", "8,765"))
                self.assertEqual(extract(plan, first), {case[1]: "23"})
                self.assertEqual(extract(plan, second.encode()), {case[1]: "8765"})
                self.assertEqual(extract(plan, first + " " + second), {})
                self.assertEqual(extract(plan, case[-1].replace("#", "unlimited")), {})
                self.assertEqual(extract(plan, "98765"), {})
                self.assertEqual(extract(plan, "<script>" + first + "</script>"), {})
                plan["rules"][0]["unit"] = "wrong"
                self.assertEqual(extract(plan, first), {})

    def test_nested_markup_and_nonvisible_content(self):
        plan = fixture(CASES[0])
        text = CASES[0][-1]
        for tag in ["script", "style", "template", "del", "noscript"]:
            self.assertEqual(extract(plan, f"<{tag}>{text.replace('#','999')}</{tag}>"), {})
        visible = text.replace("#", "<b>0.250</b>")
        self.assertEqual(extract(plan, '<div hidden>' + text.replace("#","12") + '</div>' + visible),
                         {"aiven-quota": "0.25"})
        self.assertEqual(extract(plan, visible.replace("disk storage", "RAM")), {})
        self.assertEqual(extract(plan, visible.replace("GB", "GiB")), {})
        self.assertEqual(extract(plan, visible.replace("GB", "Gb")), {})
        self.assertEqual(extract(plan, b"\xff"), {})
        self.assertEqual(extract(plan, visible + " " * (3 * 1024 * 1024)), {})

    def test_exact_compact_counts_and_independent_rules(self):
        aws = fixture(CASES[1])
        for shown, expected in [("1.25M","1250000"), ("two million","2000000"), ("6K","6000"), ("0","0")]:
            self.assertEqual(extract(aws, CASES[1][-1].replace("#", shown)), {"aws-quota": expected})
        for invalid in ["-7", "1e3", "1.5", "1,23", "2GB"]:
            self.assertEqual(extract(aws, CASES[1][-1].replace("#", invalid)), {})
        plan = fixture(CASES[26])
        plan["rules"] += fixture(CASES[27])["rules"]
        both = CASES[26][-1].replace("#","123")
        self.assertEqual(extract(plan, both), {"resend-monthly-emails":"123", "resend-quota":"7"})
        self.assertEqual(extract(plan, both.replace("emails/month","emails/week")), {"resend-quota":"7"})


if __name__ == "__main__":
    unittest.main()
