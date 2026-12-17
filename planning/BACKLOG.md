# Consolidated backlog — approved scope

Read each historical acceptance criterion with its [delivery scope](TRACEABILITY.csv) and the [ZC-132 reconciliation](ZC-132.md). DEMO_TESTED records the separate demonstration. No status here grants publication authority.

G0 approved scope. PROPOSED means work has not started. LOCAL_TESTED records local evidence only. BLOCKED marks missing acceptance evidence. ACCEPTED requires gate review. See the [G1 report](../docs/engineering/G1.md) for execution evidence. Each requirement has one named acceptance test ID; implementation may expand to multiple test cases without losing traceability. Dependencies are requirement IDs or G0. No dates or estimates committed. Security/quality/data/zero-cost gates apply to every release. Roles are defined in `agents/`.

## v0.1

### CAT-01 — Provider coverage

**Owner:** data · **Dependencies:** CAT-04,CAT-05 · **Status:** LOCAL_TESTED

Requirement: Approve initial twenty-provider matrix including capabilities, regions, use restrictions and at least one plan each.

**AT-CAT-01 — Acceptance:** Local G1 accepts explicit confirmation warnings and excludes unsupported facts. REL-09 requires twenty independently approved organizations before publication.

### CAT-02 — Source registry

**Owner:** data · **Dependencies:** G0 · **Status:** LOCAL_TESTED

Requirement: Record official source URL, locator, rights review, extraction method, dates, reviewer and status.

**AT-CAT-02 — Acceptance:** Missing source/rights/locator/reviewer blocks promotion; conflicting source flagged.

### CAT-03 — Catalog schema

**Owner:** architecture · **Dependencies:** CAT-02 · **Status:** LOCAL_TESTED

Requirement: Version plan, capability, quota, billing window, scope, condition and evidence schemas.

**AT-CAT-03 — Acceptance:** Reject duplicate IDs, invalid unit, orphan source, missing condition and invalid effective interval; synthetic fixture validates.

### CAT-04 — Initial facts

**Owner:** data · **Dependencies:** CAT-03 · **Status:** LOCAL_TESTED

Requirement: Record numeric and qualitative limits, trial/credits, card requirement, overage and commercial eligibility independently.

**AT-CAT-04 — Acceptance:** Each published fact references approved evidence; unspecified restrictions not converted to allowed; trial-only plan marked.

### CAT-05 — Manual review workflow

**Owner:** data · **Dependencies:** CAT-02 · **Status:** LOCAL_TESTED

Requirement: Create candidate and approval protocol, include source rights and no raw scraped text.

**AT-CAT-05 — Acceptance:** Unapproved candidate excluded from snapshot; source with forbidden collection handled manually or excluded.

### CAT-06 — Immutable snapshot

**Owner:** backend · **Dependencies:** CAT-01,CAT-03,CAT-04,CAT-05 · **Status:** LOCAL_TESTED

Requirement: Canonical build with digest and version, source references, timestamps, history and validated load.

**AT-CAT-06 — Acceptance:** Rebuild same inputs gives identical digest; corrupted digest rejected; previous snapshot retrievable.

### CAT-07 — Discovery tools

**Owner:** backend · **Dependencies:** CAT-06 · **Status:** LOCAL_TESTED

Requirement: Implement find_free_services, get_plan, get_catalog_status through local CLI/stdio MCP prototype.

**AT-CAT-07 — Acceptance:** Filters by capabilities, region and eligibility; unknown not labeled eligible; pagination pinned to snapshot; malformed input rejected.

### ENG-01 — Repository bootstrap

**Owner:** engineering · **Dependencies:** G0 · **Status:** LOCAL_TESTED

Requirement: Pinned toolchain, workspace, formatter, lint, strict TS, package boundaries, test skeleton and CI policies.

**AT-ENG-01 — Acceptance:** Clean clone installs via lockfile and checks run; fork checks read-only, no paid runner or secret exposure.

### OPS-01 — Hosting spike

**Owner:** finops · **Dependencies:** ENG-01 · **Status:** LOCAL_TESTED

Requirement: Compare same stateless adapter and synthetic fixtures on free Vercel and Cloudflare or document blocked account.

**AT-OPS-01 — Acceptance:** Benchmark and entitlement report meets HOSTING.md thresholds; owner selects eligible deployment or local-only; no paid spend.

