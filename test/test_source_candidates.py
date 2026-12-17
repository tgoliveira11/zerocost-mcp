import datetime as dt
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import refresh_catalog as monitor
from source_candidates import candidates, ALIASES, REPOSITORIES

DAY = dt.date(2026, 12, 17)
URL = "https://example.invalid/pricing"
PLAN = dict(id="demo", provider="Demo", source=dict(url=URL, reviewDue="2027-01-01"),
            rules=[dict(id="demo-rule", limit="1", window="month")])
BILLING = '<a href="/billing/">a</a><a href="/billing#month">b</a>'


class Discovery(unittest.TestCase):
    def test_proposal_identity_and_no_additional_requests(self):
        catalog = dict(version="1.0.0", plans=[PLAN])
        with patch.object(monitor, "read_page", return_value=BILLING) as fetch:
            output, report, _ = monitor.refresh(catalog, DAY, search=lambda _: [])
            fetch.assert_called_once_with(URL)
        self.assertEqual(output, catalog)
        row, = report["source_candidates"]
        self.assertEqual((row["rule"], row["kind"], row["retrieval"]),
                         ("demo-rule", "billing", "unapproved"))
        self.assertIn("reset", row["relevance"])
        self.assertFalse(candidates(PLAN, {URL: BILLING}, DAY + dt.timedelta(days=1), {row["id"]}))

    def test_untrusted_and_malformed(self):
        html = '<template><a href="/docs"></a></template>'
        for target in ["javascript:billing", "//evil.test/billing", "https://127.0.0.1/docs",
                       "https://[abc", "/docs?token=1", "https://example.invalid.evil.test/api",
                       "https://user@example.invalid/docs", "/docs%20x"]:
            html += f'<a href="{target}">text</a>'
        self.assertEqual(candidates(PLAN, {URL: html}, DAY), [])
        self.assertFalse(candidates(PLAN, {}, DAY))

    def test_strategies_and_budget(self):
        html = BILLING + ''.join(f'<a href="{x}">' for x in [
            "https://alias.invalid/billing", "/sdk", "/openapi.json", "/docs",
            "https://github.com/example/demo"])
        with patch.dict(ALIASES, {"demo": {"alias.invalid": "example.invalid"}}), \
             patch.dict(REPOSITORIES, {"demo": ["https://github.com/example/demo"]}):
            rows = candidates(PLAN, {URL: html}, DAY)
            self.assertCountEqual([r["kind"] for r in rows],
                                  ["billing", "sdk", "api", "documentation", "repository"])
        self.assertEqual(len(candidates(PLAN, {URL: ''.join(
            f'<a href="/docs/{i}">' for i in range(500))}, DAY)), 8)

    def test_prior_term_link(self):
        rule = dict(PLAN["rules"][0], termEvidence={"urls":["https://example.invalid/billing/#monthly"]})
        self.assertEqual(candidates(dict(PLAN, rules=[rule]), {URL: BILLING}, DAY), [])
