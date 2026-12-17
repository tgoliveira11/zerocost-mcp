"""Synthetic reset declarations. No raw provider responses or live requests."""
from datetime import date
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import refresh_catalog as monitor
from quota_terms import MONTHLY, observe_terms
from propose_catalog import summary

BASE = {
    "CloudAMQP": ["Little lemur for development sample message quota/month 1 M connection limit 20 Free Create instance.",
                  "Message limits reset for shared instances? The reset is performed the first day every month."],
    "Fly.io": ["With a card, you get the full $4 in your first month, and a new $4 on the 1st of every month."],
    "GitLab": ["Usage resets to 0 for all namespaces on the first day of each month. If a compute quota is enabled, the quota also resets."],
    "Render": ["900 free instance hours to each workspace per calendar month."],
}


class Months(unittest.TestCase):
    def test_scoped_boundary_and_proposal(self):
        for name, (pid, rid, metric, scope, unit) in MONTHLY.items():
            with self.subTest(provider=name):
                rule = dict(id=rid, metric=metric, scope=scope, unit=unit, window="month",
                            resetBasis="calendar-month", aggregation="sum", resetZone="unknown", limit="100")
                plan = dict(id=pid, provider=name, rules=[rule], source=dict(url="https://example.org/",
                    rights="pending", reviewer=None, method="manual", checkedAt="2026-12-17",reviewDue="2026-12-24"))
                text = f"Free {metric.replace('-', ' ')} quota per {scope} resets on the first day of each month at 00:00 UTC."
                def page(url, extra):
                    return BASE[name][-1 if "faq/" in url else 0] + " " + extra
                for invalid in ["Monthly.", text.replace(scope,"invalid"), "<script>"+text+"</script>", text.replace("UTC","PST")]:
                    rows, _ = observe_terms(plan, lambda url: page(url, invalid))
                    self.assertNotIn("resetZone", rows.get(rid, {}))
                before = dict(version="1.0.0", plans=[plan])
                for zone, expected in [("UTC", "UTC"), ("Pacific time", "America/Los_Angeles")]:
                    with patch.object(monitor,"read_page",side_effect=lambda url: page(url,text.replace("UTC",zone))):
                        after, counts, _ = monitor.refresh(before,date(2026,12,17),lambda _: {rid:"100"},lambda _:[],observe_terms)
                    changed = after["plans"][0]["rules"][0]
                    self.assertEqual(changed["resetZone"],expected)
                    self.assertEqual(changed["resetAt"],"first-day-midnight")
                    self.assertIn("resetAt",changed["termEvidence"]["fields"])
                    self.assertEqual(counts["term_updates"],1)
                    self.assertIn("1 quota evidence updates", summary(json.dumps(before),json.dumps(after))[1])
                    before = after