### QA-01 — Catalog evidence tests

**Owner:** qa · **Dependencies:** CAT-04,CAT-06,CAT-07 · **Status:** LOCAL_TESTED

Requirement: Independent fixtures and rights checklist for twenty-provider dataset.

**AT-QA-01 — Acceptance:** Every published fact traced; all missing/stale/invalid/ambiguous cases fail safe; review report accepted.

## v0.2

### VAL-01 — Workload contract

**Owner:** backend · **Dependencies:** CAT-03 · **Status:** LOCAL_TESTED

Requirement: Normalize roles, capabilities, usage, geography, commercial use, account pools, horizon and peak scenarios.

**AT-VAL-01 — Acceptance:** Reject incompatible units and invalid quantities; missing daily peak stays unknown; user-provided assumptions explicit.

### VAL-02 — Exact math and units

**Owner:** backend · **Dependencies:** VAL-01 · **Status:** LOCAL_TESTED

Requirement: Use exact arithmetic and conservative conversion/rounding, canonical billing windows.

**AT-VAL-02 — Acceptance:** Decimal equality, GB/GiB, CPU-ms vs wall duration, calendar vs rolling window and zero-cap cases pass independent fixtures.

### VAL-03 — Scope and pooling

**Owner:** backend · **Dependencies:** VAL-02 · **Status:** LOCAL_TESTED

Requirement: Evaluate per-resource, project, region and shared-account rules including existing usage.

**AT-VAL-03 — Acceptance:** Two workloads 60+50 vs cap100 fail; unknown existing account usage prevents verified pass; no double count.

### VAL-04 — Eligibility and conditions

**Owner:** backend · **Dependencies:** VAL-01,CAT-04 · **Status:** LOCAL_TESTED

Requirement: Evaluate capabilities, geo, trial expiry, card, commercial terms, prerequisites, fair use, hard stops and overages.

**AT-VAL-04 — Acceptance:** Trial-only rejected by recurring requirement; known noncommercial restriction incompatible; vague fair use conditional/unknown.

### VAL-05 — Evidence freshness and statuses

**Owner:** backend · **Dependencies:** VAL-03,VAL-04 · **Status:** LOCAL_TESTED

Requirement: Evaluate valid/effective/review dates; classify pass, conditional, unknown, incompatible and exceeds.

**AT-VAL-05 — Acceptance:** Stale or conflicted required rule cannot verify; confirmed exceedance retained alongside unknown; evidence and inputs included.

### VAL-06 — Architecture validation

**Owner:** backend · **Dependencies:** VAL-05 · **Status:** LOCAL_TESTED

Requirement: Return per-rule proof, usage, limit, units, scope, window, slack, evidence and status.

**AT-VAL-06 — Acceptance:** Golden stack result matches independent manual calculation and stable sorted output.

### VAL-07 — Capacity and bottlenecks

**Owner:** backend · **Dependencies:** VAL-06 · **Status:** LOCAL_TESTED

Requirement: Calculate maximum supported workload and ordered binding constraints.

**AT-VAL-07 — Acceptance:** Cap100 with 2 requests/user -> capacity50; at 51 exceeds; nonnumeric blockers separate; unknown formula gives unknown.

### VAL-08 — Cost threshold

**Owner:** backend · **Dependencies:** VAL-07 · **Status:** LOCAL_TESTED

Requirement: Distinguish crossing free cap from service stop or metered overage; only calculate price with complete verified rules.

**AT-VAL-08 — Acceptance:** Trial expiry and hard cap do not imply charge; unknown pricing yields unknown amount; no auto-upgrade.

### QA-02 — Validation regression

**Owner:** qa · **Dependencies:** VAL-08 · **Status:** LOCAL_TESTED

Requirement: Independent golden/property tests for unit, windows, pooling, unknown, restrictive terms and threshold.

**AT-QA-02 — Acceptance:** All VAL tests pass; monotonic scenario property, permutation invariance and reproducibility tested.

## v0.3

### DES-01 — Architecture graph

**Owner:** architecture · **Dependencies:** VAL-06 · **Status:** LOCAL_TESTED

Requirement: Define supported roles, edges, plan capabilities and compatibility constraints.

**AT-DES-01 — Acceptance:** Unsupported edge rejected or unknown; required role cannot disappear; shared pool semantics preserved.

