from unittest import TestCase
from unittest.mock import patch
from scripts import reconcile_release as r

OLD, NEW = "a" * 40, "b" * 40
PAIR = dict(previous=OLD, candidate=NEW, primary=OLD, releaseId=9, phase="staged")


class Recovery(TestCase):
    def test_never_invents_or_stages_a_revision(self):
        for action, active, expected in (("confirm", OLD, NEW), ("stage", OLD, NEW),
                                         ("rollback", "d"*40, NEW), ("confirm", NEW, OLD)):
            with patch.object(r, "call", return_value=PAIR) as call, patch.object(
                    r, "production", return_value=active), self.assertRaises(ValueError):
                try:
                    r.recover(action, expected)
                finally:
                    self.assertTrue(all(c.args == ("inspect",) for c in call.call_args_list))

    def test_failed_promotion_requires_retry_before_rollback(self):
        with patch.object(r, "production", return_value=OLD), patch.object(
                r, "reference", return_value=OLD), patch.object(
                r, "call", return_value=PAIR) as call, self.assertRaises(ValueError):
            try:
                r.recover("rollback", NEW)
            finally:
                call.assert_called_once_with("inspect")

    def test_exact_pair_and_verified_readback(self):
        self.enterContext(patch.object(r, "reference", return_value=NEW))
        for action, target in (("confirm", NEW), ("rollback", OLD)):
            final = dict(PAIR, primary=target, expiresAt=1801000,
                         phase="confirmed" if action=="confirm" else "rolled_back")
            self.enterContext(patch.object(r,"time",return_value=1))
            with patch.object(r, "production", return_value=NEW), patch.object(
                    r, "call", side_effect=[PAIR, None, final]) as call:
                self.assertEqual(r.recover(action, NEW), 1801000)
                self.assertEqual(call.call_args_list[1].args, (action, PAIR))
