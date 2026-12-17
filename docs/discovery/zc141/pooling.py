"""One complete synthetic pool. Each eligible resource has a stable local ordinal."""
from fractions import Fraction
from quantities import byte_count, ordered


def pool(duration, segments, consumed, *, policy, complete):
    rows = ordered(duration, segments)
    if complete is not True or policy not in ("linear-exact", "linear-floor-pool-bytes"):
        return None, None
    last = {}
    total = Fraction()
    for start, end, resource, amount, unit in rows:
        if type(resource) is not int or not 0 <= resource < 128:
            raise ValueError("invalid anonymous resource ordinal")
        if start < last.get(resource, 0):
            raise ValueError("resource counted twice")
        last[resource] = end
        total += byte_count(amount, unit) * (end - start) / duration
    if policy == "linear-floor-pool-bytes":
        total = Fraction(total // 1)
    return total, None if consumed is None else total - byte_count(*consumed)
