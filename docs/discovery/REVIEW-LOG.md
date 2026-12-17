# Review log

G0 dispositions accepted. See the [owner decision](REVIEW-GATE.md) and [G1 evidence](../engineering/G1.md). Findings below preserve the original review state.

Original package state before the review below. No approvals recorded.

| Finding ID | Role | Severity | Evidence | Required change | Status |
|---|---|---|---|---|---|
| G0-001 | Author | High | Review gate D-01 | Complete competitive discovery | OPEN |
| G0-002 | Author | High | Hosting ADR | Verify account and benchmark | OPEN |
| G0-003 | Author | High | Data strategy | Verify collection and publication rights for initial providers | OPEN |
| G0-004 | Author | Medium | Protocol ADR | Validate SDK and target clients | OPEN |

Record new findings and owner decisions here. No fabricated agent execution or approvals.

## G0 review · 2026-12-16 · baseline 6a2c249bb06ccccaee9a8665690dc3b0e602082f

Orchestrator coordinated separate read-only Codex sessions. Shared rows indicate profiles combined in one session. No reviewer edited the checkout. The orchestrator owns this synthesis and private billing inspection. [Market and source evidence](EVIDENCE.md) and [cost worksheet](../architecture/HOSTING-G0.md) extend G0-001 through 004. All remain open. No product acceptance tests executed.

| Session / profiles | Checks | Verdict |
|---|---|---|
| produto / specification, documentation | discovery checker, CSV vs 52 backlog sections, market search | Changes requested |
| design / architecture, backend, engineering, devops | ADRs, engine, interfaces, schema, protocol and checker | Changes requested |
| dados / data, oss-governance | source reachability, rights and approval order | Changes requested |
| security / security | git show and git grep against threat model, interfaces and runbook | Changes requested |
| finops / finops | independent scenario arithmetic and counterexample, no account access | Blocked |
| qa / qa | git show, Python csv and graphlib, challenged review findings | Changes requested |

### Proposed dispositions and future closure tests

Every high item blocks G0. Medium items require owner disposition. The original backlog and acceptance IDs remain unchanged pending approval.

| ID | Severity | Trace and evidence | Proposed change and test |
|---|---|---|---|
| G0-001 | High | D-01, VAL-03, MON-06, market overlap | Demonstrate replay and change impact using the paired cases in EVIDENCE before claiming differentiation. |
| G0-002 | High | D-03, OPS-01, REL-07, delayed pause and transfer sensitivity | Require provider-enforced isolation. Simulate concurrent exhaustion, retries, 429/503 and revocation. Verify offline continuity and no spillover. |
| G0-003 | High | CAT-01–06, QA-01, approval precedes registry | Separate G0 shortlist from G1 coverage. Start CAT-02 after G0, require CAT-05 before approval and snapshot, CAT-01 coverage after CAT-04/05. Nine approved plus one pending must fail. Resolve gate wording on ten verified providers explicitly. |
| G0-004 | Medium | D-07, REL-03, [revision](https://blog.modelcontextprotocol.io/posts/2026-07-28/) and [SDK](https://github.com/modelcontextprotocol/typescript-sdk) | Pin release and review MIT/Apache file coverage. Test per-request metadata, optional discovery, no required initialization, Origin, header agreement, separate instances and stdio parity. Legacy support pending client matrix. |
| G0-005 | High | VAL-02/07/08, QA-02, ENGINE steps 3–7 | Exact comparison unless verified billing rounding applies. 9.9 rounded up falsely satisfies a minimum of 10. Test all four operators at 9.9/10/10.1 and zero, direction-specific margins and exclusive integer bounds. Limit decreasing-feasibility property to upper bounds. |
| G0-006 | High | CMP-03, QA-04, INTERFACES deployment plan | Require normalized scenario, stack, trusted snapshot, engine and as-of. Recompute. Alter status, stack, hash and freshness separately and reject false verification. |
| G0-007 | High | REL-03/04/06/07/08/09, TRACEABILITY | URL checks precede hardening and cost proof. Split isolated checks from public verification. Require preflight, independent security and cost proof and owner consent before routing or listing. QA found a sortable graph with nine missing ancestors of REL-09. Omit each QA-01 through QA-06, CMP-02/04 and MON-07 individually and require release refusal. |
| G0-008 | Medium | REP-01/02/05, QA-06, ADR-007 | Hosted API and MCP accept bounded manifests only. Reject pinned URLs before any network calls. Keep optional pinned reads local. |
| G0-009 | Medium | REL-03/04/06, ADR-010, RUNBOOK | No-store for sensitive responses including errors. Allowlist telemetry. Verify two synthetic clients cannot see each other's canaries through caches, traces, logs or errors. |
| G0-010 | Medium | CAT-06, MON-04, REL-06, ARCHITECTURE snapshot | Specify canonical bytes and deterministic time. Bind digest to independent release trust. Rebuild twice, reject simultaneous manifest and payload replacement, recompute freshness on rollback. |
| G0-011 | Medium | MON-01, DATA-PIPELINE retry policy | Count every attempt toward two per source/day. Test 403 stop, Retry-After and 304 without automatic eligibility renewal. |
| G0-012 | Medium | D-02/09, CONTRIBUTING | Require inbound provenance and separate code/data permissions. Reject unclear contributions pending review. |
| G0-013 | Medium | ENG-01, checker recursive JSON scan | Concurrent private capture caused JSONDecodeError. Use tracked archive validation. Check malformed tracked JSON fails, ignored files excluded. |
| G0-014 | Medium | VAL-04/08, SPECIFICATION §§3,7 | Explicit card opt-in. Separate total from marginal costs. Reject temporary credit as recurring eligibility and retain unknown pricing. |

### Independent review · 6a2c249..57b02d1

Separate independent-review session requested changes. Git diff whitespace check passed. Independent arithmetic confirmed the cost table and nine missing ancestors. No private records or runtime checks reviewed. Proposed responses pending owner approval:

- High, 002/005/006/007. Separate G0 design closure from runtime evidence in the [gate ballot](REVIEW-GATE.md) and [trace overlay](../../planning/G0-TRACE.md). Walk the gates with no runtime evidence. G0 design review must remain possible while public routing remains blocked.
- Medium, 003. Require ten distinct providers. Ten plans spanning nine providers must fail coverage.
- Medium, 006. Historical as-of is replay only. A current deployment plan must revalidate with trusted current time. A rule valid yesterday and expired today cannot authorize a current recommendation.

Follow-up on 57b02d1..cd94110 from the same independent reviewer passed for documentation only. All three proposed responses addressed. Owner approval, feature acceptance and remote authorization remain outstanding.
