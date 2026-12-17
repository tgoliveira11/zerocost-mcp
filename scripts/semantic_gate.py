"""Offline synthetic replay and conservative observation gate. No user scenarios."""
from decimal import Decimal, localcontext
from fractions import Fraction

FIELDS = ("limit", "aggregation", "resetBasis", "resetAt", "population", "resetZone", "scope", "unit",
          "metric", "condition", "window", "effectiveFrom", "effectiveTo")
# Reviewed in code, independent from proposed quantities and provider content.
FIXTURES = {
    "sum": (("2", "3"), "5"),
    "current": (("2", "3"), "3"),
    "peak": (("4", "3"), "4"),
    "per-event": (("2", "3"), "3"),
}


def fresh(e, day):
    return bool(e and e.get("checkedAt", "~") <= day < e.get("reviewDue", ""))


def projectable(p, r, day):
    if not r or not fresh(p.get("source"), day):
        return False
    calendar = r["window"] in {"day", "week", "month", "year"}
    return (r.get("aggregation") in FIXTURES and r.get("resetZone") != "unknown"
            and (not calendar or bool(r.get("resetZone")))
            and ("termEvidence" not in r or fresh(r["termEvidence"], day))
            and r.get("effectiveFrom", "") <= day < r.get("effectiveTo", "~")
            and not any(r.get(k) for k in ("disputed", "conflicts", "conflict", "disputes")))


def measure(model, amounts):
    values = list(map(Decimal, amounts))
    if model == "sum":
        return sum(values)
    if model == "current":
        return values[-1]
    if model in ("peak", "per-event"):
        return max(values)
    return None


def outcome(rule, amounts, eligible):
    if not eligible:
        return "UNKNOWN"
    value = measure(rule["aggregation"], amounts)
    return "EXCEEDS" if value > Decimal(rule["limit"]) else "WITHIN"


def impact(before, after, today):
    day = today.isoformat()
    def index(snapshot):
        return {(p["id"], r["id"]): (p, r) for p in snapshot["plans"] for r in p["rules"]}
    a, b = index(before), index(after)
    rows = []
    with localcontext() as ctx:
        ctx.prec = 160
        for key in sorted(a.keys() | b.keys()):
            old_plan, old = a.get(key, ({}, {}))
            new_plan, new = b.get(key, ({}, {}))
            left = projectable(old_plan, old, day)
            right = projectable(new_plan, new, day)
            fields = [f for f in FIELDS if old.get(f) != new.get(f) and
                      (f != "limit" or not old or not new or
                       Decimal(old[f]) != Decimal(new[f]))]
            fields += [f for f in ("provider", "commercial", "trial", "card", "overage")
                       if old_plan.get(f) != new_plan.get(f)]
            for attr in ("fields", "urls"):
                if sorted(old.get("termEvidence", {}).get(attr, [])) != sorted(new.get("termEvidence", {}).get(attr, [])):
                    fields.append("termEvidence." + attr)
            if not fields and left == right and all(old.get(f) == new.get(f) for f in ("conflict", "conflicts", "disputed", "disputes", "fieldEvidence")):
                continue
            reasons = []
            models = sorted({r.get("aggregation") or "unknown" for r in (old, new) if r})
            incompatible = bool(old and new and {"unit", "metric", "window", "scope", "provider"}.intersection(fields))
            if incompatible:
                reasons.append("incompatible-history")
            if not right:
                reasons.append("unresolved-or-stale")
            if new.get("fieldEvidence") is not None or old.get("fieldEvidence") is not None:
                reasons.append("field-review-required")
            if any(old.get(k) != new.get(k) for k in ("conflict","conflicts","disputed","disputes")):
                reasons.append("conflict-review")
            if not left and right:
                reasons.append("promotion-review")
            if old and new and Decimal(new["limit"]) > Decimal(old["limit"]):
                reasons.append("capacity-increase")
            if set(fields) - {"limit"}:
                reasons.append("independent-semantic-review")
            support = new.get("termEvidence", {})
            required = {"aggregation"}
            if new.get("window") in {"day", "month", "week", "year"}:
                required.update(("resetZone", "resetBasis"))
            if right and (not fresh(support, day) or not support.get("urls")
                          or not required <= set(support.get("fields", []))
                          or not all(new.get(f) for f in required)):
                reasons.append("missing-evidence")
            limit = Decimal((old or new)["limit"])
            cases = {"positive": ["0"], "boundary": [str(limit)], "negative": [str(limit + 1)]}
            if new:
                cases.update({"proposed-equality": [new["limit"]],
                              "proposed-excess": [str(Decimal(new["limit"]) + 1)]})
            for model in models:
                if model not in FIXTURES:
                    reasons.append("missing-fixture-" + model)
                    continue
                values, expected = FIXTURES[model]
                if Fraction(measure(model, values)) != Fraction(expected):
                    reasons.append("oracle-failed-" + model)
                cases[model] = list(values)
            replay = {name: dict(inputs=values, before=outcome(old, values, left),
                                 after=outcome(new, values, right and not incompatible))
                      for name, values in cases.items()}
            rows.append(dict(plan=key[0], rule=key[1], fields=fields, models=models,
                             before=left, after=right, replay=replay, blockers=reasons))
    return dict(eligible=len(rows) <= 64 and not any(r["blockers"] for r in rows), affected=len(rows),
                changes=rows[:64], truncated=len(rows) > 64)
