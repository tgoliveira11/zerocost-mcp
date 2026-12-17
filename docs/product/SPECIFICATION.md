# Product specification — baseline proposal

The owner selected local CLI and stdio MCP for 1.0.0 under ZC-19. The remote benchmark exception applies only to that local scope. Stable release remains on hold. The baseline below preserves original requirements. See [current scope](../../planning/ZC-132.md) for the public reference service, estimate limitations and superseding decisions.

## 1. Product and non-goals

Users should be able to ask an agent whether a proposed workload can fit within verified free infrastructure entitlements, what constraints bind first, and which designs best satisfy the workload. The answer is scoped to an explicit scenario, catalog version, date, geography, account assumptions and time horizon. It is not a guarantee of future prices, availability, compliance or actual invoices. ZeroCost itself is designed to operate at zero incremental recurring hosting cost, even if availability must be curtailed.

Non-goals: cloud provisioning; payment details; billing-account access; production monitoring; legal advice; arbitrary internet scraping at request time; arbitrary code execution; predicting provider price changes; comprehensive cloud pricing; all cloud services, all countries or all technical architectures at launch; paid LLM, API or paid infrastructure dependency. Paid thresholds may be identified without recommending automatic upgrades.

## 2. Personas and journeys

| Persona | Job | Successful outcome |
|---|---|---|
| Indie developer/student | Build a prototype without a bill | Viable candidate and assumptions, with hard limits |
| Coding agent | Select a compatible stack before implementation | Typed rules, alternatives, source IDs, clear unknowns |
| Tech lead | Evaluate a repository and growth scenarios | Evidence, risks, migration/deployment plan and review flags |
| OSS maintainer | Maintain a provider record | Reproducible PR with verified facts and change diff |
| Platform consumer | Integrate independently of MCP | Stable CLI/API, snapshot pinning, exit codes |

Journey A: describe auth, frontend, API and DB; specify workload, geography, use type and peak usage; discover candidates; validate/compare; receive deployment plan; confirm provider terms before deploying. Journey B: supply existing stack and utilization including other account projects; obtain bottleneck and threshold; compare migration. Journey C: inspect a catalog rule and source; report correction; reviewer approves evidence; new snapshot published; historical evaluations remain reproducible. Journey D: submit supported public repo URL+commit or local manifest in v0.6; static extraction with source path/confidence; user supplies missing usage; validate normalized stack. Journey E: query a previous version/date and review effective-date changes.

## 3. Scope and definitions

Recurring zero-cost means no mandatory recurring charge and no metered overage under the modeled workload for every applicable billing window; one-time costs, taxes, domain purchases, client AI subscriptions and labor are shown separately and never hidden. By default reject paid plans, trial-only/expiring credits, paid prerequisite subscriptions and required payment instruments if user opts out. A free trial is not a perpetual free tier. Unlimited is only valid when evidenced and bounded by all other applicable conditions, including fair use. Card required, automatic overage, hard cap, suspension, data deletion/hibernation and noncommercial restrictions are independent properties. User-owned existing subscriptions are not zero cost; optional scenario can distinguish incremental from total cost, clearly labeled.

Support a role graph (frontend, API compute, database, auth, storage, egress, CI/CD, optional queue/cache), workload scenarios (baseline, peak, growth), account pools, deployment region, environment count, retention, required capabilities, availability expectations, commercial usage, payment constraints and maximum complexity. Unspecified fields never silently default to zero. Recommend explicitly documented default assumptions only with a flag; unknown mandatory dimensions prevent `VERIFIED_WITHIN_LIMITS`.

## 4. Functional requirements and release coverage

Canonical atomic requirements, owners, dependencies and acceptance tests are in `planning/BACKLOG.md`; `TRACEABILITY.csv` maps each requirement to test, release and owner. The roadmap is sequential unless owner-approved change. No stage completion by document generation alone.

## 5. Output policy

Every result contains status, snapshot/version/hash, as-of date, normalized input or hash, assumptions, missing inputs, constraints (usage/limit/unit/window/scope), provider conditions, sources, confidence/evidence state, and limitations. Evidence must distinguish observed facts, inferred formulas and user-provided estimates. No unsupported statement such as “guaranteed free”. Status precedence: invalid input (transport/application error), then proven incompatible/exceedance, then unknown/stale/conflicting, then conditionally feasible if explicit assumptions remain, then verified within documented limits. Zero-cost means only within evaluated scope/horizon.

Inputs use bounded JSON; outputs typed, stable, sorted and paginated. No private data required. Clarifying inputs appear as missing dimensions rather than fabricated values. Search and list output may include incomplete candidates but cannot label them eligible. Public API/MCP must give identical normalized results with same snapshot and inputs.

## 6. Product indicators (proposed, measured before release)

- 100% published numeric constraints linked to approved sources; zero silent unknown-to-pass conversions.
- At least twenty distinct providers with at least one fully reviewed plan in v0.1; publish coverage matrix, not just provider count.
- 100% golden scenarios reproduce for same snapshot+input+engine version; boundary tests cover exact equality and one unit over.
- Freshness dashboard reports age, pending changes, extraction errors and source coverage; 100% of stale required rules flagged.
- Track anonymous aggregate requests, tool errors, data freshness, solver truncation and cost headroom; no raw user workloads or credentials in telemetry.
- Adoption metrics (stars, forks, downloads and externally reported integrations) are informational; no invented targets as evidence of demand.

## 7. Open scope questions

What counts as commercial usage for the user's workload? Are credit cards allowed? Is public host availability more important than zero cost? Which additional candidates can meet the twenty-provider gate and target regions? Are paid threshold dollar amounts required (not just crossing point)? Which legacy MCP clients must work? G0 owner must answer or approve defaults. All examples are illustrative.
