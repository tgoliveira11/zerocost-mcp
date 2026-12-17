# D-03 · Incremental cost review · 2026-12-16

The [G7 synthetic demo](../engineering/DEMO.md) supersedes earlier deployment status below. Stable release remains on hold.

**Public deployment blocked.** The existing account could absorb the two smaller scenarios under linear extrapolation. The largest exceeds projected credit. No reservation, account change, deployment or benchmark. Prefer offline CLI and stdio for the first milestone. Recheck entitlements before any decision.

## Comparable workload

A 31-day cycle, one region (São Paulo), three uncached HTTP requests per interaction (optional discovery, list, call), each invoking one function. Direct calls can use one request under the [MCP revision candidate](https://blog.modelcontextprotocol.io/posts/2026-07-28/). Assume 5 ms active CPU, 100 ms duration, 2 GB provisioned on Vercel, 10,000 bytes total origin traffic, 10,000 bytes client transfer allowance per request and two observability events. No database, cache writes, external logging or paid add-ons. Illustrative inputs only.

| Interactions/day | HTTP/day | Calls/cycle | CPU h | GB·h | GB per transfer meter | Vercel usage USD | Workers Free daily balance before other traffic |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1,000 | 3,000 | 93,000 | 0.129 | 5.17 | 0.93 | 0.95 | 97,000 |
| 10,000 | 30,000 | 930,000 | 1.292 | 51.67 | 9.3 | 8.00 | 70,000 |
| 100,000 | 300,000 | 9,300,000 | 12.917 | 516.67 | 93 | 78.51 | 200,000 over |

USD per million requests = 0.60 invocations + 2 × 1.20 events + 5000/3600 × 0.221 CPU + 200000/3600 × 0.0183 memory + 10 × 0.41 origin = 8.42361. Add 20 standard build CPU minutes × 0.0035 and 1 GB-month retained deployment/function output budgeted at 0.10 combined. Excludes incremental CDN overages, extra edge CPU, security products, retries, health checks and unrelated growth. For metered CDN add 3.20 per million excess requests and 0.22 per excess GB at [gru1 rates](https://vercel.com/docs/pricing/regional-pricing/gru1). Verify [prices](https://vercel.com/docs/pricing), [Pro credits](https://vercel.com/docs/plans/pro-plan) and [CDN model](https://vercel.com/changelog/flat-rate-cdn-is-now-ga-for-pro-teams) against the actual invoice. At one request per interaction the gross estimates become $0.43, $2.78 and $26.28. At 65,536 origin bytes, the middle three-request case reaches $29.18.

Read billing overview, usage, project breakdown, budgets and upcoming invoice privately. Forecast shared eligible usage B by elapsed cycle fraction, excluding fixed charges. For credit C and new eligible usage U, incremental bill = max(0,B+U−C) − max(0,B−C), plus any new ineligible charges. Check individual allocations separately. [Project pauses](https://vercel.com/docs/spend-management) can lag by minutes and storage persists. Never pause a shared team. [Hobby](https://vercel.com/docs/plans/hobby) requires personal noncommercial use. Public source alone cannot establish eligibility.

[Workers Free](https://developers.cloudflare.com/workers/platform/limits/) has a shared 100k daily request ceiling at midnight UTC, 10 ms CPU and 128 MB per isolate. Use a bundled snapshot and local builds, no paid bindings or fallback. Require isolated capacity, verified terms, route failure closed (1027), no origin bypass or harm to neighbors. Account eligibility and residual capacity unknown. One direct call at the largest load leaves no room for retries.

## Proposed OPS-01 amendment

Start with the [existing test matrix](HOSTING.md) locally after approval. Simulate two instances, exhaustion, errors, rejected requests, retries and rollback. Measure both transfer directions and log counts. Gate remote experiments separately on proof of a provider-enforced cost bound and owner authorization. No production traffic for benchmarks. Keep endpoints off if any condition fails.
