# Fleet coordinator for ZC-155 and ZC-244

This is a separate Worker for one ZeroCost project. The [configuration](wrangler.toml) binds one [SQLite Durable Object class](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/). No route, [workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/), [version URL](https://developers.cloudflare.com/workers/configuration/previews/), schedule, log sink or deployment automation is enabled here. Do not provision or expose this Worker as part of the application release.

For the separate [operation mode](../docs/engineering/OPERATIONS.md), follow its deployment and credential procedure. The following three-key contract covers financial mode only. Both modes reject cross-role key reuse.

## Financial trust boundary

The [Worker](worker.mjs) authenticates before contacting the [fixed named object](https://developers.cloudflare.com/durable-objects/api/namespace/). Keep this namespace private. No other Worker may bind directly to it because the internal RPC trusts the authenticated dispatcher. Use three separately generated random 32-byte values encoded as 64 lowercase hex characters, managed as Worker secrets. Missing, malformed or colliding keys disable all commands. Use a single Bearer authorization header. Comparison uses [Workers timingSafeEqual](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/).

| Credential | HTTPS POST path | Body | Success |
| --- | --- | --- | --- |
| FLEET_TOKEN | /reserve/read, /reserve/other or /reserve/export | None | 204 and matching x-reservation-id |
| FLEET_READER | /ingest | One trusted fleet measurement | 200 with resulting policy mode |
| FLEET_OWNER | /init | None | 204 once on a new database |
| FLEET_OWNER | /rotate | None, only after periodEnd | 204 and a new suspended ledger |
| FLEET_OWNER | /status | None | 200 with the limited policy summary |
| FLEET_OWNER | /recover | Object with first and second integer reading identifiers | 204 only after policy approval |

Use exact application/json and Content-Length up to 8192 bytes on the two JSON routes. Never submit raw request content, account documents or credentials as evidence. Only supply the request token to the application. Keep the reader on the trusted evidence source and the owner credential under separate operator control. No redirects, query parameters, cookies or end-user header forwarding. The Worker does not log requests. The hosting platform may still process infrastructure metadata.

For each attempt create a fresh random 16-byte lowercase hex x-reservation-id. Only reservation routes accept it. Verify a 204 and the exact matching echo. This is response correlation, with no ID storage or duplicate suppression. A repeat can spend another allowance. Never retry automatically or reuse a grant. Treat a denial, timeout, missing echo or platform error as no permission. Worker-generated denials are empty 503 responses. Denying export must never grant or deny the user operation itself.

## Persistence and withdrawal

[transactionSync](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) reads the singleton state, applies the synchronous [shared policy](../scripts/fleet-policy.ts) with the object clock and persists changes including denial latches before returning. No automatic initialization or reset. A second init fails even if the row disappeared. Initialize only once after independent confirmation of a fresh namespace. Never bootstrap after suspected loss, restore stale counters, change the object name, fork a namespace or drop the table. Missing or damaged state requires suspension and reconciliation. Withdraw by stopping traffic and revoking access while preserving the ledger. Deploy only a compatible reviewed build over that same state. Reconcile outstanding grants and fresh readings before resuming.

## Verification and activation gates

Run `node --test coordinator/*.test.mjs` from the repository root. The fixtures use Node SQLite in memory and substitute Workers RPC and timing-safe comparison. They exercise the real policy under a controlled clock and use a policy double to isolate transaction failures. No live service is contacted. Wrangler must bundle worker.mjs with the repository policy and pinned Zod. Before enabling, independently verify bundle compatibility, secrets isolation, authenticated routing, header normalization, durable recovery, real reading provenance, owner controls and failure behavior under concurrent load. Confirm an existing dedicated HTTPS boundary, no public previews and no access by unrelated projects. No status result proves that the upstream evidence is complete.

[Workers Free Durable Object limits](https://developers.cloudflare.com/durable-objects/platform/pricing/) include 100,000 requests, 100,000 rows written and 13,000 GB-s per day. Exceeding any allowance can cause errors. Check the actual account, remaining shared allowances and separate Worker limits before activation. A tool operation and export can each require a separate reservation. Include evidence submissions, failed requests, operator access, Vercel compute, network overhead and reporting lag in the budget. No free capacity or guaranteed spending ceiling is asserted. Hold on unknown cost or plan, and never upgrade automatically.

For ZC-155 and ZC-244, follow the [release handover runbook](../docs/engineering/RELEASE-HANDOVER.md) before updating an existing operation ledger. Keep the same binding, object name and stored counters.
