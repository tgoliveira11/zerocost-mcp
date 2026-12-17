"""Exercise ZC-135 using only in-memory provider pages and proposals."""
from datetime import date
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import refresh_catalog as monitor
import quota_terms
from evidence_conflicts import bound, classify
from propose_catalog import summary

TODAY = date(2026, 12, 17)
A = 'https://example.org/price'
B = 'https://example.org/billing'


class Conflict(unittest.TestCase):
    def setUp(self):
        self.rule = dict(id="quota", limit="100", metric="requests", window="month",
                         resetZone="UTC", resetBasis="calendar-month", aggregation="sum")
        self.plan = dict(provider="Fixture", id="free", rules=[self.rule],
                         source=dict(rights="pending", reviewer=None, url=A, method="manual",
                                     checkedAt=str(TODAY), reviewDue="2026-12-24"))
        self.catalog = dict(version="1.0.0", plans=[self.plan])

    def test_reviewed_pages_and_single_proposal(self):
        pages = {url: "Free tier requests quota resets on the first day of each month at midnight "
                 + zone + "." for url, zone in [(A, "UTC"), (B, "Pacific time")]}
        def scan(snapshot, urls):
            with patch.dict(quota_terms.primary_terms.TERMS, Fixture=urls), \
                    patch.object(monitor, "read_page", side_effect=pages.__getitem__):
                return monitor.refresh(snapshot, TODAY, lambda _: None, lambda _: [],
                                       quota_terms.observe_terms)[:2]
        proposal, counts = scan(self.catalog, [A, B])
        self.assertEqual(counts["disputed"], ["quota"])
        self.assertEqual(counts["dispute_updates"], 1)
        self.assertEqual(counts["renewed"], 0)
        self.assertIn("quota", counts["unresolved"])
        self.assertNotIn("disputes", self.rule)
        conflict = proposal["plans"][0]["rules"][0]["disputes"][0]
        self.assertEqual({c["url"] for c in conflict["claims"]}, {A, B})
        self.assertEqual(proposal, scan(self.catalog, [B, A])[0])
        retry, counts = scan(proposal, [B, A])
        self.assertEqual(counts["dispute_updates"], 0)
        self.assertEqual(proposal, retry)
        self.assertIn("1 disputed rules", summary(json.dumps(self.catalog), json.dumps(proposal))[1])
        self.assertIsNone(summary(json.dumps(proposal), json.dumps(retry)))

    def test_fields_interval_and_identity(self):
        left = bound(self.plan, self.rule, dict(limit="100", scope="user", eligibility="free"), A)
        right = bound(self.plan, self.rule, dict(limit="100.00", scope="team", eligibility="paid"), B)
        def run():
            return classify(self.plan, self.rule, left + right, str(TODAY))
        self.assertEqual({d["field"] for d in run()}, {"eligibility", "scope"})
        right[0]["value"] = "200"
        for r in right:
            r["from"] = "2027-01-01"
        self.assertEqual(len(run()), 3)
        self.assertTrue(all(d["from"] == "2027-01-01" for d in run()))
        for r in left:
            r["until"] = "2027-01-01"
        self.assertEqual(run(), [])
        for r in right:
            r.update(edition="plus", **{"from": None})
        self.assertEqual(run(), [])
        left[0]["url"] = "https://user@example.org/"
        with self.assertRaises(ValueError):
            run()
