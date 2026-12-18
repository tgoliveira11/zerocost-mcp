import json
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch
from scripts import distribution_registry as r
from scripts.distribution_manifest import verify
from test_distribution_manifest import sample

E = verify(*sample())


def listing(version=E.version, latest=True, status="active"):
    return {"server": {**json.loads(E.data()), "version": version},
            "_meta": {r.OFFICIAL: {"status": status, "isLatest": latest}}}


def tool(record, work):
    return work / "fake", record.write(work)


class Registry(TestCase):
    def setUp(self):
        self.read = self.enterContext(patch.object(r, "read"))
        self.invoke = self.enterContext(patch.object(r, "invoke"))
        self.enterContext(patch.object(r, "event_context", return_value={}))
        self.gate = self.enterContext(patch.object(r, "verify_request", return_value=E))
        self.enterContext(patch.object(r, "verified_tool", side_effect=tool))
        self.enterContext(patch.object(r.time, "sleep"))

    def test_already_active_conflict_and_uncertainty(self):
        bad = listing()
        bad["server"]["description"] = "drift"
        for row, status in [(bad, "CONFLICT"), (listing(status="deleted"), "CONFLICT"),
                            (listing(), "ACTIVE"), (TimeoutError(), "UNKNOWN")]:
            self.read.side_effect = [row] * 4
            self.assertEqual(r.deliver(E).status, status)
        self.invoke.assert_not_called()

    def test_create_once_and_interrupted_readback(self):
        for failure in [None, TimeoutError()]:
            self.invoke.reset_mock()
            self.invoke.side_effect = [None, failure, None]
            self.read.side_effect = [None, listing("1.8.0"), None, listing("1.8.0"), TimeoutError(), None, listing(), listing()]
            self.assertEqual(r.deliver(E), r.Result("ACTIVE", "YES"))
            self.assertEqual([c.args[1][0] for c in self.invoke.call_args_list], ["login","publish","logout"])
            self.assertEqual(self.invoke.call_args_list[1].args[1][1:3], ["--retry-timeout","0"])

    def test_conflict_and_rollback_after_login(self):
        self.read.side_effect = [None, listing("1.8.0"), listing(status="deleted")]
        self.assertEqual(r.deliver(E).status, "CONFLICT")
        self.read.side_effect = [None, listing("1.8.0"), None, listing("1.8.0")]
        self.gate.side_effect = [E, ValueError()]
        self.assertRaises(ValueError, r.deliver, E)
        self.assertNotIn("publish", [c.args[1][0] for c in self.invoke.call_args_list])

    def test_exact_vs_semantic_latest(self):
        self.read.side_effect = [listing(latest=False), listing("1.9.0")]
        self.assertEqual(r.deliver(E), r.Result("ACTIVE","NEWER_VERSION"))
        self.read.side_effect = [None, listing("1.9.0")]
        self.assertRaises(ValueError, r.deliver, E)
        self.assertLess(r.rank("2.0.0-rc.2"), r.rank("2.0.0-rc.10"))
        self.invoke.assert_not_called()

    def test_logout_and_independent_latest(self):
        self.invoke.side_effect = [None, None, TimeoutError()]
        self.read.side_effect = [None, listing("1.8.0"), None, listing("1.8.0"), listing(), listing()]
        self.assertEqual(r.deliver(E), r.Result("CLEANUP_HOLD_ACTIVE", "YES"))
        self.read.side_effect = [listing(), listing("1.9.0")]
        self.assertEqual(r.deliver(E).status, "LATEST_DRIFT")
        self.assertEqual(self.read.call_args.args, ("latest",))

    def test_drift_before_write(self):
        self.read.side_effect = [None, listing("1.8.0"), None, listing("1.9.0")]
        self.assertRaises(ValueError, r.deliver, E)
        self.assertEqual([c.args[1][0] for c in self.invoke.call_args_list], ["login","logout"])


    def test_reconcile_uncertain_commit_does_not_retry_publication(self):
        self.read.side_effect = [None, listing("1.8.0"), None, listing("1.8.0"), TimeoutError(), None, None]
        self.invoke.side_effect = [None, TimeoutError(), None]
        self.assertEqual(r.deliver(E).status, "UNKNOWN")
        self.assertEqual([c.args[1][0] for c in self.invoke.call_args_list], ["login", "publish", "logout"])
        self.assertEqual(self.read.call_count, 7)
        self.invoke.reset_mock()
        self.read.side_effect = [listing(), listing()]
        self.assertEqual(r.deliver(E), r.Result("ACTIVE", "YES"))
        self.invoke.assert_not_called()

    def test_identical_stable_release_needs_no_publish(self):
        stable = verify(*sample("v1.9.0"))
        self.read.side_effect = [listing(stable.version), listing(stable.version)]
        self.assertEqual(r.deliver(stable), r.Result("ACTIVE", "YES"))
        self.invoke.assert_not_called()


class Transport(TestCase):
    @patch.object(r, "HTTPSConnection")
    def test_ambiguous_absence(self, conn):
        response = conn.return_value.getresponse.return_value
        for response.status, response.read.return_value in [
            (200,b"null"), (200,b'{"server":1,"server":2}'), (404,b"<html>"), (404,b"{}"), (500,b"{}")
        ]:
            self.assertRaises(ValueError, r.read, E.version)

    @patch.object(r, "HTTPSConnection")
    def test_missing_requires_registry_detail_including_deleted(self, conn):
        response = conn.return_value.getresponse.return_value
        response.status = 404
        for detail in ("Proxy route not found", "Server not found"):
            response.read.return_value = json.dumps(dict(status=404,title="Not Found",detail=detail)).encode()
            if detail.startswith("Proxy"):
                self.assertRaises(ValueError, r.read, E.version)
            else:
                self.assertIsNone(r.read(E.version))
        self.assertTrue(conn.return_value.request.call_args.args[1].endswith("?include_deleted=true"))
