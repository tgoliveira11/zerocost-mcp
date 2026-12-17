"""Offline reset evidence, scope and safety tests."""
import unittest

from scripts.primary_terms import TERMS, detect


class OriginalTerms(unittest.TestCase):
    def test_distinguish_daily_from_monthly(self):
        p = {"provider": "Resend", "rules": [
            {"id": "resend-quota", "window": "day", "metric": "emails", "aggregation": "sum"},
            {"id": "resend-monthly-emails", "window": "month", "metric": "emails", "aggregation": "sum"},
        ]}
        url = TERMS["Resend"][0]
        daily = "The daily cap resets at midnight UTC. "
        self.assertEqual(detect(p, {url: daily}), {})
        result = detect(p, {url: daily + "Sending stops at your monthly quota until the next billing cycle."})
        self.assertEqual(result, {"resend-monthly-emails": {"resetBasis": "billing-cycle", "aggregation": "sum"}})

    def test_render_visible_and_current(self):
        p = {"provider": "Render", "rules": [
            {"id": "render-free-web-running-instance-hours", "window": "month",
             "metric": "running-instance-hours", "aggregation": "sum"}]}
        url = TERMS["Render"][0]
        example = "990 Free instance hours to each workspace per calendar month"
        self.assertEqual(detect(p, {url: example}), {p["rules"][0]["id"]: {
            "resetBasis": "calendar-month", "aggregation": "sum"}})
        for fake in ["formerly " + example, "<script>" + example + "</script>", "990 hours monthly"]:
            self.assertEqual(detect(p, {url: fake}), {})
        p["rules"][0]["metric"] = "requests"
        self.assertEqual(detect(p, {url: example}), {})

    def test_aws_two_documents(self):
        a, b = TERMS["AWS"]
        p = {"provider": "AWS", "rules": [
            {"id": "aws-quota", "window": "month", "metric": "requests", "aggregation": "sum"}]}
        first = "Total requests - free tier requests = monthly billable requests"
        second = ("A calendar month runs from the first of the month to the first of the next month. "
                  "First day of the billing period, inclusive, as the timestamp of 00:00:00 UTC on that day")
        for pages in [{a: first}, {b: second}, {a: first, b: second.replace("UTC", "PDT")}]:
            self.assertEqual(detect(p, pages), {})
        self.assertEqual(detect(p, {a: first, b: second})["aws-quota"]["resetZone"], "UTC")
