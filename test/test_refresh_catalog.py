from pathlib import Path
import sys
import datetime as dt
import unittest
import json
from copy import deepcopy
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import refresh_catalog as monitor
from extract_facts import SELECTORS

TODAY = dt.date(2026, 12, 17)

class Refresh(unittest.TestCase):
    def setUp(self):
        self.data = json.loads(monitor.TARGET.read_text())
        self.data["plans"] = [p for p in self.data["plans"] if not p["id"].startswith("index-")]
        for p in self.data["plans"]:
            p["source"].update(checkedAt="2026-12-16", reviewDue="2026-12-23")
        self.scan = lambda p: {r["id"]:r["limit"] for r in p["rules"]}

    def test_all_origins_have_extractors_and_no_churn(self):
        for p in self.data["plans"]:
            for r in p["rules"]:
                self.assertIn(r["id"], SELECTORS)
        new, counts, errors = monitor.refresh(self.data,TODAY,self.scan,lambda _:[])
        self.assertEqual(new,self.data)
        self.assertEqual(errors,[])
        self.assertEqual(counts["checked"],len(self.data["plans"]))

    def test_failure_retains_record_and_retries(self):
        first = self.data["plans"][0]
        def scan(p):
            if p["id"] == first["id"]:
                raise TimeoutError()
            return self.scan(p)
        new, counts, errors = monitor.refresh(self.data, TODAY+dt.timedelta(days=5),scan,lambda _:[])
        self.assertEqual(errors,[first["id"]])
        self.assertEqual(new["plans"][0],first)
        self.assertEqual(counts["renewed"],len(self.data["plans"])-1)
        _,again,errors=monitor.refresh(new,TODAY+dt.timedelta(days=6),self.scan,lambda _:[])
        self.assertEqual(errors,[])
        self.assertEqual(again["renewed"],1)

    def test_index_addition_then_change_without_contacting_candidate(self):
        entry=deepcopy(self.data["plans"][0])
        entry.update(id="index-foo-org",provider="Example")
        entry["rules"][0]["id"]="index-foo-org-quota"
        entry["source"]["url"]="https://foo.org/"
        def scan(p):
            self.assertNotEqual(p["id"],entry["id"])
            return self.scan(p)
        new,counts,errors=monitor.refresh(self.data,TODAY,scan,lambda _:[deepcopy(entry)])
        self.assertEqual(counts["added"],1)
        entry["rules"][0]["limit"]="555"
        updated,counts,errors=monitor.refresh(new,TODAY,scan,lambda _:[entry])
        self.assertFalse(errors)
        self.assertEqual(counts["changed_rules"],1)
        self.assertEqual(updated["plans"][-1]["rules"][0]["limit"],"555")
        self.assertEqual(counts["added"],0)

    def test_partial_rule_does_not_refresh_card(self):
        plan=next(p for p in self.data["plans"] if len(p["rules"])>1)
        new,_,errors=monitor.refresh(self.data,TODAY,lambda p:{p["rules"][0]["id"]:"9"},lambda _:[])
        self.assertIn(plan["id"],errors)
        self.assertIn(plan,new["plans"])