### DES-02 — Candidate generation

**Owner:** backend · **Dependencies:** DES-01 · **Status:** LOCAL_TESTED

Requirement: Filter plans by mandatory requirements; build deterministic bounded candidate enumeration.

**AT-DES-02 — Acceptance:** Small fixture matches brute-force independent oracle; cap violation truncates with coverage flag; no false infeasible.

### DES-03 — Ranking

**Owner:** backend · **Dependencies:** DES-02 · **Status:** LOCAL_TESTED

Requirement: Rank verified then conditional/unknown by explicit headroom, complexity, portability and stable ID.

**AT-DES-03 — Acceptance:** Identical snapshot/input gives same ranking; score components returned; non-comparable data not invented.

### DES-04 — Design tool

**Owner:** backend · **Dependencies:** DES-03 · **Status:** LOCAL_TESTED

Requirement: Expose design_zero_cost_stack with rejected candidates and explainable proof.

**AT-DES-04 — Acceptance:** Baseline/peak/growth scenario yields candidate report with assumptions, missing inputs and search completeness.

### QA-03 — Bounded solver tests

**Owner:** qa · **Dependencies:** DES-04,OPS-01 · **Status:** LOCAL_TESTED

Requirement: Test safe pruning, deterministic ranking, adversarial fanout and CPU budget.

**AT-QA-03 — Acceptance:** No explored-node cap overrun; truncated search explicitly marked; local fallback documented for larger workloads.

## v0.4

### CMP-01 — Consistent comparison

**Owner:** backend · **Dependencies:** DES-04 · **Status:** LOCAL_TESTED

Requirement: Compare 2–10 designs with same scenario/snapshot and user-stated criteria.

**AT-CMP-01 — Acceptance:** Disallow mismatched snapshots or re-evaluate; all dimensions and unknowns visible; rank deterministic.

### CMP-02 — Scenario sensitivity

**Owner:** backend · **Dependencies:** CMP-01 · **Status:** LOCAL_TESTED

Requirement: Evaluate baseline, peak, growth and user-defined bounded variants.

**AT-CMP-02 — Acceptance:** Daily peak can fail while monthly passes; one changed metric yields traceable changed constraints.

### CMP-03 — Deployment plan

**Owner:** backend · **Dependencies:** CMP-01 · **Status:** LOCAL_TESTED

Requirement: Generate dependency-ordered manual steps, prerequisites, verification, rollback, official links.

**AT-CMP-03 — Acceptance:** DAG topological order; unmet prerequisites flagged; no command execution, no credentials, no auto-provisioning.

### CMP-04 — Explainable examples

**Owner:** documentation · **Dependencies:** CMP-02,CMP-03 · **Status:** LOCAL_TESTED

Requirement: Document comparison and deployment plan examples with explicit synthetic status.

**AT-CMP-04 — Acceptance:** Examples run as fixtures and do not advertise unsupported real-provider results.

### QA-04 — Comparison and planning tests

**Owner:** qa · **Dependencies:** CMP-03 · **Status:** LOCAL_TESTED

Requirement: Validate ranking, sensitivity, dependency DAG, cycle rejection and unsupported integrations.

**AT-QA-04 — Acceptance:** All comparison results use same version; cycles invalid; plan includes human verification and rollback.

## v0.5

### MON-01 — Source adapters

**Owner:** data · **Dependencies:** CAT-05 · **Status:** LOCAL_TESTED

Requirement: Implement allowlisted conditional HTTP retrieval and deterministic API/JSON/Markdown/HTML parsers.

**AT-MON-01 — Acceptance:** Fixtures test 304, 403, 429, timeout, malformed layout, private-network redirect; no uncontrolled live network.

### MON-02 — Semantic diffs

**Owner:** data · **Dependencies:** MON-01 · **Status:** LOCAL_TESTED

Requirement: Normalize rule-level differences, effective dates, addition/removal/expansion/restriction/conflict.

**AT-MON-02 — Acceptance:** Formatting-only changes ignored; disappearance quarantined; price/eligibility change classified and linked.

### MON-03 — Scheduled checks

**Owner:** devops · **Dependencies:** MON-01,ENG-01 · **Status:** LOCAL_TESTED

Requirement: Bounded GitHub Actions with off-peak daily/weekly schedule, manual dispatch, minimal privileges and no paid runners.

