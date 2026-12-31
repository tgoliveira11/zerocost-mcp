import base64
import hashlib
import json
from pathlib import Path
import re
import unittest


class PublicOverview(unittest.TestCase):
    def test_only_canonical_host_exempts_overview(self):
        config = json.loads(Path("vercel.json").read_text())
        rules = config["headers"]
        common, app, direct, alias, overview = rules
        def fields(rule):
            return {item["key"]:item["value"] for item in rule["headers"]}
        self.assertEqual(fields(common)["Referrer-Policy"], "no-referrer")
        self.assertEqual(alias["missing"], overview["has"])
        self.assertEqual(overview["has"], [{"type":"host", "value":"zerocost.tgoliveira11.tech"}])
        self.assertEqual(alias["source"], "/about")
        self.assertEqual(overview["source"], "/about")
        self.assertEqual(direct["source"], "/about.html")
        for url in ("/", "/mcp", "/about/", "/api/index", "/providers", "/status", "/v1/catalog/status", "/openapi.json"):
            self.assertRegex(url, app["source"])
        for url in ("/about", "/about.html"):
            self.assertNotRegex(url, app["source"])
        for private in (app, direct, alias):
            self.assertEqual(fields(private)["X-Robots-Tag"], "noindex, nofollow")
            self.assertNotIn("google", fields(private)["Content-Security-Policy"])
        self.assertNotIn("X-Robots-Tag", fields(overview))
        html = Path("demo/public/about.html").read_text()
        self.assertEqual(html.count('<link rel="canonical" href="https://zerocost.tgoliveira11.tech/about">'), 1)
        self.assertNotRegex(html, r"<(?:form|input|iframe|textarea|embed)\b")
        for kind in ("style", "script"):
            content, = re.findall(f"<{kind}>(.*?)</{kind}>", html, re.S)
            digest = base64.b64encode(hashlib.sha256(content.encode()).digest()).decode()
            self.assertIn(digest, fields(overview)["Content-Security-Policy"])
            for rule in (alias,direct):
                self.assertEqual(digest in fields(rule)["Content-Security-Policy"], kind=="style")
        for page in ("index", "providers", "status"):
            self.assertNotRegex(Path(f"demo/public/{page}.html").read_text(), "googletagmanager|google-analytics|dataLayer")
