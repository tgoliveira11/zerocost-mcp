"""Bounded evidence for original monthly meters. Do not extrapolate daily zones."""
import re

if __package__:
    from .extract_facts import visible
else:
    from extract_facts import visible


# One reviewed URL per selector. Public metadata is never a network destination.
TERMS = {
    "AWS": ["https://aws.amazon.com/lambda/pricing/",
            "https://docs.aws.amazon.com/aws-cost-management/latest/APIReference/API_payments_BillingPeriod.html"],
    "Cockroach Labs": ["https://docs.cockroachlabs.com/docs/cockroachcloud/plan-your-cluster-basic"],
    "Fastly": ["https://www.fastly.com/documentation/guides/organizations-and-accounts/billing/about-the-charges-on-your-bill/"],
    "Fly.io": ["https://docs.fly.io/about/free-plan"],
    "GitLab": ["https://docs.gitlab.com/ci/pipelines/compute_minutes/"],
    "Netlify": ["https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/"],
    "Render": ["https://render.com/docs/free"],
    "Resend": ["https://resend.com/docs/knowledge-base/account-quotas-and-limits"],
}

# Positive, meter-specific assertions. Never assume "monthly" alone means day one.
RULES = {
    "AWS": ("aws-quota", "requests", "calendar-month", (
        r"total requests [–-] free tier requests = monthly billable requests",
        r"first day of the billing period, inclusive, as the timestamp of 00:00:00 utc on that day",
    )),
    "Cockroach Labs": ("cockroach-labs-quota", "monthly-resource-benefit", "billing-cycle", (
        r"every monthly billing cycle, this free monthly resource benefit can be spent across all cockroachdb basic clusters",
    )),
    "Fastly": ("fastly-quota", "compute-requests", "billing-cycle", (
        r"first time a free tier is exceeded during the billing period",
    )),
    "Fly.io": ("fly-io-quota", "included-usage", "calendar-month", (
        r"with a card, you get the full \$[0-9.]{1,10} in your first month, and a new \$[0-9.]{1,10} on the 1st of every month",
    )),
    "GitLab": ("gitlab-quota", "compute-minutes", "calendar-month", (
        r"usage resets to (?:0 )?for all namespaces on the first day of each month\. if a compute quota is enabled, the quota also resets",
    )),
    "Netlify": ("netlify-free-usage-credits", "usage-credits", "billing-cycle", (
        r"monthly plan credits are included with your plan each billing cycle\. the balance resets at the start of each cycle",
    )),
    "Render": ("render-free-web-running-instance-hours", "running-instance-hours", "calendar-month", (
        r"free instance hours to each workspace per calendar month",
    )),
    "Resend": ("resend-monthly-emails", "emails", "billing-cycle", (
        r"sending stops at your monthly quota until the next billing cycle",
    )),
}


def detect(plan, pages):
    provider = plan["provider"]
    if provider not in RULES:
        return {}
    key, metric, basis, selectors = RULES[provider]
    rules = [r for r in plan["rules"] if r["id"] == key and r["metric"] == metric
             and r["window"] == "month" and r.get("aggregation") == "sum"]
    if len(rules) != 1:
        return {}
    evidence = [visible(pages.get(url, "")).lower() for url in TERMS[provider]]
    for text, selector in zip(evidence, selectors, strict=True):
        matches = list(re.finditer(selector, text))
        if not matches:
            return {}
        for match in matches:
            context = text[max(0, match.start()-55):match.end()+65]
            if re.search(r"\b(?:no longer|instead of|previously|formerly|except|rolling|deprecated)\b", context):
                return {}
    result = {"resetBasis": basis, "aggregation": "sum"}
    if provider == "AWS":
        if "a calendar month runs from the first of the month to the first of the next month" not in evidence[1]:
            return {}
        result["resetZone"] = "UTC"
    return {key: result}