**AT-MON-03 — Acceptance:** Run failure leaves snapshot unchanged; schedule disable/staleness exposed; manual run works with authorized permissions.

### MON-04 — Review and publish

**Owner:** data · **Dependencies:** MON-02,MON-03 · **Status:** LOCAL_TESTED

Requirement: Open proposed PR, isolate candidates, require independent approval and atomic release.

**AT-MON-04 — Acceptance:** Unapproved changed quota never served; reviewed merge builds version; previous version intact.

### MON-05 — Historical changes

**Owner:** backend · **Dependencies:** MON-04 · **Status:** LOCAL_TESTED

Requirement: Expose get_plan_changes, source evidence and observed/effective-date distinction.

**AT-MON-05 — Acceptance:** Query two versions returns stable semantic diff; unknown effective date not synthesized.

### MON-06 — Impact analysis

**Owner:** backend · **Dependencies:** MON-05,VAL-06 · **Status:** LOCAL_TESTED

Requirement: Re-evaluate same workload across two snapshots and identify newly affected rules.

**AT-MON-06 — Acceptance:** Synthetic cap reduction changes pass to exceed with precise source and prior version; no price claim without evidence.

### MON-07 — Freshness and correction

**Owner:** data · **Dependencies:** MON-04 · **Status:** LOCAL_TESTED

Requirement: Expose overdue reviews, blocked sources, pending diffs and takedown/correction path.

**AT-MON-07 — Acceptance:** Expired required rule yields stale/unknown despite collector outage; correction preserves history unless legally required removal.

### MON-08 — Recurring provider discovery

**Owner:** data · **Dependencies:** MON-01,MON-03 · **Status:** LOCAL_TESTED

Requirement: Periodically identify new providers through permitted feeds, registries and human submissions. Retain all three acquisition modes and keep new sources isolated until rights review. See the [catalog monitor](../agents/catalog-monitor.md).

**AT-MON-08 — Acceptance:** Deduplicate aliases, retain references, reject trials and unapproved facts from coverage, and stage an unseen provider without visiting its URL or changing the published snapshot.

### QA-05 — Data pipeline review

**Owner:** qa · **Dependencies:** MON-07,MON-06,MON-08 · **Status:** LOCAL_TESTED

Requirement: Test parser drift, rights, injection, SSRF, freshness and candidate-to-release flow.

**AT-QA-05 — Acceptance:** All critical collection and publication tests pass; independent reviewer verifies sample change.

## v0.6

### REP-01 — Repository input contract

**Owner:** architecture · **Dependencies:** DES-01 · **Status:** LOCAL_TESTED

Requirement: Support local manifest/selected files and allowlisted public GitHub repository pinned to commit.

**AT-REP-01 — Acceptance:** Reject arbitrary URLs, moving ref without resolution, private repo on public host and oversized input.

### REP-02 — Safe repository inspection

**Owner:** security · **Dependencies:** REP-01 · **Status:** LOCAL_TESTED

Requirement: Static read-only paths; forbid hooks, shell, package installation, symlink escape, archive expansion and IaC execution.

**AT-REP-02 — Acceptance:** Canary and traversal fixtures show no execution, secret read or external connection outside allowlist.

### REP-03 — Static parsers

**Owner:** backend · **Dependencies:** REP-02 · **Status:** LOCAL_TESTED

Requirement: Identify supported package/config files, Vercel/Cloudflare, Docker/compose and declarative IaC hints; evidence path/line and confidence.

**AT-REP-03 — Acceptance:** Known fixtures map to plans/capabilities; dynamic Terraform/CDK remains unknown; no unsupported inference.

### REP-04 — Repository-to-scenario mapping

**Owner:** backend · **Dependencies:** REP-03,VAL-06 · **Status:** LOCAL_TESTED

Requirement: Return normalized component candidates and missing usage, request user assumptions before validation.

**AT-REP-04 — Acceptance:** Repo topology alone never verifies free; user-supplied utilization enables validation; no secrets in output.

### REP-05 — Inspect tool and local CLI

**Owner:** backend · **Dependencies:** REP-04 · **Status:** LOCAL_TESTED

Requirement: Expose inspect_repository with bounded manifest hosted; optional public GitHub fetch local only.

**AT-REP-05 — Acceptance:** Remote manifest and local fixture normalize identically; hosted cannot fetch arbitrary URLs or private repos.

