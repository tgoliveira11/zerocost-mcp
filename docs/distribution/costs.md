# Who pays for a tool call?

ZC-226 · DISC-086 · Reviewed 2026-12-18 UTC for [v1.9.0-rc.1](https://github.com/tgoliveira11/zerocost-mcp/releases/tag/v1.9.0-rc.1)

The integrating application chooses the model. Its account holder, organization or client vendor may pay for prompts, tool definitions, tool results returned to the model and generated text. Pricing depends on the contract and caching. Check which account is connected. For example, [OpenAI manages ChatGPT and API billing separately](https://help.openai.com/en/articles/9039756-billing-settings-in-chatgpt-vs-platform). A subscription alone does not establish who pays for an integration.

ZeroCost's [tool dispatcher](../../src/discovery.ts) uses deterministic local calculations. It does not purchase inference for you. The operator bears [Vercel compute](https://vercel.com/docs/functions/usage-and-pricing), transfer, telemetry and [Cloudflare coordinator usage](https://developers.cloudflare.com/durable-objects/platform/pricing/). Shared allowances and a delayed pause cannot guarantee zero expense. The infrastructure you eventually provision has its own bill. Running locally avoids the hosted service but does not change the model contract.

## Trace one example

One user prompt asks for a provider list and a quota estimate. With a fresh session, a client might send initialize, initialized notification, tools/list, tools/call for list_providers and tools/call for estimate_quota. That is five application requests in this example, two tool executions and one user prompt. The model may take multiple turns. Negotiation, retries or pagination change the count. Coordinator reservations and optional telemetry are separate infrastructure operations. Estimates use catalog data without live provider lookups. Never infer tokens from HTTP counts.

The [SDK equivalence test](../../test/equivalence.test.ts) measured two or four requests through discovery depending on negotiation, then 18 calls for totals of 20 or 22 on loopback. These counts are observations for that fixture only. Limit discovery repetition, select only necessary tools and use synthetic inputs. Check [privacy](../engineering/ZC-254.md) before forwarding any output to a model.

Reproduce with Node 26.14.0 and the locked SDK 2.5.0 using `node --test test/equivalence.test.ts`. Recorded on 2ad3e41, 2026-12-18 UTC, without hosted traffic.

| SDK negotiation | Requests through discovery | Through all 18 calls |
| --- | ---: | ---: |
| Legacy | 4 | 22 |
| Pinned 2026-07-28 | 2 | 20 |
