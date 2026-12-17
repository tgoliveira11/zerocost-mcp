from fractions import Fraction
import unittest
from pooling import pool

LINEAR = dict(policy="linear-exact", complete=True)


class Pooling(unittest.TestCase):
    def test_half_and_unknown(self):
        rows = [(0, 12, 0, "1", "GiB")]
        self.assertEqual(pool(24, rows, None, **LINEAR), (536870912, None))
        self.assertEqual(pool(24, rows, ("1", "GB"), **LINEAR), (536870912, -463129088))
        for options in [dict(policy=None, complete=True), dict(policy="linear-exact", complete=False)]:
            self.assertEqual(pool(24, rows, None, **options), (None, None))

    def test_duplicate_and_duration(self):
        for rows in [[(0, 2, 1, "1", "GB")] * 2,
                     [(0, 2, 1, "1", "B"), (1, 3, 1, "1", "B")],
                     [(0, 0, 1, "1", "B")]]:
            with self.assertRaises(ValueError):
                pool(3, rows, None, **LINEAR)
        with self.assertRaises(ValueError):
            pool(0, [], None, **LINEAR)

    def test_round_only_at_pool(self):
        rows = [(0, 2, k, "1", "B") for k in (1, 2)]
        self.assertEqual(pool(3, rows, None, **LINEAR)[0], Fraction(4, 3))
        self.assertEqual(pool(3, rows, ("0", "B"), policy="linear-floor-pool-bytes",
                              complete=True), (1, 1))

    def test_per_second_oracle(self):
        rows = [(0, 17, 0, "7", "B"), (17, 31, 0, "7", "B"), (4, 23, 1, "5", "B")]
        expected = sum(7 + (5 if 4 <= t < 23 else 0) for t in range(31))
        self.assertEqual(pool(31, rows[::-1], None, **LINEAR)[0], Fraction(expected, 31))