### QA-06 — Malicious repository tests

**Owner:** qa · **Dependencies:** REP-05 · **Status:** LOCAL_TESTED

Requirement: Test hostile configs, prompt injection, size/depth caps, invalid refs and unsupported files.

**AT-QA-06 — Acceptance:** Independent security and QA signoff with execution canary and redaction evidence.

## v1.0

The [public demo](../docs/engineering/DEMO.md) completed the remote functional checks under separate owner authorization. DEMO_TESTED means the public synthetic service passed these checks. All stable release requirements still apply.

### REL-01 — Stable contracts

**Owner:** architecture · **Dependencies:** CAT-07,VAL-08,DES-04,CMP-03,MON-06,REP-05,QA-01,QA-02,QA-03,QA-04,QA-05,QA-06,CMP-02,CMP-04,MON-07 · **Status:** LOCAL_TESTED

Requirement: Freeze typed schemas, protocol compatibility and versioned OpenAPI, migrations and error semantics.

**AT-REL-01 — Acceptance:** All tool-specific schemas validated; backward compatibility matrix and breaking-change policy approved.

### REL-02 — CLI release

**Owner:** backend · **Dependencies:** REL-01 · **Status:** LOCAL_TESTED

Requirement: Publish reproducible local CLI and stdio MCP, offline snapshot loading, JSON output and exit codes.

**AT-REL-02 — Acceptance:** Clean environment installs approved package; offline tests pass; invalid/infeasible/unknown exit codes match contract.

### REL-03 — Remote MCP

**Owner:** devops · **Dependencies:** REL-01,OPS-01 · **Status:** DEMO_TESTED

Requirement: Deploy approved adapter to verified free eligible host with no paid dependencies, or block public release if impossible.

**AT-REL-03 — Acceptance:** Actual supported clients discover/call; identical local outputs; cost/abuse limits validated; isolated verification only, no public routing.

### REL-04 — Public REST API

**Owner:** backend · **Dependencies:** REL-01,REL-03 · **Status:** DEMO_TESTED

Requirement: Expose versioned read-only query endpoints with schema, validation, pagination, health/readiness.

**AT-REL-04 — Acceptance:** OpenAPI contract tests and CLI/MCP/API equivalence pass; auth/limits and status codes verified.

### REL-05 — Complete documentation

**Owner:** documentation · **Dependencies:** REL-02,REL-04 · **Status:** LOCAL_TESTED

Requirement: Publish quickstart, tested configurations, coverage, constraints, contribution, privacy, security, operations, examples.

**AT-REL-05 — Acceptance:** New reviewer installs and validates a synthetic scenario without undocumented steps; docs built/links checked.

### REL-06 — Release hardening

**Owner:** security · **Dependencies:** REL-03,REL-04 · **Status:** LOCAL_TESTED

Requirement: SAST, SCA, secrets, SBOM, dependency/license, DAST, immutable deployment and least privilege.

**AT-REL-06 — Acceptance:** No unresolved high/critical exploitable issue; signed/attested artifact if supported; tampering and rollback tested.

### REL-07 — Zero-cost proof

**Owner:** finops · **Dependencies:** REL-03,REL-04 · **Status:** BLOCKED

Requirement: Measure complete MCP interaction overhead, quotas, resource budgets, shared account and fail-closed exhaustion.

**AT-REL-07 — Acceptance:** Eligible account and evidence of zero incremental charges during approved test; stress cases safe; no automatic upgrade.

### REL-08 — Registry and release

**Owner:** devops · **Dependencies:** REL-02,REL-05,REL-06,REL-07 · **Status:** BLOCKED

Requirement: SemVer tag, checksum, package and official MCP Registry listing subject to current publisher verification; changelog.

**AT-REL-08 — Acceptance:** Independent hardening, cost proof and explicit owner authorization required before public URL verification or listing. Artifacts match commit/digest; install instructions verified; listing confirmed or publication blocker recorded.

### REL-09 — Final acceptance

**Owner:** qa · **Dependencies:** REL-08 · **Status:** BLOCKED

Requirement: Full requirement traceability, regression, compatibility, data freshness, load/cost, security, rollback and independent review.

**AT-REL-09 — Acceptance:** All required IDs accepted, no critical/high blockers, owner signs release; public endpoints verified or v1.0 held.
