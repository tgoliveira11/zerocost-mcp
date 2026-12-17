# Operations and zero-cost runbook

The [G7 candidate review](../engineering/CANDIDATE.md) records the implemented local scope. The separately authorized synthetic demo preceded the [production reference service](../engineering/DEMO.md). Public results require confirmation. See [scope and holds](../../planning/ZC-132.md). The project pause can lag. Stop operations with uncertain incremental charges.

## Pre-release

Check host account plan and quotas, owner-approved terms, no paid add-ons, secrets stored only in platform/CI, rate/size limits, fail-closed mode, snapshot digest, rollback artifact, telemetry redaction, client compatibility and docs. Record current measured quota baseline. The [Git integration](../engineering/PUBLISHING.md) targets vercel-production only. Confirm exclusive branch protection, production mapping, ignore rules, the published tag, both asset digests and the deployed SHA. Merges to main do not promote a release. Check preview and production cost exposure before remote actions. Keep release publication separate and blocked. No deploy by untrusted PR. Static docs may use existing Vercel if eligible or GitHub Pages subject to applicable policy.

## Normal operations

Monitor provider dashboard aggregate CPU/invocations/errors, catalog freshness, collector drift, PR queue, snapshot digest and solver truncation. Proposed best-effort targets: 99% successful valid requests while within quota (not SLA), no verified result from stale required data, p95/p99 CPU targets in hosting ADR. Logs only tool name, status, duration, catalog version and aggregate counters; never raw prompts/workloads, IP retention beyond host policy or secrets. Public health returns minimal status, readiness verifies snapshot; no private metrics endpoint. No required paid observability vendor.

## Incident response

1. Suspected wrong quota: mark rule disputed, quarantine, notify maintainer, publish reviewed corrected snapshot; document affected versions and effective dates.
2. Collector blocked/stale: stop prohibited fetch, preserve last approved fact with stale flag, manual source check, update source strategy; no bypass. Scheduler failure: inspect GitHub Actions run history for the latest collector outcome. The public catalog status does not expose scheduler health. Check permissions and cost before any authorized manual dispatch.
3. Quota/cost risk: disable expensive operations or remote endpoint via configuration, avoid paid changes, publish outage notice via docs; offline CLI fallback. Never upgrade automatically.
4. Security incident: restrict/disable endpoint, revoke affected secret, review logs without exposing PII, rotate credentials, patch and independent review; coordinate disclosure privately. Data tampering: verify digest and rollback.
5. Deployment failure: redeploy known reviewed commit/snapshot; verify contract smoke tests and health; preserve immutable prior versions. Rollback does not imply obsolete quota facts are current—freshness remains evaluated.

Record incident timeline, impact, root cause, correction, test, owner and follow-up issue. Restore only when cost/security gates pass. Keep backup/export of catalog and source registry; local usage should not require public endpoint. Recovery objectives: best effort, proposed RTO 1 business day, RPO last approved catalog snapshot; explicitly no paid availability promise.
