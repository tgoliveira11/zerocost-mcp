import datetime as dt
import json
import sys
import unittest
from copy import deepcopy
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from refresh_catalog import refresh, TARGET


class Population(unittest.TestCase):
    def test_provider_partition_and_proposal_isolation(self):
        original = json.loads(TARGET.read_text())
        original["plans"] = [p for p in original["plans"] if not p["id"].startswith("index-")
                             and all(not r.get("termEvidence") for r in p["rules"])][:4]
        for p in original["plans"]:
            p["source"]["reviewDue"] = "2026-12-23"
        before = deepcopy(original)
        ids = [p["id"] for p in original["plans"]]
        attempts = []

        def scan(plan):
            attempts.append(plan["id"])
            i = ids.index(plan["id"])
            if i == 0:
                raise TimeoutError("private canary")
            if i == 1:
                return {}
            return {r["id"]: ("999999999" if i == 2 else r["limit"]) for r in plan["rules"]}

        _, counts, _ = refresh(original, dt.date(2026, 12, 17), scan, lambda _: [])
        self.assertCountEqual(attempts, ids)
        self.assertEqual(counts["operations"], dict(inspected=4, failed=1, unsupported=1,
                         quarantined=0, updated=1, unchanged=1, proposal="blocked"))
        self.assertEqual(before, original)
