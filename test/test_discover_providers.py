"""Offline fixtures. No calls to the public index or provider websites."""
import hashlib
import io
import tarfile
import unittest
from unittest.mock import patch

from scripts import discover_providers as d

SHA = "a" * 40
LICENSE = b"Test-only license"


def section(name="Alpha", host="alpha.org", limit="2.5M requests/month"):
    return f"## {name}\n\n[Pricing page](https://{host}/plans)\n\n* *Free tier*: {limit}\n"


def archive(page, license_body=LICENSE, link=False):
    stream = io.BytesIO()
    with tarfile.open(fileobj=stream, mode="w:gz") as tar:
        for path, content in [("LICENSE.md", license_body), ("pages/api-management.md", page.encode())]:
            info = tarfile.TarInfo(f"stack-on-a-budget-{SHA}/{path}")
            info.size = len(content)
            if link:
                info.type = tarfile.SYMTYPE
                info.linkname = "../untrusted"
            tar.addfile(info, io.BytesIO(content))
    return stream.getvalue()


class DiscoveryTest(unittest.TestCase):
    def setUp(self):
        pin = patch.object(d, "LICENSE_SHA256", hashlib.sha256(LICENSE).hexdigest())
        pin.start()
        self.addCleanup(pin.stop)

    def discover(self, page, known=None):
        with patch.object(d, "_get", side_effect=[SHA.encode(), archive(page)]) as get:
            result = d.discover(known or [])
        self.assertEqual([call.args[0] for call in get.call_args_list],
                         ["api.github.com", "codeload.github.com"])
        self.assertTrue(get.call_args_list[1].args[1].endswith(SHA))
        return result

    def test_provenance_and_limits(self):
        one, two = self.discover(section() + section("Beta", "beta.org", "5,000 credits per day"))
        self.assertEqual(one["rules"][0]["limit"], "2500000")
        self.assertEqual(two["rules"][0]["window"], "day")
        self.assertEqual(two["rules"][0]["limit"], "5000")
        self.assertEqual(two["rules"][0]["unit"], "credits")
        self.assertEqual(one["source"]["method"], "automatic")
        self.assertEqual(one["source"]["rights"], "pending")
        self.assertIsNone(one["source"]["reviewer"])
        self.assertIn(SHA, one["source"]["locator"])
        self.assertEqual(one["trial"], "unknown")
        self.assertEqual(self.discover(section(), [one]), [])

    def test_aliases_and_growth(self):
        items = (section() + section("A-LPHA", "other.org") + section("Other", "www.alpha.org")
                 + section("Alias", "api.alpha.org") + section("Beta", "beta.org"))
        first = self.discover(items)
        second = self.discover(items, first)
        self.assertEqual([p["provider"] for p in first + second], ["Alpha", "Beta"])

    def test_discard_unclear_or_unsafe_rows(self):
        for value in ["trial 100 credits/month", "100 credits", "0.5 requests/day",
                      "$10 credits/month", "1,00 requests/month", "unlimited"]:
            self.assertEqual(self.discover(section(limit=value)), [])
        for host in ["localhost", "127.0.0.1", "user@alpha.org", "alpha.org?x=y", "host.internal"]:
            self.assertEqual(self.discover(section(host=host)), [])

    def test_fail_closed(self):
        self.assertTrue(d._pages(archive(section(), b"changed"), SHA))
        for data in [archive(section(), link=True),
                     archive("x" * (d.MAX_BYTES + 1))]:
            with self.assertRaises(ValueError):
                d._pages(data, SHA)
        with patch.object(d, "_get", return_value=b"moving") as get:
            with self.assertRaises(ValueError):
                d.discover([])
            self.assertEqual(get.call_count, 1)


if __name__ == "__main__":
    unittest.main()
