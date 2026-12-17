# G0 — Discovery baseline review

Date: 2026-12-16. State: **APPROVED**. See [current findings](REVIEW-LOG.md) and [evidence](EVIDENCE.md). Independent review does not grant approval.

## Owner decision

On 2026-12-16 the owner explicitly approved D-01 through D-10 and every proposed correction against 6212bd3a8918f679934f2967c7b78683b13ac913, merged as 2058b85. G0 is closed. The [review dispositions](REVIEW-LOG.md) and [gate mapping](../../planning/G0-TRACE.md) supersede conflicting baseline wording. Required independent design review completed through cd94110. Runtime verification remains due at each named gate. The owner initially authorized local G1 work only, with no deployment, added cost or changes to other projects. Catalog and release approvals remain separate.

The subsequent [G1 owner decision](../data/G1-SOURCES.md) raises the historical ten-provider target below to twenty and retains all three sourcing modes.

## Required decisions

| ID | Question | Proposal | Evidence needed |
|---|---|---|---|
| D-01 | Is novelty sufficient? | Architecture validation rather than simple free catalog | Registry, GitHub, package registries, cloud calculators, non-MCP competitors; record exact queries/date/URLs and comparison |
| D-02 | License | Apache-2.0 for code; separate catalog rights assessment | Owner approval; provider terms and contributor policy |
| D-03 | Hosting | Cloudflare Free remote candidate; Vercel alternative | Terms, real benchmark, account entitlements and cost cap |
| D-04 | Data trust | Official sources, manual approval, versioned facts | Ten providers verified; permission and parser feasibility |
| D-05 | Commercial scope | Support commercial/noncommercial user workloads; public host not presumed commercial-eligible | Provider terms and explicit owner decision |
| D-06 | Supported domains | Web SaaS/API and common managed infrastructure; no universal optimizer | Workload definitions and sample stacks |
| D-07 | Compatibility | MCP 2026-07-28 baseline candidate, older clients only via tested adapter | SDK/license matrix and actual client tests |
| D-08 | SLA | Best effort; never charge to maintain uptime | Load budgets, rate limiting, outage fallback |
| D-09 | Data licensing | Publish normalized facts with source pointers; no bulk raw pages | Rights review and removal process |
| D-10 | Public exposure | Read-only anonymous service with strict caps; local fallback | Abuse test and privacy review |

## Gate exit criteria

- Specification, contracts, ADRs, release backlog reviewed; no critical/high unresolved design findings.
- Competitor evidence completed; if differentiation fails, pivot before feature coding.
- Independent product/specification, architecture, data, security, QA and cost reviews completed. Document decisions and dissent.
- Approve license, catalog policy, hosting spike and initial workload; all release criteria accepted.
- No provider quota promoted to verified based solely on this draft. Vercel inspected privately. Cloudflare capacity remains unknown.
- Owner sign-off recorded above. The local G1 authorization was extended under the [sequential release plan](../../planning/ROADMAP.md).

## Competitive discovery protocol

Search the official MCP Registry (https://registry.modelcontextprotocol.io/), GitHub, npm/PyPI, public product directories and cloud cost tools. Compare free-for.dev, cloud pricing calculators and architecture planners as candidates (not exhaustive or a claim of feature parity). Capture coverage of deterministic quotas, cross-provider shared accounts, temporal windows, commercial terms, exact evidence, versioned catalog, architecture solver, repository assessment, local reproducibility, API/MCP and change history. Search synonyms (`free tier architecture validator`, `zero cost stack planner`, `cloud free tier quota solver`, `free tier MCP`, `cloud cost architecture optimizer`). Record result URLs and last activity, not just names. No search proves absolute novelty. Gate D-01 is open.

## Review order

Product/specification → architecture/contracts → data/rights → security → QA/cost → consolidated independent review → owner. Record findings in `REVIEW-LOG.md`; critical/high issues block approval, medium requires explicit disposition.

## Owner ballot · approved amendments

- [x] D-01/05/06 · Web SaaS and APIs, commercial and personal scenarios assessed separately. Brazil and US initial region examples. Prioritize pooled limits, reproducible decisions and change impact. Require explicit permission for card-dependent scenarios.
- [x] D-02/04/09 · Apache-2.0 code proposal, separate normalized data rights. Approve ten candidates for investigation at G0 and require at least one independently approved plan for each of ten distinct providers at G1. No raw page distribution.
- [x] D-07 and ADR-001–010 · Portable TypeScript core, immutable snapshots, exact arithmetic, bounded search, CLI and stdio first. Adopt review remedies as specification changes for re-review. Pin MCP only after compatibility tests.
- [x] D-03/08/10 · [Revised hosting proposal](../architecture/HOSTING-G0.md). Local only initially. Best-effort capped anonymous read-only access deferred. Workers Free conditional. No deployment, paid usage or shared control changes.
- [x] Accept the design dispositions, independent documentation review and downstream tests listed above.

### Approved gate sequencing

For this ballot, G0 closes design findings through approved specification amendments, written acceptance cases, independent review and explicit remote disablement. G0 requires no implementation or runtime tests. The original evidence requirements above remain binding at their target gates under this proposal. Resolve competitive positioning by documented comparison at G0. At G1 verify distinct provider coverage, rights and safe local operation. A failed or unavailable hosting proof means local-only. Require runtime evidence at each [mapped gate](../../planning/G0-TRACE.md) before acceptance. Require separate owner authorization before any remote experiment, exposure or publication.
