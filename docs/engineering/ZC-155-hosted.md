# ZC-155 · DISC-021 · Hosted resource guard

The hosted policy is separate from [the local resource policy](ZC-155.md). Hosted financial controls remain inactive by default. An operator can inject a shared `hostedResourcePolicy(read, now, authorizeOwner)` into `createHostedHandler({ guard })` at construction. Requests cannot supply these functions or initiate recovery.

The trusted reader supplies an approved, measured fleet snapshot with a positive integer epoch and observation and expiry times in Unix milliseconds. Validity longer than five minutes is rejected even at observation time. Expiry is exclusive. Each resource reports utilization in basis points against its safe allocation after reserves. The highest utilization across compute, requests, transfer, logging, telemetry, storage, automation and shared credits (`resources.shared`) controls admission.

| Peak | State | Allowed work |
| --- | --- | --- |
| Below 70% | Normal | Normal operations subject to other controls |
| 70% to below 85% | Alert | Normal operations, local status only |
| 85% to below 95% | Restricted | Discovery only, operations classified as read in src/budgets.ts |
| 95% or higher | Suspended | No guarded operations |

Read operations cover provider and plan discovery, free-service search, plan changes, catalog status and coverage. Quota calculations, validation, design and unknown operations are denied during restriction. Health probes remain outside this financial check and still require the configured operation reservation. Denied work receives HTTP 503 with offline CLI guidance.

Invalid, unavailable, unapproved, expired, future, conflicting or regressing evidence suspends admission. Restriction and suspension persist as utilization falls. As a conservative recovery rule, require two new consecutive observations below 70% with increasing epochs and observation times, both still valid. Both observation timestamps must strictly postdate the last fault or unsafe reading as detected by the controller clock. A denied authorization invalidates the pair and restarts this window. Only an explicit call to `recover()` can request the project owner's approval for that exact pair through a trusted callback. The default callback denies every attempt. The guard checks evidence again before restoring admission. Requests cannot invoke the callback. Tests simulate authorization locally.

When the separately reviewed controller and its tests are present, run `node --test test/hosted-resources.test.ts` offline. Two loopback handlers share one controller in memory. The simulation cannot establish durable enforcement across regions, restarts or independent processes.

## Activation blockers

A fleet label alone cannot authenticate evidence. Hosted activation requires audited fleet measurements including shared credits, authenticated owner authorization, durable coordinated state, allowances that account for reporting lag and in-flight work, and verified zero incremental cost including the cost of the controls. No provider connection or deployment is included. On uncertainty keep guarded admission suspended and direct users to the offline CLI. Preserve the latch during rollback.

## Handler integration

The [HTTP factory](../../src/http.ts) accepts a synchronous guard that receives only the resolved operation name. Only a literal true grants permission. Thrown errors and asynchronous answers deny the request. A denial precedes service reservation. Existing [operation limits](OPERATIONS.md) and [metric reservations](ZC-254.md) remain independent. An observed denial can still attempt a separately authorized export. This guard alone cannot guarantee a spending ceiling or prevent costs for rejected traffic.

Run `node --test test/direct-ingress.test.ts test/fleet-client.test.ts test/operation-limits.test.ts` to check composition with both aliases and simulated controls. The default entry point injects neither a financial guard nor trusted forwarded identity. Keep the [fleet ledger](FLEET.md) and this local controller separate during evaluation. For scope and review see [ZC-155](https://tgoliveira11.atlassian.net/browse/ZC-155).
