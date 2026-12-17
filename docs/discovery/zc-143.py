"""ZC-143 research only. Synthetic distributions, no external inputs or telemetry."""
from collections import Counter
from fractions import Fraction
from statistics import quantiles

MAX = 4096  # Experimental bound only


def probe(values, interval, duration):
    # One exact count per aligned equal-duration slot. Missing values are unknown.
    if len(values) > MAX:
        return "REJECT"
    if type(interval) is not int or interval <= 0 or duration != len(values) * interval:
        return "UNKNOWN"
    if len(values) < 2 or any(type(v) is not int or not 0 <= v <= 10**12 for v in values):
        return "UNKNOWN"
    hist = sorted(Counter(values).items())

    def order(i):
        for count, frequency in hist:
            if i < frequency:
                return count
            i -= frequency
        raise AssertionError("invalid order statistic")

    # Two competing conventions for an illustrative percentile only.
    j, remainder = divmod(95 * (len(values) - 1), 100)
    linear = Fraction((100 - remainder) * order(j) + remainder * order(j + 1), 100)
    nearest = order((95 * len(values) - 1) // 100)
    # Cross-check against expanded data and the standard library's inclusive rule.
    assert linear == quantiles(list(map(Fraction, values)), n=100, method="inclusive")[94]
    assert 100 * sum(x < nearest for x in values) < 95 * len(values)
    assert 100 * sum(x <= nearest for x in values) >= 95 * len(values)
    return nearest, linear


if __name__ == "__main__":
    flat = [5] * 20
    spike = [0] * 19 + [100]
    assert sum(flat) == sum(spike)
    assert probe(flat, 60, 1200) == (5, 5)
    assert probe(spike, 60, 1200) == (0, 5)
    assert probe(spike[::-1], 60, 1200) == (0, 5)
    assert probe([0, 1], 60, 120) == (1, Fraction(19, 20))
    assert probe([0, None, 1], 60, 180) == "UNKNOWN"
    assert probe([0, 1], None, 120) == "UNKNOWN"
    assert probe([0, 1], 60, 180) == "UNKNOWN"
    assert probe([0, -1], 60, 120) == "UNKNOWN"
    assert probe([], 60, 0) == "UNKNOWN"
    assert probe(list(range(MAX)), 1, MAX) == (3891, Fraction(15561, 4))
    assert probe([0] * (MAX + 1), 1, MAX + 1) == "REJECT"
    print("PASS 11 synthetic checks, two illustrative p95 definitions, no provider inference")
