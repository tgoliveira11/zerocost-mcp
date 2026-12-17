"""One resource, one billing period. Return unrounded byte-hours."""
from fractions import Fraction
from quantities import byte_count, ordered


def integrate(duration, segments):
    total = Fraction()
    edge = 0
    missing = False
    for start, end, quantity, unit in ordered(duration, segments):
        if start < edge:
            raise ValueError("overlapping readings")
        missing |= start != edge
        total += byte_count(quantity, unit) * (end - start)
        edge = end
    if missing or edge != duration:
        return None
    return total / 3600
