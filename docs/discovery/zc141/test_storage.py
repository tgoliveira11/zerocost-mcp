from fractions import Fraction
import unittest
from storage import integrate


class Storage(unittest.TestCase):
    def test_daily(self):
        rows = [(43200, 86400, "20", "GB"), (0, 43200, "10", "GB")]
        self.assertEqual(integrate(86400, rows), 360 * 10**9)

    def test_partial_binary_and_decimal(self):
        self.assertEqual(integrate(3600, [(0, 1800, "1", "GiB"),
                                          (1800, 3600, "0.5", "GB")]), 786870912)
        self.assertIsNone(integrate(10, [(0, 2, "1", "GB"), (3, 10, "1", "GB")]))
        self.assertIsNone(integrate(10, []))

    def test_bounds(self):
        for intervals in [[(0, 0, "1", "B")], [(0, 2, "1", "GB"), (1, 3, "1", "GB")],
                          [(0, 3, "1", "GB-hour")], [(0, 3, "1e4", "B")],
                          [(0, 3, "0", "B")] * 129]:
            with self.assertRaises(ValueError):
                integrate(3, intervals)

    def test_per_second_oracle(self):
        # Independently expand a constant-per-second signal at every split.
        for split in range(1, 128):
            expected = sum(7 if t < split else 13 for t in range(128))
            rows = [(0, split, "7", "B"), (split, 128, "13", "B")]
            self.assertEqual(integrate(128, rows), Fraction(expected, 3600))
