# ZC-151 · Direct ingress validation on loopback

The owner approved the direct-ingress policy for local validation only. The deployed entry point retains socket attribution. The optional factory in [HTTP](../../src/http.ts) is for trusted operator injection only. There is no client switch. [Offline simulation](../../test/direct-ingress.test.ts) uses synthetic peers on loopback. It supplies no production attribution evidence.

## Trust and scope

[Vercel request headers](https://vercel.com/docs/headers/request-headers#x-forwarded-for) describes replacement of incoming X-Forwarded-For and the corresponding x-vercel-forwarded-for value. Only consider this mode on direct, verified Vercel ingress. A proxy in front can collapse clients to one peer. Matching headers and runtime environment markers alone cannot authenticate a peer. Do not enable with a direct-origin bypass, trusted proxy customization, unreviewed middleware, alternate listener or an unverified hostname. The canonical alias zerocost.tgoliveira11.tech and legacy alias zerocost-mcp.vercel.app share one handler per instance. Both ingress paths still require independent operational verification.

After explicit injection, require production release branch markers and a 40-character lowercase hexadecimal commit identifier, one platform value per header and identical single IP literals. Reject missing or ambiguous pairs and scope IDs before dispatch. Ignore client overrides. Normalize IPv4 to its mapped IPv6 form and canonicalize IPv6 before a per-instance keyed digest. No identifier enters telemetry or persistent storage. Window expiry clears operation buckets. Concurrency uses the same key. Shared NAT clients share an allowance and instance recycling resets local state. Aggregate limits apply even when a peer has quota.

## Operational gate

Obtain owner-reviewed project ingress topology and redacted synthetic evidence for header replacement on the exact adapter, including duplicate normalization. Require a separately authorized isolated test with two independently controlled egress addresses on the same instance, a small test quota and a clean second client. Verify bounded retry and no caller override without collecting IPs, tokens or raw headers. No load test or production restriction is authorized. Evidence must cover REST and MCP and every intended alias. Hold if traffic or verification has unapproved cost. Disable injection to restore socket-only handling, retain aggregate protection and independently confirm recovery. Aggregate [operation limits](OPERATIONS.md) apply independently of peer attribution. Per-client accounting remains instance-local.

## Local verification

Run `node --test test/direct-ingress.test.ts test/peer-policy.test.ts test/domain.test.ts test/operation-limits.test.ts`. The [socket test](../../test/peer-policy.test.ts) verifies that forwarded headers cannot change the default peer. The [direct ingress tests](../../test/direct-ingress.test.ts) use the explicit factory option `directVercel: true` only with a simulated deployment. One peer uses its read allowance on canonical REST, then receives 429 over legacy MCP. A distinct peer succeeds through the same listener. Caller headers cannot opt in or out. The simulations substitute in-memory coordinator responses and a local metric sink. They never exercise public hosts.

For traceability see [ZC-151](https://tgoliveira11.atlassian.net/browse/ZC-151) and [the financial injection boundary](ZC-155-hosted.md). No activation, new service, logging, account query or deployment is part of these checks.
