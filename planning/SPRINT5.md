# Sprint 5 · Distribution review

Baseline [v1.9.0-rc.1](https://github.com/tgoliveira11/zerocost-mcp/releases/tag/v1.9.0-rc.1) · 2ad3e41 · 2026-12-18 UTC

**Future distribution remains on hold.** The initial review package below predates the scoped 1.9.0-rc.1 listing exception. Neither stable acceptance nor verification, listing, reputation, indexing, marketing, account linking or a spending allowance follows from it. The [original requirements](TRACEABILITY.csv) remain unchanged. ZC-62 retains the REL-08 decision. ZC-155 was cancelled without resolving financial exposure. See the follow-up below for the disabled workflow and recovery path.

| Wave | Ticket and requirement | Reviewed output | Verification |
| --- | --- | --- | --- |
| 0 | ZC-241 DISC-100 | [Canonical proposal](../docs/distribution/canonical.md) | Host tests and indexing checklist after ZC-235 |
| 1 | ZC-207 DISC-067 | [Official readiness](../docs/distribution/readiness.md) | Release digest and REL-02/05/06/07/08 gaps |
| 1 | ZC-213 DISC-073 | [Positioning](../docs/distribution/positioning.md) | Public topic and claim audit |
| 1 | ZC-226 DISC-086 | [Cost guide](../docs/distribution/costs.md) | SDK request counts and contract boundaries |
| 1 | ZC-210 DISC-070 | [Capacity decision](../docs/distribution/capacity.md) | Four synthetic cases, all HOLD |
| 2 | ZC-208 DISC-068 | [Remote metadata](../docs/distribution/metadata.md) | Exact release profile and scoped schema validation |
| 2 | ZC-209 DISC-069 | [Client matrix](../docs/distribution/clients.md) | Four local combinations, 18 tools, rejection paths |
| 2 | ZC-212 DISC-072 | [Directory routes](../docs/distribution/directories.md) | Six first-party reviews, no submission |
| 3 | ZC-211 DISC-071 | [Rehearsal](../docs/distribution/rehearsal.md) | Simulation, no external writer |
| 3 | ZC-214 DISC-074 | [First use](../docs/distribution/first-use.md) | CLI and SDK agree on a reference-only result |
| 4 | ZC-215 DISC-075 | [Demonstration](../docs/distribution/demo.md) | Transcript, caption and synthetic result parity |
| 4 | ZC-219 DISC-079 | [Listing review](../docs/distribution/listings.md) | Offline drift, outage, duplicate and recovery tests |

ZC-216 and ZC-217 are separate personal-site deliverables. No site source, article draft or personal data belongs here.

## Recheck

Use the repository toolchain and a local dependency cache. From the repository root run the following commands. Loopback is required for the client proof. No inference or hosted service is necessary.

```sh
npm ci --offline --ignore-scripts --no-fund --no-audit
npm --offline run check
node scripts/capacity.mjs
node scripts/registry-candidate.mjs
node scripts/client-proof.mjs
node scripts/registry-rehearsal.mjs
node scripts/listing-review.mjs
```

Keep the schema review separate as documented. Reconcile future release changes with the historical fixtures before claiming new compatibility. Withdraw outdated proposals as a unit and retain evidence. Any live distribution requires independent clearance and explicit owner approval.

## Release distribution follow-up · ZC-172

The [operator runbook](../docs/distribution/automation.md) extends ZC-62 without changing release-only behavior. All checks below are offline unless identified as historical evidence.

| Jira | Requirement | Verification |
| --- | --- | --- |
| ZC-255 | DISC-114 · Remote metadata from release assets | test_distribution_manifest.py and test_distribution_publisher.py |
| ZC-256 | DISC-115 · Confirmed promotion and signed dispatch | test_distribution_gate.py and release promotion marker |
| ZC-257 | DISC-116 · Serialized official publication | test_distribution_registry.py and historical exact/latest comparison |
| ZC-258 | DISC-117 · Bounded Glama observation | test_distribution_glama.py and saved connector HTML |
| ZC-259 | DISC-118 · Recovery, reporting and disable switch | test_distribution_report.py and historical replay |

Activation, actual protected-job identity, live write, routing after promotion and independent channel read-back remain acceptance items on the next separately approved release. Never run a dummy publication for acceptance.
