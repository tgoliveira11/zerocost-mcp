"""Offline research helpers. No catalog access or external input."""
from fractions import Fraction
import re

SCALES = {"B": 1, "GB": 10**9, "GiB": 2**30}


def byte_count(quantity, unit):
    if not isinstance(quantity, str) or len(quantity) > 40 or not re.fullmatch(
            r"(0|[1-9][0-9]*)(\.[0-9]+)?", quantity):
        raise ValueError("unsigned decimal string required")
    if unit not in SCALES:
        raise ValueError("unsupported dimension")
    return Fraction(quantity) * SCALES[unit]


def ordered(duration, segments):
    if type(duration) is not int or not 1 <= duration <= 366 * 86400:
        raise ValueError("invalid billing duration")
    if not isinstance(segments, list) or len(segments) > 128:
        raise ValueError("bounded interval list required")
    for start, end, *_ in segments:
        if not all(type(t) is int for t in (start, end)) or not 0 <= start < end <= duration:
            raise ValueError("invalid half-open interval")
    return sorted(segments, key=lambda row: row[0])
