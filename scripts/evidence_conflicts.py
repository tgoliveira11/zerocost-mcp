"""Compare normalized adapter claims. Never fetch a citation."""
from datetime import date
from itertools import combinations
import json
import re
from urllib.parse import urlsplit

FIELDS = {'limit', 'unit', 'scope', 'aggregation', 'resetZone', 'resetBasis', 'eligibility'}


def bound(plan, rule, values, url):
    """Attach identity only to results of a reviewed, plan-specific adapter."""
    e = rule.get("fieldEvidence", {})
    return [dict(provider=plan['provider'], plan=plan['id'], rule=rule['id'],
                 meter=rule.get('metric'), window=rule['window'],
                 product=e.get('product'), edition=e.get('edition'),
                 field=k, value=v, url=url) for k, v in values.items()]


def stamp(day):
    if day is not None and date.fromisoformat(day).isoformat() != day:
        raise ValueError("Invalid date")
    return day


def classify(plan, rule, incoming, today):
    identity = bound(plan, rule, {"limit": ""}, "")[0]
    facts = set()
    if len(incoming) > 32:
        raise ValueError("Observation budget")
    for row in [*incoming, *rule.get("fieldEvidence", {}).get("citations", [])]:
        if any(row.get(k) != identity[k] for k in
               ("provider", "plan", "rule", "product", "edition", "meter", "window")):
            continue
        if row.get("kind", "direct") != "direct" or row.get("uncertainty", "none") != "none":
            continue
        if stamp(row.get("observed", today)) > today or stamp(row.get("reviewDue", "9999-12-31")) <= today:
            continue
        field, value, url = row['field'], row['value'], row['url']
        parts = urlsplit(url)
        if (field not in FIELDS or not 0 < len(value) <= 512 or not value.isprintable()
                or len(url) > 512 or parts.scheme != 'https' or not parts.hostname
                or parts.username is not None or parts.query or parts.fragment or not url.isascii()
                or any(ord(c) < 33 for c in url) or '\\' in url):
            raise ValueError("Invalid claim")
        if field == 'limit':
            if len(value) > 64 or not re.fullmatch(r'(0|[1-9][0-9]*)(\.[0-9]+)?', value):
                raise ValueError("Invalid amount")
            if "." in value:
                value = value.rstrip("0").rstrip(".")
        start = max(stamp(row.get('from')) or '', rule.get('effectiveFrom', ''))
        end = min(stamp(row.get('until')) or '~', rule.get('effectiveTo', '~'))
        if start < end and end > today:
            facts.add((field, start, end, value, url))
    disputes = {json.dumps(d, sort_keys=True) for d in rule.get("disputes", [])}
    for a, b in combinations(sorted(facts), 2):
        start, end = max(a[1], b[1]), min(a[2], b[2])
        if a[0] != b[0] or a[3] == b[3] or start >= end:
            continue
        claims = [dict(value=x[3], url=x[4]) for x in (a, b)]
        disputes.add(json.dumps({'field': a[0], 'from': start or None,
                                 'until': end if end != '~' else None,
                                 'claims': claims}, sort_keys=True))
        if len(disputes) > 32:
            raise ValueError("Dispute budget")
    return [json.loads(d) for d in sorted(disputes)]
