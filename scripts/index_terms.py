"""First-party evidence for selected index discoveries. Never follow an index URL."""
import re
from extract_facts import visible

TERMS = {
    "anon.li": ["https://anon.li/pricing"],
    "Auth0": ["https://auth0.com/pricing"],
    "CloudAMQP": ["https://www.cloudamqp.com/plans.html", "https://www.cloudamqp.com/docs/faq/"],
    "Codemagic": ["https://codemagic.io/pricing/"],
    "Descope": ["https://www.descope.com/pricing"],
    "Emaillabs": ["https://emaillabs.io/en/pricing/"],
    "FairValid": ["https://fairvalid.com/en/pricing"],
    "Google App Engine": ["https://docs.cloud.google.com/appengine/docs/standard/quotas?hl=en"],
    "Mailazy": ["https://mailazy.com/pricing.html"],
    "Mailtrap": ["https://mailtrap.io/pricing/"],
    "Motomarks": ["https://motomarks.io/pricing"],
    "Postmark": ["https://postmarkapp.com/pricing"],
    "Rollbar": ["https://rollbar.com/pricing/", "https://docs.rollbar.com/docs/billing"],
    "Zuplo": ["https://zuplo.com/pricing"],
}

# Match a particular offer, counter, period and amount together. Never derive a
# timezone from a currency, a region, a footer or the word "monthly".
N = r"([1-9]\d{0,2}(?:,\d{3}){1,4}|[1-9]\d{0,11})"
SELECTORS = {
    "anon.li": ("api-requests", r"free alias features .{1,120}?reply to emails " + N + r" api requests/month\b"),
    "Auth0": ("active-users", r"start building for free up to " + N + " monthly active users"),
    "CloudAMQP": ("messages", r"little lemur for development .{1,160}?message quota/month " + N + " m connection limit [0-9]+ free create instance"),
    "Codemagic": ("build-minutes", "individuals get " + N + " free build minutes per month"),
    "Descope": ("active-users", r"free forever \$0 .{1,180}?units included: " + N + " monthly active users"),
    "Emaillabs": ("emails", r"startup up to [0-9 ]{1,12} e-mails per month " + N + " e-mails per day 0 eur"),
    "FairValid": ("credits", "included with every account " + N + " free credits each month"),
    "Google App Engine": ("non-admin-email-recipients", "default daily limit maximum rate recipients emailed " + N + " messages "),
    "Mailazy": ("emails", r"free forever [0-9]+ team members? [0-9,]+ contacts " + N + " emails a month"),
    "Mailtrap": ("emails", r"free to try out mailtrap \$ 0 per month " + N + r" emails up to \1 emails"),
    "Motomarks": ("requests", r"\$ 0 start free: " + N + r" requests a day \1 requests/day"),
    "Postmark": ("emails", r"free \$0\.00 /mo test your integration with " + N + r" emails/month \1 emails/month\. no overages"),
    "Rollbar": ("events", r"free all the basic features [^$]{1,90}\$0 monthly " + N + "k occurrences "),
    "Zuplo": ("requests", r"free tier includes " + N + r"k requests/month\b"),
}
SCALE = {"CloudAMQP": 1000000, "Rollbar": 1000, "Zuplo": 1000}


def detect(plan, pages):
    provider = plan["provider"]
    if provider not in TERMS or len(plan["rules"]) != 1:
        return {}
    rule = plan["rules"][0]
    metric, pattern = SELECTORS[provider]
    unit = {"credits": "credits", "build-minutes": "minutes"}.get(metric, "count")
    window = "day" if provider in ("Motomarks", "Emaillabs", "Google App Engine") else "month"
    if (rule["metric"], rule["window"], rule["unit"]) != (metric, window, unit):
        return {}
    scope = {"Google App Engine": "application", "CloudAMQP": "resource"}.get(provider, "account")
    if rule["scope"] != scope:
        return {}
    urls = TERMS[provider]
    price = visible(pages.get(urls[0], "")).lower()
    terms = visible(pages.get(urls[-1], "")).lower() if len(urls) > 1 else price
    matches = set(re.findall(pattern, price))
    if len(matches) != 1:
        return {}
    limit = int(matches.pop().replace(",", "")) * SCALE.get(provider, 1)
    facts = {"limit": str(limit)}
    # Distinct users are not additive. The usage must already be deduplicated.
    if metric != "active-users":
        facts["aggregation"] = "sum"
    if provider == "Google App Engine":
        if "counting each email to each recipient" not in price:
            return {}
        if "daily quotas are refreshed daily at midnight pacific time" in price:
            facts.update(resetZone="America/Los_Angeles", resetBasis="calendar-day")
    if provider == "Rollbar" and "monthly occurrence limit will reset on this date at midnight pacific time" in terms and "originally signed up for the plan" in terms:
        facts.update(resetZone="America/Los_Angeles", resetBasis="billing-cycle")
    if provider == "CloudAMQP" and "message limits reset for shared instances? the reset is performed the first day every month" in terms:
        facts["resetBasis"] = "calendar-month"
    if provider == "FairValid" and "free credits reset each month on your signup date" in price:
        facts["resetBasis"] = "billing-cycle"
    return {rule["id"]: facts}
