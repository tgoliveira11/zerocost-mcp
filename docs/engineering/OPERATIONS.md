# Shared operation limits · ZC-155 and ZC-244

The optional hosted mode counts admitted operations on the configured release across both production addresses and all instances. It leaves local HTTP and stdio untouched. It uses the existing named SQLite Durable Object. The [financial mode](FLEET.md) remains independent and inactive. Operation counts cannot demonstrate zero spend, billing freshness or per-IP fairness. The project pause stays at USD 5 and can lag.

## Contract

| UTC day | Successful reservations |
| --- | ---: |
| All tools combined | 8,000 |
| Each read tool | 1,500 |
| Each quota tool | 750 |
| Each validation tool | 400 |
| Each design tool | 150 |
| MCP control messages combined | 2,000 |
| Health and readiness combined | 1,000 |
| Counter exports including transport rejections | 12,000 |

The [tool map](../../src/budgets.ts) determines class. Each tool reservation spends one tool allowance and one pooled unit in a single transaction. Both APIs use the same key. Plan and provider lookups, conditional reads and POST tools all count. Negotiation and listing use control capacity. Batches and unknown tool names cannot invoke an operation. Static content bypasses this ledger. Existing burst, concurrency and payload checks remain. Only the [direct Vercel policy](ZC-151-hosted.md) accepts validated platform address headers for shared minute limits.

Exhaustion returns HTTP 429 with Retry-After. Local burst limits may retry earlier than UTC midnight. Do not replay a call automatically. Unavailable state, invalid configuration and failed authorization return 503 for guarded dispatch. Use the local CLI while offline. Probes also consume capacity. The clock is the object clock. The first transaction of a new UTC day advances the bucket without clearing a pause. Clock regression behind committed state or corrupt data prevents grants. A release or process restart never resets counts.

Eligible tool requests ask for an export in the same transaction. An exhausted export allowance still admits an eligible tool. The first observed outcome uses at most one grant. Transport rejections, including a definitive 429, can request an export separately. An ambiguous reservation failure suppresses further exports for that invocation. Failed deliveries, unused reservations and late replies consume their grants. A repeated request is charged again. The random 128-bit challenge binds the response to one attempt, with a 1,200 ms client deadline. No refunds. A pause cannot recall committed work. See [data handling](ZC-254.md).

## Private operator procedure

1. Require an owner-approved reviewed release SHA and a verified previous deployment. Confirm Workers Free, original namespace and named object, no extra bindings or schedules. The checked-in configuration keeps public access off. For authorized activation only, enable the existing zerocost-fleet workers.dev endpoint over HTTPS with previews disabled and no DNS or custom routes. A later default Worker deploy can disable this endpoint. Verify effective settings before shifting traffic.
2. Set OPS_SHA to the exact 40-character release commit. Provision distinct random 32-byte lowercase hexadecimal OPS_TOKEN and OPS_OWNER secrets via secure input. Keep OPS_OWNER only on the Worker and in owner-controlled storage outside Git (0700 directory, 0600 file). No credentials in arguments, logs or browser code. Do not provision financial secrets. Never bind another Worker to the object.
3. Use HTTPS POST at the [pinned origin](../../src/fleet.ts), no query, redirect or body, with Bearer authorization and x-release-sha. Owner paths are /operations/init, /operations/status, /operations/pause and /operations/resume. Initialize once only on confirmed new storage. It starts paused. Verify status and resume only with owner permission. Success is 204 except status returns 200 with aggregate counts, UTC day, paused flag, tools and last committed clock. Compare x-ledger-read-at (Unix milliseconds) against the request window separately. Never reinitialize, drop or fork a lost ledger.
4. Runtime POST /operations/reserve/{operation} requires OPS_TOKEN and x-reservation-id (32 lowercase hex). A 204 echoes the challenge. Tool requests may set x-reserve-export to 1. Only x-export-granted equal to 1 grants a bundled counter. Never send names outside the fixed tool list, control, health and export.
5. Before publishing, configure only ZeroCost production with ZEROCOST_FLEET=operations-v1, ZEROCOST_FLEET_TOKEN matching OPS_TOKEN, ZEROCOST_FLEET_ORIGIN matching the exact HTTPS pin and ZEROCOST_FLEET_SHA matching OPS_SHA. Keep the metrics setting unchanged. Verify all four values are present before the build. Absence of all settings selects the original service. For this first cutover the old release has no client. Resume the new ledger before switching aliases. For subsequent revisions follow the [owner-local handover](RELEASE-HANDOVER.md). Keep the initial pins for compatibility with existing deployments.
6. Record sanitized status before and after minimal authorized checks of both addresses, readiness or health and both protocols. Counts include concurrent traffic and prove reservations only. Verify the release ref and alias targets. Standard Protection restricts generated deployment URLs. Authorized historical deployments and rollback builds without these settings remain outside the limits.
7. On failure stop rollout. With authorization restore the previously verified deployment and verify both aliases. The initial fallback restores unguarded behavior. Pause the coordinator if necessary, preserve state, reconcile counts and rotate compromised credentials before controlled recovery. Do not rely on environment removal for immediate rollback.

## Capacity and tests

At most 23,000 successful reservation transactions per day before bundling savings. Each updates the daily ledger. See [additional peer writes, cleanup and carryover](ZC-151-hosted.md#capacity). Denials still use requests and can read state. Owner actions and rollover can add writes. [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) and [Durable Objects Free](https://developers.cloudflare.com/durable-objects/platform/pricing/) each allow 100,000 requests daily. The object account also has 100,000 row writes, five million row reads and 13,000 GB-s daily. Abuse, other account traffic and duration can exhaust allowances before these caps. Vercel ingress, extra runtime, outbound transfers and telemetry can consume credits. Never upgrade automatically.

Run node --test coordinator/*.test.mjs test/operation-limits.test.ts test/fleet-client.test.ts offline. Verify a detached Worker bundle locally with workerd before release. Do not test exhaustion against public services.
