# ZC-151 · Shared client quotas

Hosted REST and MCP use one SQLite Durable Object for both production addresses. Each fixed UTC minute allows a client address 60 reads (including control), 30 quota operations, 20 validations and 10 designs. Each class is pooled across tools. NAT users share an allowance. Changing networks can change the allowance. Local concurrency and aggregate protection still apply, as do [daily operation limits](OPERATIONS.md). Health and metric export reservations use daily limits without a peer. Local HTTP uses socket attribution. Stdio has no network peer.

## Trust and privacy

Require direct [Vercel ingress](https://vercel.com/docs/headers/request-headers#x-forwarded-for) with no upstream proxy, custom forwarding or alternate ingress. Require one matching IP literal in each of x-forwarded-for and x-vercel-forwarded-for. Header equality alone cannot authenticate the source. Reject missing or ambiguous addresses. Never accept a client-selected token or an opt-out header.

Vercel processes the address in memory. The application canonicalizes IPv4 as mapped IPv6 and normalizes IPv6. It derives a minute key using HMAC-SHA256 over the service label, policy and UTC minute, then authenticates the canonical address with that key. Cloudflare receives the minute and a pseudonym that links requests within that minute across hosts, protocols and releases. It stores minute, pseudonym, class and usage. The application sends neither the raw address nor the root key to the Worker and adds neither to logs or telemetry. Platform network processing and backup retention are separate. See [notice](ZC-254.md).

The Worker checks time again inside the transaction. A class debit commits with the daily grant. A denied peer consumes no tool grant. A metric may still require its own reservation. Shared peer exhaustion returns 429 with Retry-After rounded up to the next UTC minute. Missing evidence, stale windows or coordinator failure fail closed. Retry only after checking the response. A lost response may already have consumed a grant.

## Capacity

Expired rows stop authorizing or limiting requests at the next minute boundary. An [alarm](https://developers.cloudflare.com/durable-objects/api/alarms/) deletes at most 256 expired rows per batch and reschedules remaining work. Delays, exhausted retries and platform retention prevent a physical deletion deadline. Check overdue cleanup after outages.

Daily worst case for successful grants with serialized, timely cleanup and no carryover:

| Write source | Modeled maximum |
| --- | ---: |
| Daily ledger including separate exports | 23,000 |
| Peer debits for 8,000 tools and 2,000 controls | 10,000 |
| Deletes with a distinct row per grant | 10,000 |
| One alarm per minute plus extra full batches | 1,440 + 39 |
| Total | 44,479 |

For B carried rows add B deletes and allow up to ceil(B/256) extra batches. Also budget separately for retries, concurrent scheduling, administration, schema changes and provider accounting. This is no hard cost ceiling. [Durable Objects Free](https://developers.cloudflare.com/durable-objects/platform/pricing/) allows 100,000 writes, five million reads, 100,000 requests and 13,000 GB-s per day. [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) has a separate 100,000 daily requests and 10 ms CPU per invocation. Account sharing, alarm execution and denials including extra export calls can exhaust capacity early. Stay on Free. Vercel usage can consume credits and overshoot the unchanged USD 5 pause.

## Rollout and recovery

1. After independent review, exact merge approval and green main CI, verify current revision, UTC day and counters. Upgrade only zerocost-fleet in place. Preserve the FLEET binding, namespace, secrets, routes and disabled previews. Never initialize or clear the ledger. Recheck counters and distinguish UTC rollover. Revoke temporary access.
2. Only at authorized rollout, generate 32 random bytes as lowercase hex in memory for sensitive Vercel production setting ZEROCOST_PEER_KEY. Keep it distinct from the fleet token and stable across all serving versions. Never expose it to Actions, Cloudflare, logs or local files. Coordinate rotation at a drained UTC boundary to avoid split buckets. Keep ZEROCOST_PEER_POLICY=direct-vercel-v1 and operations-v1. Remove any obsolete witness setting.
3. Follow [signed handover](RELEASE-HANDOVER.md) with separate release approval. The production build checks the shared-v1 acknowledgement. Verify both aliases and coordinator state. Only already authorized legacy revisions 716510c and 6f1c72b may omit peer evidence. Their previous behavior persists during overlap or rollback. Wait for legacy grace expiry before claiming exclusive enforcement.
4. On failure stop promotion. For an approved rollback use the signed recovery procedure, verify both aliases and preserve the ledger. Keep the compatible Worker while any shared client is serving. Never remove the key to bypass limits.

## One separately authorized observation

Use a clean checkout of the approved production SHA on main, owner terminal with authenticated metadata access and HANDOVER_TEAM and HANDOVER_PROJECT set. Require stable independent egress, synchronized clocks, no other design traffic from either client, daily headroom and direct ingress. Set APPROVED_MAIN_SHA to the exact commit and CHECK_AT to UTC epoch milliseconds at second 40.000, 90–150 seconds ahead. Dispatch the [read-only workflow](../../.github/workflows/peer-check.yml) once. Confirm runner readiness before starting the primary well before second 03.

```sh
export APPROVED_MAIN_SHA CHECK_AT
gh workflow run peer-check.yml --ref main -f approved_sha="$APPROVED_MAIN_SHA" -f at="$CHECK_AT"
node scripts/peer-check.mjs --primary "$CHECK_AT"
```

At second 03 client A starts ten canonical REST designs and must receive ten successes followed by a canonical MCP denial. At second 40 runner B must succeed on legacy REST. At second 48 A must still be denied on legacy REST. Require the exact release, shared-v1 acknowledgement and correct response bodies on all 13 requests. Both denials must carry matching UTC retry guidance. A local or daily denial cannot substitute for the shared marker. Compare sanitized timestamps, statuses and retry values from both sides. Any drift, missing result or failure is inconclusive. Stop without retries or additional probes.

The [offline integration test](../../test/peer-live-path.test.mjs) forces three handlers against one database. Live acknowledgements demonstrate coordinator decisions regardless of routing. They cannot establish how many physical instances Vercel selected.
