# Hosting assessment — 2026-12-16

The [G7 synthetic demo](../engineering/DEMO.md) supersedes earlier deployment status below. Stable release remains on hold.

Status: proposed, not an account inspection or a benchmark. The objective is **zero incremental recurring cost** with fail-closed service, not unlimited uptime or free commercial hosting by assertion. Keep costs explicit; no automatic paid upgrade, external paid APIs or paid add-ons.

| Dimension | Vercel Hobby | Cloudflare Workers Free |
|---|---|---|
| Remote MCP | Official deployment guide; mcp-handler v2 Streamable HTTP | Official stateless SDK v2 handler and workers.dev URL |
| Eligibility | Personal/noncommercial only under Hobby terms; public OSS not automatically eligible for commercial use | Free Workers tier; applicable terms/AUP and account eligibility require G0 verification; do not assume unlimited commercial rights |
| Capacity | Metered function CPU/memory/invocations and other shared plan limits; inspect current account and docs before deployment | 100,000 requests/day shared account; 10 ms CPU/invocation; 128 MB memory; quota resets midnight UTC |
| Complexity | Existing environment, Node compatibility; easier for heavier computation subject to quotas | Tight CPU requires real-runtime benchmarks, precomputed indexes, bounded solver |
| Schedule | Do not rely on host cron | Do not rely on Workers Cron for collection (CPU constraints) |
| Cost control | Stay on Hobby only if eligible; Pro is not zero total cost; existing Pro incremental scenario separately modeled with cap | Remain on Free; fail closed on exhaustion; no paid fallback; verify actual account plan and product bindings |
| Data | Static immutable snapshot, no database | Same; bundle or static assets, no KV/D1/R2/DO required |
| Deployment | Adapter + Next.js/Node route or minimal server function; validate package/runtime | Worker + official stateless handler, no durable session |
| Recommendation | Great developer preview if noncommercial; alternative if CPU/terms require | Preferred public candidate if terms and benchmarks pass |

## Spike (G1, after owner approval)

Implement only thin adapter and synthetic catalog/engine fixtures. Same dependency lock, same protocol, same payloads on both. Test actual free accounts with no paid activation. Use representative small, 10-provider and synthetic 100-plan cases, malformed 64 KiB payload, high fan-out, max response, cold/warm and concurrency; collect CPU, duration, startup, memory/error rate, invocations per complete MCP interaction, transferred bytes and quota consumption. Test protocol compatibility with supported client versions (Claude Code, Cursor, Codex where installed), tool listing/call, errors and stateless behavior. Measure p50/p95/p99; 1,000 bounded requests per provider spread over approved window, not abusive load. Use local tests for adversarial/high-volume scenarios. Cloudflare targets p95 ≤5 ms, p99 ≤8 ms and no sampled invocation ≥10 ms, including serialization; reject or reduce workload if not met. Vercel targets: p95 latency ≤500 ms warm under test and no timeout; actual budget projection based on dashboard CPU, memory, invocations, transfer and current account consumption. Both: no paid resource, no secrets in logs, same deterministic result, documented quotas and shutdown switch.

## Cost model and degradation

Daily Worker requests = client interactions × HTTP requests per interaction (including initialization/discovery if applicable) + health checks + retries + API/docs traffic if same pool. Example: 10,000 interactions/day × 3 requests = 30,000/day, excluding overhead; not 30,000 tool calls guaranteed. Shared account existing usage and peak/day headroom mandatory. Internal warning at 60%, review at 80%, disable expensive public tools or endpoint before 90% where enforcement available; do not promise application counters can enforce provider-wide caps. A free provider cap may reject traffic itself; use fail-closed route, documented offline fallback. Never add billing details or switch plans without owner authorization. Vercel entitlement and spend caps must be verified in dashboard; if existing Pro, explicitly distinguish sunk subscription from incremental cost and confirm overage controls, not zero total cost. If neither host meets cost and capability constraints, distribute local CLI/stdio and static catalog; no public expensive computation until a compliant option is approved.

## Official references consulted

- Vercel Hobby: https://vercel.com/docs/plans/hobby
- Vercel fair use: https://vercel.com/docs/limits/fair-use-guidelines
- Vercel terms: https://vercel.com/legal/terms
- Vercel MCP deployment: https://vercel.com/docs/mcp/deploy-mcp-servers-to-vercel
- Vercel MCP SDK changelog: https://vercel.com/changelog/latest-mcp-spec-now-supported-in-mcp-handler
- Cloudflare limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare remote server: https://developers.cloudflare.com/agents/model-context-protocol/guides/remote-mcp-server/
- GitHub Actions billing: https://docs.github.com/en/billing/concepts/product-billing/github-actions
- GitHub scheduled workflows: https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
- MCP revision: https://blog.modelcontextprotocol.io/posts/2026-07-28/

Recheck sources at every hosting release. No provider account was connected or modified; no deployment made.
