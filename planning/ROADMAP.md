# Release roadmap and gates

The [G7 candidate review](../docs/engineering/CANDIDATE.md) records the implemented local scope. The owner selected local CLI and stdio MCP for 1.0.0 under ZC-19. The remote benchmark exception applies only to that local scope. Stable release remains on hold. See [ZC-132](ZC-132.md) for the transition from the synthetic demonstration to the hosted reference service. The original gate table and dated directions below preserve earlier scope.

All planned releases are sequential, no committed dates; G0 approves scope. v0.7–v0.9 were not in original roadmap and are not planned; no skipped functionality. Release gates may produce smaller patch releases. Each version requires requirements, tests, security/cost review, docs, source provenance and owner release decision. Backlog is canonical; no acceptance criteria silently removed.

| Version / gate | Deliverable | Exit criteria |
|---|---|---|
| v0.1 / G1 | Local discovery tools, explicitly marked references and hosting spike | Local acceptance under the owner amendment below |
| v0.2 / G2 | Deterministic quota validation, capacity, bottlenecks and cost thresholds | VAL/QA-02 accepted; proof, exact arithmetic and negative/unknown cases |
| v0.3 / G3 | Architecture composition | DES/QA-03 accepted; bounded solver oracle and runtime limits |
| v0.4 / G4 | Comparison, scenario sensitivity and deployment plan | CMP/QA-04 accepted; comparable inputs, DAG and verified examples |
| v0.5 / G5 | Change tracking and impact, collection automation and recurring provider discovery | MON/QA-05 accepted; candidate review, stale behavior and reproducible history |
| v0.6 / G6 | Static repository configuration inspection | REP/QA-06 accepted; no execution, private data or unsafe URL fetching |
| v1.0 / G7 | Stable CLI, remote MCP, REST API, docs and release | REL-01–09 accepted; real zero-cost proof, compatibility, data quality, security and owner signoff |

## Owner direction · 2026-12-17

Use separate PRs for G1 through G7. Complete, check, document and merge each PR before starting its successor. Record exact implemented behavior and open items in the [changelog](../CHANGELOG.md) and traceability register. The owner authorized this sequence through G7 and requires review before publication. No deployment, new expense, external provider messages or changes to other projects. Keep the real catalog subject to rights and human review.

## Original cross-cutting definition of done

Approved requirements and ADRs; updated contract/traceability; tests independently reviewed and passing; no uncontrolled spend, secrets, stale rules presented as verified, or unapproved facts; security and licenses checked; reproducible release artifact; rollback; docs and known limitations. Proof recorded at exact commit. No public v1.0 if remote host eligibility, performance or cost cannot be demonstrated; local prerelease remains possible. Do not conflate a completed specification with shipped code.

## Release planning

G0 review precedes bootstrap. G1 parallel tracks after approval: engineering bootstrap, provider evidence, hosting spike, security threat model revision. Contract and schema freeze before implementation. G2 engine before G3 solver; G4 comparison before G5 change impact; G5 acquisition may be prototyped during G1 but cannot bypass review; G6 static inspection consumes approved rules. G7 release gates depend on prior coverage. QA and security independently review each gate. Changes require traceable decision and impact assessment.

### G1 owner amendment · 2026-12-17

The owner accepted G1 locally with explicit confirmation warnings for unapproved references. This supersedes the G1 immediate admission requirement. Retain twenty independently approved organizations, real snapshot, rights and real-data QA as mandatory publication checks under REL-09. Never publish unapproved numeric facts. The owner handles correspondence later. Synthetic and user-supplied evidence can support local testing across subsequent gates.
