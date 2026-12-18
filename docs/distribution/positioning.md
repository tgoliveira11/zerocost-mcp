# GitHub discovery proposal

ZC-213 · DISC-073 · Editorial draft only · 2026-12-18 UTC

**Overview.** Compare infrastructure options against published free-tier limits and explore what a workload might consume. ZeroCost MCP returns estimates from a versioned reference catalog. It cannot see your account balance or guarantee a zero bill. The hosted service is a release candidate.

**Proposed description.** Compare cloud free tiers and estimate workload quotas with a deterministic MCP server, REST API and local CLI.

Use the [calculator](https://zerocost.tgoliveira11.tech/) as the human homepage. Link the [integration guide](https://github.com/tgoliveira11/zerocost-mcp/blob/v1.9.0-rc.1/docs/USAGE.md) for setup. Reserve the /mcp endpoint for clients.

## Claim and topic audit

The public repository description still refers to a G1 synthetic prototype. Topics were empty and the homepage used the fallback host. The [released README](https://github.com/tgoliveira11/zerocost-mcp/blob/v1.9.0-rc.1/README.md) points to the primary host but puts operational notices before the benefit. Propose the overview first, retaining release, privacy and cost warnings next to setup. No live edits.

| Proposed topic | Evidence in the [release](https://github.com/tgoliveira11/zerocost-mcp/releases/tag/v1.9.0-rc.1) |
| --- | --- |
| mcp-server | [MCP implementation](../../src/mcp.ts) |
| finops | [Quota estimation](../../src/estimates.ts) |
| cloud-architecture | [Stack design](../../src/design.ts) |
| free-tier | [Reference catalog selection](../../src/release.ts) |
| rest-api | [OpenAPI](../../contracts/openapi-v1.json) |

Exclude guaranteed savings, real-time balances, endorsements, universal client support and stable status. Recheck every claim and [canonical link](canonical.md) against the next candidate before owner review. Keep the portfolio separate. Withdraw stale copy instead of redirecting clients.
