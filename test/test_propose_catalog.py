"""In-memory GitHub fixtures. No subprocess, network or repository mutations."""
import importlib.util
import json
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    "proposal", Path(__file__).resolve().parents[1] / "scripts/propose_catalog.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
BASE, TREE, COMMIT, PRIOR = [char * 40 for char in "abcd"]
ENV = dict(GITHUB_ACTIONS="true", GITHUB_REPOSITORY=m.REPO, GITHUB_REF="refs/heads/main",
           GITHUB_EVENT_NAME="schedule", GITHUB_SHA=BASE, GH_TOKEN="fake")


def data(amount="1", date="2026-12-17", extra=False):
    plan = dict(id="item", provider="Example", source=dict(
        checkedAt=date, reviewDue="2026-12-24", method="automatic", rights="pending", reviewer=None),
        rules=[dict(id="units", limit=amount, unit="count")])
    plans = [plan]
    if extra:
        plans.append(plan | dict(id="another", provider="Another", rules=[dict(id="other", limit="1")]))
    return json.dumps(dict(version="2026.1.1", plans=plans)).encode()


OLD, NEW = data(), data("2")
CHANGE = m.summary(OLD, NEW)


def draft():
    return dict(number=3, state="open", title=m.TITLE, draft=True, user=dict(login=m.BOT, type="Bot"),
                head=dict(ref=m.PREFIX + CHANGE[0], sha=PRIOR, repo=dict(full_name=m.REPO)),
                base=dict(ref="main", sha=BASE), body=CHANGE[1])


class MockAPI:
    def __init__(self, *prs):
        self.open = list(prs)
        self.writes = []
        self.main = BASE
        self.closed = False
        self.author = m.BOT

    def __call__(self, path, body=None, method="POST"):
        if body is not None:
            self.writes.append((method, path, body))
            return {"sha": COMMIT}
        if path == f"contents/{m.FILE}?ref={BASE}":
            return {"sha": PRIOR}
        if path == "git/ref/heads/main":
            return {"object": {"sha": self.main}}
        if path.startswith("pulls?state=all&base="):
            return self.open
        if path.startswith("pulls?state=all"):
            return [draft()] if self.closed else []
        if path == "git/commits/" + BASE:
            return {"tree": {"sha": TREE}}
        if path == "commits/" + PRIOR:
            return {"author": {"login": self.author}, "commit": {"message": CHANGE[1].splitlines()[0]}}
        if path == f"compare/{BASE}...{PRIOR}":
            return {"status": "ahead", "files": [{"filename": m.FILE}, {"filename": m.PREVIOUS}]}
        if path == "pulls/3":
            return self.open[0]
        raise AssertionError(path)


