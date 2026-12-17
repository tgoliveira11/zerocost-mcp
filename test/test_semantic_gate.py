import datetime as dt
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from semantic_gate import impact, FIXTURES
from refresh_catalog import refresh

DAY = dt.date(2026, 12, 17)
DATES = dict(checkedAt=str(DAY), reviewDue="2026-12-24")
URL = "https://example.invalid/billing"


def snapshot(**changes):
    rule = dict(id="r", window="instant", scope="account", unit="count", limit="4",
                aggregation="sum", termEvidence=dict(fields=["aggregation"], urls=[URL], **DATES))
    rule.update(changes)
    return dict(version="1.0.0", plans=[dict(id="p", provider="Demo", source=dict(url=URL, **DATES), rules=[rule])])


class Semantic(unittest.TestCase):
    def test_formula_and_replay(self):
        result = impact(snapshot(), snapshot(aggregation="peak"), DAY)
        self.assertFalse(result["eligible"])
        row, = result["changes"]
        self.assertEqual(row["fields"], ["aggregation"])
        self.assertEqual(row["replay"]["sum"], dict(inputs=["2","3"], before="EXCEEDS", after="WITHIN"))
        for name, expected in [("positive", "WITHIN"), ("negative", "EXCEEDS"), ("boundary", "WITHIN")]:
            self.assertEqual(row["replay"][name]["before"], expected)

    def test_promotion_and_oracle(self):
        result = impact(snapshot(aggregation="pending"), snapshot(termEvidence={}), DAY)
        self.assertFalse(result["eligible"])
        result = impact(snapshot(aggregation="pending"), snapshot(termEvidence=dict(**DATES)), DAY)
        self.assertIn("missing-evidence", result["changes"][0]["blockers"])
        with patch.dict(FIXTURES, {"sum": (("1","1"), "3")}):
            self.assertIn("oracle-failed-sum", impact(snapshot(), snapshot(limit="3"), DAY)["changes"][0]["blockers"])
        self.assertIn("missing-fixture-custom", impact(snapshot(), snapshot(aggregation="custom"), DAY)["changes"][0]["blockers"])

    def test_no_decimal_churn(self):
        initial = snapshot(limit="0.1234567890123456789012345678901")
        amount = initial["plans"][0]["rules"][0]["limit"]
        new, counts, _ = refresh(initial, DAY, lambda _: {"r": amount+"0"}, lambda _: [])
        self.assertEqual(new, initial)
        self.assertEqual(counts["semantic_gate"]["affected"], 0)
        self.assertTrue(impact(initial, snapshot(limit=amount+"1"), DAY)["affected"])

    def test_invalid_history(self):
        for change in [dict(unit="GB"), dict(conflict=True), dict(disputes=[{"field":"limit"}]), dict(effectiveTo=str(DAY)),
                       dict(termEvidence=dict(**{**DATES, "reviewDue":str(DAY)}))]:
            report = impact(snapshot(), snapshot(**change), DAY)
            self.assertFalse(report["eligible"])
            self.assertEqual(report["changes"][0]["replay"]["boundary"]["after"], "UNKNOWN")

    def test_removed_formula_support(self):
        result = impact(snapshot(), snapshot(termEvidence=dict(fields=["limit"], urls=[URL], **DATES)), DAY)
        self.assertFalse(result["eligible"])
        self.assertIn("missing-evidence", result["changes"][0]["blockers"])

    def test_policy_metadata(self):
        for field in ("resetAt", "population"):
            report = impact(snapshot(), snapshot(**{field:"changed"}), DAY)
            self.assertFalse(report["eligible"])
            self.assertIn(field, report["changes"][0]["fields"])
