# First estimate with the TypeScript MCP SDK

ZC-214 · DISC-074 · Based on v1.9.0-rc.1 · 2026-12-18 UTC

**Try locally first.** Use Node 26.14.0 and a checkout containing the [client proof](clients.md). Follow its cached dependency setup, leave ZEROCOST_CATALOG unset and run `node scripts/client-proof.mjs`. This uses SDK 2.5.0 and the synthetic catalog over stdio and loopback Streamable HTTP. It needs no model, account or hosted call. The prompts below illustrate intent. The harness sends structured arguments directly.

1. Connect and discover 18 tools. Ask “Which tool can estimate a quota using a limit I provide?” Select estimate_quota.
2. Ask “Assume a fictional Render allowance of 100 requests per account per day and usage of 37. What remains and what must I verify?” The harness sends the [exact arguments](clients.md#reproduce-with-no-hosted-service). To repeat just the arithmetic offline from the repository root, use the source CLI.

```sh
node src/cli.ts estimate_quota '{"scenarios":[{"provider":"Render","metric":"requests","scope":"account","unit":"count","window":"day","usage":"37","limit":"100"}]}'
```

3. Read remaining 63 with basis REFERENCE_ONLY and validation required. Overall status is UNKNOWN. An unsupplied balance is null, never zero by assumption. Confirm your actual plan, scope, reset window and usage in the provider dashboard. These inputs establish no entitlement.

**Hosted option.** For an already authorized integration follow [remote client setup](../USAGE.md#connect-an-mcp-client) with Streamable HTTP at https://zerocost.tgoliveira11.tech/mcp. That mode uses public references. Local synthetic output is not a hosted compatibility claim. Check [costs](costs.md) and privacy before use. Never paste credentials, private code or raw bills.

**If blocked.** The harness demonstrates HTTP 429 locally. Stop automatic retries. Wait the full positive Retry-After interval and reassess before at most one manually approved attempt. If guidance is missing, the second attempt fails or the service returns 503, stop and use the local CLI. Do not switch aliases to evade a limit. For 400 or 406 review [protocol negotiation](clients.md). If this walkthrough drifts, withdraw it and return to the [usage guide](../USAGE.md).