class Proposal(unittest.TestCase):
    def test_notify_owner(self):
        self.assertEqual(CHANGE[1].count("@tgoliveira11 "), 1)
        self.assertTrue(CHANGE[1].startswith(m.MARK))

    def test_guard(self):
        self.assertEqual(m.authorize(ENV), BASE)
        self.assertEqual(m.authorize(ENV | {"GITHUB_EVENT_NAME": "workflow_dispatch"}), BASE)
        for k in ENV:
            with self.assertRaises(ValueError):
                m.authorize(ENV | {k: ""})
        with self.assertRaises(ValueError):
            m.authorize(ENV | {"GITHUB_EVENT_NAME": "pull_request"})
        api = MockAPI()
        api.main = PRIOR
        with self.assertRaises(ValueError):
            m.publish(api, BASE, NEW, CHANGE)
        self.assertFalse(api.writes)

    def test_only_material_changes(self):
        self.assertIsNone(m.summary(OLD, data("1.00", "2026-12-18")))
        self.assertEqual(CHANGE, m.summary(OLD, data("2.00", "2026-12-18")))
        self.assertEqual(m.summary(OLD, data(extra=True)), m.summary(OLD, data(date="2026-12-19", extra=True)))
        self.assertIn("Another", m.summary(OLD, data(extra=True))[1])
        for invalid in (data().replace(b"count", b"hours"), data().replace(b"pending", b"approved"),
                        data().replace(b"Example", b"@mention")):
            with self.assertRaises(ValueError):
                m.summary(OLD, invalid)
        with self.assertRaises(ValueError):
            m.summary(data(extra=True), OLD)

    def test_only_automatic_due_refresh_uses_old_deadline(self):
        self.assertIsNone(m.summary(OLD, data(date="2026-12-22")))
        def observed(day):
            return data(date=day).replace(b"2026-12-24", b"2027-01-01")
        first = m.summary(OLD, observed("2026-12-23"))
        self.assertIn("1 due refreshes", first[1])
        self.assertEqual(first, m.summary(OLD, observed("2026-12-25")))
        self.assertIsNone(m.summary(OLD, observed("2026-12-25").replace(b"automatic", b"manual")))

    def test_larger_catalog_and_byte_ceiling(self):
        plan = json.loads(OLD)["plans"][0]
        catalog = {"version": "1.2.3", "plans": [
            plan | {"id": str(i)} for i in range(1001)]}
        self.assertEqual(len(m.parse(json.dumps(catalog).encode())), 1001)
        with self.assertRaises(ValueError):
            m.parse(OLD + b" " * (16 * 1024 * 1024))

    def test_only_catalog_and_draft(self):
        api = MockAPI()
        self.assertEqual(m.publish(api, BASE, NEW, CHANGE), "created-draft")
        self.assertEqual([w[1] for w in api.writes], ["git/trees", "git/commits", "git/refs", "pulls"])
        tree, commit, ref, pr = [w[2] for w in api.writes]
        self.assertEqual(tree, {"base_tree": TREE, "tree": [
            {"path": m.PREVIOUS, "mode": "100644", "type": "blob", "sha": PRIOR},
            {"path": "data/references.json", "mode": "100644", "type": "blob", "content": NEW.decode()}]})
        self.assertEqual(commit["parents"], [BASE])
        self.assertEqual(ref["ref"], "refs/heads/" + m.PREFIX + CHANGE[0])
        self.assertTrue(pr["draft"])
        self.assertEqual(pr["base"], "main")
        self.assertEqual(pr["head"], m.PREFIX + CHANGE[0])

    def test_duplicate_or_closed(self):
        api = MockAPI(draft())
        self.assertEqual(m.publish(api, BASE, NEW, CHANGE), "already-proposed")
        api.open.clear()
        api.closed = True
        self.assertEqual(m.publish(api, BASE, NEW, CHANGE), "previously-reviewed")
        self.assertFalse(api.writes)

    def test_rejected_updated_proposal(self):
        closed=draft()
        closed["state"]="closed"
        closed["head"]["ref"]=m.PREFIX+"a"*64
        api=MockAPI(closed)
        self.assertEqual(m.publish(api,BASE,NEW,CHANGE),"previously-reviewed")
        self.assertFalse(api.writes)

    def test_one_draft_fast_forward_only(self):
        api = MockAPI(draft())
        changed = data("3")
        self.assertEqual(m.publish(api, BASE, changed, m.summary(OLD, changed)), "updated-draft")
        self.assertEqual(api.writes[1][2]["parents"], [PRIOR])
        self.assertEqual(api.writes[-2], ("PATCH", "git/refs/heads/" + draft()["head"]["ref"],
                                          {"sha": COMMIT, "force": False}))
        self.assertEqual(api.writes[-1][:2], ("PATCH", "pulls/3"))

    def test_refuse_human_changes_and_ambiguous_drafts(self):
        api = MockAPI(draft())
        changed = data("3")
        api.author = "human"
        self.assertEqual(m.publish(api, BASE, changed, m.summary(OLD, changed)), "pending-owner-review")
        self.assertFalse(api.writes)
        for prs in ([draft(), draft()], [draft() | {"user": {"login": "human", "type": "User"}}]):
            api = MockAPI(*prs)
            with self.assertRaises(ValueError):
                m.publish(api, BASE, NEW, CHANGE)
            self.assertFalse(api.writes)
