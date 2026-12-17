"""Offline tests. All requests, including writes, use in-memory fixtures."""

import importlib.util
import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

spec = importlib.util.spec_from_file_location(
    "monitor", Path(__file__).resolve().parents[1] / "scripts/card-monitor.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

ENV = dict(GITHUB_ACTIONS="true", GITHUB_TOKEN="test-only", GITHUB_REPOSITORY=m.REPO,
           GITHUB_REF="refs/heads/main", GITHUB_EVENT_NAME="schedule")


class Fake:
    def __init__(self):
        self.calls = []
        self.issues = []
        self.down = False
        self.leads = ["Example/app", "example/App", "bad](javascript:run)", "cloudflare/docs", m.REPO]

    def __call__(self, path, method="GET", body=None):
        self.calls.append((path, method, body))
        if method != "GET":
            return {}
        if path.startswith(m.ISSUES + "?"):
            return self.issues
        if self.down:
            raise OSError("sensitive diagnostic")
        if path == m.SEARCH:
            return {"incomplete_results": False, "items": [
                {"full_name": slug, "private": False, "fork": False, "archived": False,
                 "description": "DO NOT DISPLAY"} for slug in self.leads]}
        url = urlsplit(path)
        query = parse_qs(url.query)
        for repo, pin, file in m.PINS.values():
            if url.path == f"/repos/{repo}/commits" and query["path"] == [file]:
                if query.get("sha") == [pin] or repo == "github/docs":
                    return [{"sha": "a" * 40}]
                return [{"sha": "b" * 40}]
        raise AssertionError(path)


def issue(body, login=m.BOT):
    return {"user": {"login": login, "type": "Bot"}, "number": 7,
            "body": body, "title": m.TITLE, "state": "open"}


class MonitorTests(unittest.TestCase):
    def test_dry_run_metadata_only(self):
        api = Fake()
        report = m.run(api)
        self.assertEqual(report.splitlines()[0], m.MARKER)
        self.assertEqual(report.count("| ["), 31)
        self.assertEqual(report.count("**Revision differs**"), 2)
        self.assertEqual(report.count("Same file revision"), 1)
        self.assertEqual(report.count("https://github.com/Example/app"), 1)
        for unsafe in ("javascript:", "DO NOT DISPLAY", "example/App", "cloudflare/docs"):
            self.assertNotIn(unsafe, report)
        self.assertEqual(len(api.calls), 8)
        self.assertTrue(all(method == "GET" for _, method, _ in api.calls))

    @patch.dict(os.environ, ENV, clear=True)
    def test_one_bot_issue_and_held_observations(self):
        api = Fake()
        api.issues = [issue(m.MARKER, "untrusted")]
        first = m.run(api, True)
        self.assertEqual(api.calls[-1][:2], (m.ISSUES, "POST"))
        api.issues.append(issue(first))
        api.down = True
        second = m.run(api, True)
        self.assertEqual(api.calls[-1][:2], (m.ISSUES + "/7", "PATCH"))
        self.assertEqual(first.splitlines()[1], second.splitlines()[1])
        self.assertIn("Incomplete checks", second)
        self.assertNotIn("sensitive diagnostic", second)
        self.assertEqual(second.count("**Check failed**"), 3)

    @patch.dict(os.environ, ENV, clear=True)
    def test_block_ambiguous_or_tampered_identity(self):
        api = Fake()
        first = m.run(api)
        for issues in ([issue(first), issue(first)], [issue("marker lost")],
                       [issue(first) | {"state": "closed"}],
                       [issue(first.replace("Example/app", "bad](evil)"))]):
            api.issues = issues
            with self.assertRaises(ValueError):
                m.run(api, True)
        self.assertTrue(all(method == "GET" for _, method, _ in api.calls))

    def test_context_guards(self):
        for key in ENV:
            with patch.dict(os.environ, ENV | {key: ""}, clear=True):
                with self.assertRaises(ValueError):
                    m.run(Fake(), True)
        with patch.dict(os.environ, ENV | {"GITHUB_EVENT_NAME": "pull_request"}, clear=True):
            with self.assertRaises(ValueError):
                m.run(Fake(), True)

    def test_discovery_retention_bound(self):
        api = Fake()
        for offset in (0, 20, 40):
            api.leads = [f"example/project-{i}" for i in range(offset, offset + 20)]
            body = m.run(api)
            api.issues = [issue(body)]
        self.assertEqual(len(json.loads(body.splitlines()[1][5:-4])["leads"]), m.MAX_LEADS)

    def test_github_redirect_is_never_followed(self):
        with patch.object(m.http.client, "HTTPSConnection") as connection:
            response = connection.return_value.getresponse.return_value
            response.status = 302
            with self.assertRaises(ValueError):
                m.GitHub(None, False)(m.SEARCH)
            connection.assert_called_once_with("api.github.com", timeout=8)
            connection.return_value.request.assert_called_once()
            response.read.assert_not_called()


if __name__ == "__main__":
    unittest.main()
