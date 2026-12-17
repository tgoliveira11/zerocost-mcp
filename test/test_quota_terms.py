"""Exercise the full observation -> proposal path without live network requests."""
import datetime as dt
import json
from pathlib import Path
import sys
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from refresh_catalog import refresh
from propose_catalog import summary

DAY = dt.date(2026, 12, 17)
URL = "https://example.org/docs"

def sample():
    return {"version":"2026.12.17","plans":[dict(provider="Example",id="seed",
        source=dict(url=URL,rights="pending",reviewer=None,checkedAt=str(DAY),
                    reviewDue="2026-12-24",method="automatic"),
        rules=[dict(id="count",limit="100",window="month",aggregation="pending",resetZone="unknown")])]}

def scan(data, facts, day=DAY):
    return refresh(data, day, lambda p: {"count":"100"}, lambda _:[],
                   lambda p: ({"count":facts} if facts else {}, [URL]))

class Terms(unittest.TestCase):
    def test_metadata_only_changes_create_one_proposal(self):
        data = sample()
        facts = dict(resetZone="UTC",resetBasis="calendar-month",aggregation="sum")
        first, counts, errors = scan(data, facts)
        self.assertFalse(errors)
        self.assertEqual(counts["unresolved"], [])
        self.assertEqual(counts["changed_rules"], 0)
        self.assertEqual(counts["term_updates"], 1)
        self.assertIn("1 quota evidence updates",summary(json.dumps(data),json.dumps(first))[1])
        again, _, _ = scan(first,facts,DAY+dt.timedelta(days=2))
        self.assertEqual(first,again)
        renewed,_,_ = scan(first,facts,DAY+dt.timedelta(days=6))
        self.assertIsNotNone(summary(json.dumps(first),json.dumps(renewed)))
        updated,_,_ = scan(first,dict(facts,resetZone="America/Los_Angeles"))
        self.assertNotEqual(first,updated)
        self.assertIsNotNone(summary(json.dumps(first),json.dumps(updated)))

    def test_failure_cannot_renew_terms(self):
        first,_,_ = scan(sample(),dict(resetZone="UTC",aggregation="sum"))
        for partial in [{},dict(resetZone="UTC"),dict(resetZone="Invalid/Zone"),dict(aggregation="bogus")]:
            after,counts,failures = scan(first,partial,DAY+dt.timedelta(days=8))
            self.assertIn("terms-count",failures)
            self.assertIn("count",counts["unresolved"])
            self.assertEqual(first["plans"][0]["rules"],after["plans"][0]["rules"])

    def test_first_party_allowance_never_downgrades_to_the_index(self):
        first,_,_=scan(sample(),dict(limit="123",aggregation="sum"))
        self.assertEqual(first["plans"][0]["rules"][0]["limit"],"123")
        self.assertEqual(scan(first,{},DAY+dt.timedelta(days=8))[0],first)

    def test_explicit_terms_require_same_counter_and_period(self):
        from quota_terms import explicit_reset
        plan = sample()["plans"][0]
        plan["rules"][0]["metric"] = "requests"
        text = ("Free tier requests quota resets on the first day of each month at midnight UTC. "
                "Free requests usage is the sum of all requests in the current month.")
        self.assertEqual(explicit_reset(plan,text)["count"],
            dict(aggregation="sum",resetZone="UTC",resetBasis="calendar-month"))
        self.assertEqual(explicit_reset(plan,text.replace("requests","emails")), {})
        self.assertNotIn("resetZone",explicit_reset(plan,text+" "+text.replace("UTC","Pacific time"))["count"])
        self.assertEqual(explicit_reset(plan,"<script>"+text+"</script>"), {})
