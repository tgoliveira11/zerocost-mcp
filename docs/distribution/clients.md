# MCP client compatibility

ZC-209 · DISC-069 · 2026-12-18 UTC · v1.9.0-rc.1 · 2ad3e41

## Evidence matrix

Each verified row used the official TypeScript client and server SDKs at 2.5.0 on Node 26.14.0. The local harness identifies itself as zerocost-local-proof 1.0.0. Verification covers negotiation, discovery and one synthetic calculation. The [REL-03 and REL-04 records](../../planning/TRACEABILITY.csv) distinguish earlier demonstration checks from stable remote qualification.

| Client and version | Transport | Negotiation | Evidence on this release |
| --- | --- | --- | --- |
| TypeScript SDK 2.5.0 | Streamable HTTP on loopback | Legacy 2025-11-25 | Verified locally |
| TypeScript SDK 2.5.0 | Streamable HTTP on loopback | Pinned 2026-07-28 | Verified locally |
| TypeScript SDK 2.5.0 | stdio child process | Legacy 2025-11-25 | Verified locally |
| TypeScript SDK 2.5.0 | stdio child process | Pinned 2026-07-28 | Verified locally |
| TypeScript SDK 2.5.0 | Hosted HTTPS | Both modes | Unverified by this fixture |
| Desktop, editor, agent and other SDK clients, any version | Any | Any | Unverified |
| Any other combination | Any | Any | Unverified |

## Reproduce with no hosted service

Use a checkout containing the proof scripts with the runtime from 2ad3e41. The original release predates the harness. Disable environment proxy mode and use a trusted local Node installation.

Use a clean source checkout, Node 26.14.0, npm 11.21.3 and a populated offline cache. Leave catalog overrides unset. If dependencies are missing, stop. Do not switch to a network install. The [proof](../../scripts/client-proof.mjs) starts a temporary IPv4 loopback server and a local stdio child for each protocol. It takes no credentials, data files or URL arguments.

```sh
npm ci --offline --ignore-scripts --no-fund --no-audit
node scripts/client-proof.mjs
node --test test/client-proof.test.mjs test/equivalence.test.ts
```

The SDK connects and discovers exactly the 18 names derived from the [REST contract](../../contracts/openapi-v1.json). Legacy and pinned negotiation can use different request sequences. The existing [ZC-57 equivalence suite](../../test/equivalence.test.ts) checks both HTTP modes and compares all 18 tools against local evaluation. The stdio rows cover discovery of all 18 and execution of estimate_quota only.

Pass these arguments to estimate_quota on the default synthetic catalog.

```json
{"scenarios":[{"provider":"Render","metric":"requests","scope":"account","unit":"count","window":"day","usage":"37","limit":"100"}]}
```

The caller supplies a fictional limit. The independent reference is 100 minus 37, giving remaining `"63"`. The Render row must report `REFERENCE_ONLY` and `validation_required: true`. Overall status stays `UNKNOWN`. The unsupplied Upstash row has a null balance and unknown basis. These names are lookup keys. The example proves no actual entitlement, price or provider usage.

## Failure checks and release decision

After SDK discovery and the first call, raw HTTP probes against the same isolated listener exercise the following cases. They do not establish automatic client retry behavior.

- A second quota request hits the fixture's one-call allowance. Require HTTP 429, RATE_LIMITED and a positive Retry-After of at most 60 seconds. Stop. Reassess the operation after the indicated interval without automatic replay.
- An unsupported protocol header must yield HTTP 400. Review the negotiated version. An incompatible Accept header must yield 406. Use application/json and text/event-stream for Streamable HTTP.
- For a stdio failure, verify the Node executable and checkout. Reserve stdout for protocol messages. No HTTP status or retry behavior is claimed for stdio.

ZC-207 and ZC-62 retain the listing hold. ZC-211 and ZC-214 may cite only the exact tested combinations. The owner still needs to choose required launch clients and authorize any new remote qualification. Require independent review, QA and separate cost clearance. No paid clients, model calls, live probes or listing submissions. Withdraw the affected claim on version drift, missing evidence or reproduction failure.
