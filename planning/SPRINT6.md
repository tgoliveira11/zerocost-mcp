# Sprint 6 · Automatic distribution

| Jira | Requirement | Implementation and offline evidence |
| --- | --- | --- |
| ZC-260 | DISC-119 | The signed release binds the exact artifact and manifest before staging. A successful promotion exposes only a commitment. The owner launcher checks both READY aliases and the confirmed coordinator before dispatch. The read-only job verifies the dispatch before the isolated OIDC job. See test_distribution_gate.py and test_handover_vercel.py. |
| ZC-261 | DISC-120 | The normal owner release command dispatches automatically on confirmation, including resumed staging. Exclusive receipts prevent a second POST from the owner workstation. The job checks immutable Registry state and performs one read-only Glama observation. See test_publish_handover.py, test_distribution_registry.py and test_distribution_glama.py. |
| ZC-262 | DISC-121 | Tests cover stable and RC, failed and delayed handover, ambiguous dispatch, rollback, duplicate and conflicting requests, disablement and redacted alerts. See test_distribution_report.py and the [operator guide](../docs/distribution/automation.md). |
| ZC-272 | Rollout gate | Pending separate authorization. Preserve the manual environment. Verify main-only rules, no bypass, zero incremental runner cost, trigger identity, notification delivery and live outcomes on a separately authorized release. |

## Historical comparison

[Release 487996408](https://github.com/tgoliveira11/zerocost-mcp/releases/tag/v1.10.0-rc.2) used the earlier [manual distribution workflow](https://github.com/tgoliveira11/zerocost-mcp/actions/runs/50313303979). Saved receipts and package output agreed on the archive digest `8b2f883d8dfe975c8a54863851c6fe475b095e77756ad2dc3b4e18994d80a50d`. Offline manifest regeneration reproduced `fbc1d5914eefb4230459ff47e5c915a14ec9ee6f34dce6f1cde7d01186b048a9`. Recorded outcomes were Registry ACTIVE and latest, Glama VISIBLE with version UNVERIFIED. This comparison uses recorded outcomes. Live unattended validation remains pending.
