"""Synthetic fixtures for first-party metadata. No network or private data."""
import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from index_terms import detect, TERMS, SELECTORS


def probe(name, text, terms="", **extra):
    rule = dict(id="counter", unit="count", scope="account", window="month", metric=SELECTORS[name][0])
    rule.update(extra)
    return detect(dict(provider=name, rules=[rule]), dict(zip(TERMS[name], [text, terms]))).get("counter", {})


class IndexTermsTest(unittest.TestCase):
    def test_rollbar(self):
        price = "Free all the basic features Example $0 monthly 7k occurrences + 1k sessions"
        billing = ("Originally signed up for the plan. Your monthly occurrence limit will reset "
                   "on this date at midnight Pacific time")
        result = probe("Rollbar", price, billing)
        self.assertEqual(result, dict(limit="7000", aggregation="sum",
                                      resetBasis="billing-cycle", resetZone="America/Los_Angeles"))
        self.assertNotIn("resetZone", probe("Rollbar", price, "midnight Pacific time"))
        self.assertFalse(probe("Rollbar", price + " " + price.replace("7k", "8k"), billing))

    def test_mail(self):
        page = ("Daily quotas are refreshed daily at midnight Pacific time. Counting each email to each recipient. "
                "Default daily limit Maximum rate Recipients emailed 123 messages 8 messages/minute")
        data = probe("Google App Engine", page, scope="application", window="day")
        self.assertEqual(data, dict(limit="123", aggregation="sum",
                                    resetBasis="calendar-day", resetZone="America/Los_Angeles"))
        self.assertFalse(probe("Google App Engine", page, window="day"))
        self.assertFalse(probe("Google App Engine", page, scope="application", window="day", metric="emails"))

    def test_partial_and_hidden(self):
        page = "Included with every account 400 free credits each month on offer. Free credits reset each month on your signup date. Times shown in UTC."
        self.assertEqual(probe("FairValid", page, unit="credits"),
                         dict(limit="400", aggregation="sum", resetBasis="billing-cycle"))
        self.assertFalse(probe("FairValid", "<script>" + page + "</script>", unit="credits"))
        self.assertEqual(probe("Auth0", "Start building for free up to 24,000 monthly active users"),
                         dict(limit="24000"))
        self.assertFalse(probe("Auth0", "24,000 monthly active users"))

    def test_amounts(self):
        cases = [
            ("anon.li", "Free alias features example reply to emails 400 API requests/month", "400", {}),
            ("CloudAMQP", "Little lemur for development sample message quota/month 3 M connection limit 20 Free Create instance", "3000000", {"scope": "resource"}),
            ("Codemagic", "Individuals get 210 free build minutes per month", "210", {"unit": "minutes"}),
            ("Descope", "Free forever $0 example units included: 8,500 monthly active users", "8500", {}),
            ("Emaillabs", "Startup up to 8 000 e-mails per month 250 e-mails per day 0 EUR", "250", {"window": "day"}),
            ("Mailazy", "Free forever 2 team members 1,000 contacts 6,000 emails a month", "6000", {}),
            ("Mailtrap", "Free to try out Mailtrap $ 0 per month 3,200 emails up to 3,200 emails", "3200", {}),
            ("Motomarks", "$ 0 Start free: 2,000 requests a day 2,000 requests/day", "2000", {"window": "day"}),
            ("Postmark", "Free $0.00 /mo Test your integration with 50 emails/month 50 emails/month. No overages", "50", {}),
            ("Zuplo", "Free tier includes 125K requests/month", "125000", {}),
        ]
        for provider, page, amount, extra in cases:
            with self.subTest(provider=provider):
                self.assertEqual(probe(provider, page, **extra)["limit"], amount)
                self.assertFalse(probe(provider, page, **(extra | {"unit": "GB"})))
