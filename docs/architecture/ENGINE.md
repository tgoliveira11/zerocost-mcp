# Deterministic engine semantics

## Typed inputs

Scenario includes intended use (commercial/noncommercial/unknown), geography, required capabilities, account identifiers/pool sharing, deployment environments, plan eligibility, horizon, payment instrument tolerance, hard-stop vs overage preference, and workload measurements. Each metric has a decimal-string quantity, canonical unit, billing window, scenario type, confidence and optional observed range. Distinguish 1000 vs 1024 multipliers; seconds vs CPU-ms, decimal GB vs GiB, count vs byte-hours; reject incomparable units. UTC calendar window and provider timezone/rolling windows modeled explicitly; monthly totals do not establish daily peak compliance. Include existing usage by other projects in shared pools. Region, plan, account and per-resource limits evaluated simultaneously; no double counting same workload in same constraint unless provider rule explicitly says so.

## Constraint taxonomy

- Numeric upper/lower bounds: usage, count, size, concurrent executions, rate, build time, CPU per invocation, bandwidth, egress, storage over time.
- Entitlements: capability, region, account eligibility, age, commercial-use restrictions, card, payment/upgrade trigger, one-time credit expiry, sleep/retention policies, fair-use qualitative constraints.
- Composed constraints: sum by shared account/organization, per-project and per-region max, environment multiplicity, cross-service egress, provider prerequisite, AND/OR combinations. Deny precedence, unresolved predicates unknown. Qualitative fair-use remains conditional, never automatically satisfied by numeric quota.
- Rule validity: source approved, observed_at, effective_from/to (unknown allowed but noted), review_due, conflicting sources, scope and confidence. Freshness evaluation uses explicit `as_of` input. A newer retrieval timestamp is not proof of later legal effective date.

## Algorithm

1. Validate input shape and unit compatibility; create normalized scenario with explicit as-of and snapshot.
2. Resolve plan IDs and plan features, attach applicable rules by region/account and scope.
3. Derive metric quantities with exact decimal/rational arithmetic; retain derivation tree, applying only documented provider rounding. Use exact values otherwise. Do not use binary floats for money, storage unit conversion or threshold comparisons.
4. Aggregate shared pool by unique event/resource keys; apply scope-specific metrics and windows; compute `slack=limit-usage` for upper bounds and `usage-limit` for lower bounds, `utilization=usage/limit` (zero limit handled separately); inclusive/exclusive bounds encoded. Missing required peak, CPU, egress or shared account usage yields UNKNOWN, not 0.
5. Evaluate conditions using three-valued logic (true/false/unknown). Distinguish stale, conflict, no source, missing user input, incompatible capability and measured exceedance. Return per-rule proof chain and status. Proven violation dominates uncertainty, but both are retained.
6. `find_bottlenecks`: sort by minimum normalized headroom for comparable hard rules; flag non-numeric blockers separately. Do not rank incomparable windows by raw count.
7. `estimate_free_capacity` / `estimate_cost_threshold`: identify first usage increment crossing each modeled cap; discrete quantities round down for capacity, first violating integer is floor(capacity)+1 for inclusive limit. For nonlinear or unknown formula, bounded search only where monotonicity established, otherwise return range/unknown. Do not predict invoice amounts without verified full pricing, tax and billing semantics. Hard cap means service may stop, not necessarily bill.
8. Design: filter by hard requirements, bounded deterministic enumeration/backtracking over role graph; prune only when safe; check integration compatibility and shared usage; explicit supported patterns and incompatible edges; rank verified ahead of conditional and unknown, then headroom, component count, portability, user preferences, stable IDs. No claim of global optimum if truncated. Return search coverage, reasons rejected and alternatives; preserve infeasible vs unknown vs truncated distinction.
9. Compare same input+snapshot across designs; include missing dimensions, risk, constraints and optional transparent weights. No invented provider performance data.
10. Deployment plan: structured dependency DAG, prerequisites, config pointers, manual verification, migration and rollback steps; read-only template, no secret values or commands executed.

## Synthetic worked cases

Plan X has inclusive 100 requests/day and 1,000/month; scenario has 20/day on average but peak unknown: UNKNOWN for daily; if peak 100 and monthly 600 then pass these numeric constraints; if peak 101, exceeds. If other account projects consume 30/day and this workload peaks at 80/day, sum 110 exceeds. Plan Y with trial credits only cannot satisfy a recurring scenario. A missing commercial-use condition blocks a verified conclusion for commercial use. If required authentication feature unavailable, incompatible even if CPU fits. A stale numeric rule cannot verify a pass. Zero cap with zero use is inclusive pass, but no ratio calculation. Synthetic cases are included in the test strategy.

## Extensibility

Only declarative rule types in published catalog, no executable scripts or expression evaluation from data. New rules need versioned schema, semantics, fixtures and independent security review. Solver consumes prebuilt compatibility indexes; collector does not decide user feasibility. Re-evaluation references exact snapshot and engine version.

## Owner amendment · reference scenarios

Include all providers in illustrative arithmetic, regardless of source mode. Label each assumption and dependent result as requiring validation. Preserve known constraints alongside missing values. A reference-only price or limit may inform a scenario but cannot produce verified eligibility, count toward CAT-01 or silently substitute for approved evidence. The local [quota calculator](INTERFACES.md) handles one comparable upper bound per provider. Full workload analysis remains G2.
