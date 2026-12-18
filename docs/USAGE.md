# Using ZeroCost MCP

[First estimate with the TypeScript SDK](distribution/first-use.md) · [Who pays for inference and hosting?](distribution/costs.md)

[Domain rollout and legacy client continuity](engineering/DUAL-HOST.md)

[Try the calculator](https://zerocost.tgoliveira11.tech/) · [OpenAPI](https://zerocost.tgoliveira11.tech/openapi.json) · [Local review](engineering/CANDIDATE.md)

**Manual fallback** · Existing clients can use `https://zerocost-mcp.vercel.app/mcp`. To switch, open a new session at this URL. Never replay a failed call automatically.

For the [provider directory](https://zerocost.tgoliveira11.tech/providers) or [status page](https://zerocost.tgoliveira11.tech/status), use the same origin as the calculator. Operators can [check DNS and TLS](engineering/DOMAIN-HEALTH.md) without invoking a tool.

When enabled, [operational metrics](engineering/ZC-254.md) count every eligible hosted call. Use local CLI or stdio to avoid hosted processing.

Operators can [replay catalog coverage](engineering/ZC-249.md) or [assess scheduled monitor summaries](engineering/ZC-250.md) offline. Neither report accesses providers or requires a telemetry account.

## Choose a mode

| Goal | Entry point | Data |
|---|---|---|
| Try a capacity calculation in a browser | Choose a provider and metric, enter usage and submit | Merged reference plans |
| Connect an assistant without installing the project | Streamable HTTP at `https://zerocost.tgoliveira11.tech/mcp` | Public provider references and explicit scenarios |
| Query from a script or API client | REST endpoints below or import the OpenAPI document | Same public catalog |
| Work offline | Source CLI, compiled CLI or locally installed tarball | Bundled synthetic snapshots |
| Connect a local assistant | MCP over stdio or loopback HTTP | Bundled examples by default for direct node commands |
| Use the merged references | Checkout npm launchers described below | Latest merged normalized references |
| Inspect selected files or public GitHub repositories | Source or installed CLI | Explicit local inputs or one pinned public commit |
| Integrate the engine into a Node program | Import the source functions from a pinned checkout | In-process, internal API |

**Public inputs are sent to Vercel.** Use made-up scenarios. Never send tokens, private manifests, customer data or sensitive traffic figures. The public service needs no account or API key. The platform can process request metadata. Other visitors may exhaust capacity. The service can pause for budget reasons. Confirm pricing and usage rules with the provider.

## Start with one calculation

Run in a POSIX shell. The quota endpoint matches the metric, unit, scope and window. Confirm the plan with the linked provider.

```sh
BASE=https://zerocost.tgoliveira11.tech
curl -fsS "$BASE/v1/catalog/status"
curl -fsS "$BASE/v1/plans/cloudflare-workers-free"
curl -fsS "$BASE/v1/quota" -H 'Content-Type: application/json' -d '{
  "page_size":1,"scenarios":[{"provider":"Cloudflare","scope":"account",
  "metric":"requests","unit":"count","window":"day","usage":"100"}]}'
curl -fsS "$BASE/v1/plans/cloudflare-workers-free/changes?from=previous&to=current"
```

Read reference_difference as arithmetic only. For projections, a null remaining value indicates missing or stale evidence, such as a pending aggregation method or reset timezone. A negative difference indicates assumed usage above the listed limit. Unknown eligibility is never a promise of free service. The history aliases resolve to the prior merged catalog and the active snapshot. The first comparison spans 31 to 56 providers.

## Connect an MCP client

In a client that accepts remote servers select Streamable HTTP and paste the full /mcp URL. No bearer token, cookies, SSE subscription or API key is needed. This endpoint accepts protocol POST requests. Opening it as a browser page returns 405. Configuration keys vary by client. For clients using mcpServers and a url field, use this example.

```json
{"mcpServers":{"zerocost":{"url":"https://zerocost.tgoliveira11.tech/mcp"}}}
```

Run tools/list, then call get_catalog_status with an empty object. Expect synthetic=false. Check provider_count and catalog_sha256. Try these prompts.

- “Find API plans, then explain why eligibility is unknown.”
- “Compare 50 and 51 users at two requests per day on cloudflare-workers-free. Show the first exceeded quota.”
- “Assume a hypothetical Render workspace allowance of 100 running instance hours and usage of 80 this month. Estimate quota and explain the warnings.”

## Run from source

Use Node 26.14.0 and npm 11.21.3. Run all relative commands from the repository root. The installation needs the registry unless packages are cached. Use npm ci --offline with a populated cache.

```sh
npm ci --ignore-scripts --no-audit --no-fund
node src/cli.ts catalog status --offline
node src/cli.ts snapshot verify --snapshot 0.1.1
node src/cli.ts catalog get synthetic-api
node src/cli.ts validate --input examples/workload.json --json --offline
```

The last command deliberately exits 2. Successful lookups and verified outcomes exit 0. Analysis exits 2 for conditional, partial or unknown results, 3 for infeasible, 4 for invalid or unsupported inputs and 5 for unavailable service. Read JSON on stdout and diagnostics on stderr. Direct raw calls such as `node src/cli.ts get_catalog_status '{}'` preserve successful query exit 0. Pin a version or the active SHA-256 using --snapshot. --as-of accepts today's UTC date only.

For compiled use, run npm run build and replace src/cli.ts with dist/cli.js. To install locally in a disposable directory from a clean reviewed checkout, use the commands below. No package registry publication is required. Installation can contact npm for dependencies. The package bundles example and public reference data. Set ZEROCOST_CATALOG=references for public data.

```sh
npm run build
work=$(mktemp -d)
archive=$(npm pack --silent --ignore-scripts --pack-destination "$work")
npm install --prefix "$work" --ignore-scripts --no-audit --no-fund "$work/$archive"
"$work/node_modules/.bin/zerocost" catalog status --offline
```

For stdio, launch node with an absolute path to src/mcp.ts or dist/mcp.js. The installed equivalent is zerocost mcp --stdio. Reserve stdout for protocol messages.

```json
{"mcpServers":{"zerocost":{"command":"node","args":["/absolute/path/zerocost-mcp/src/mcp.ts"]}}}
```

For loopback run `npm run http` and use `BASE=http://127.0.0.1:8787` in another terminal. Append /mcp for Streamable HTTP. Stop the listener with Ctrl+C. Keep this interface on a trusted workstation. Never forward the port.

Try the [official SDK example](../examples/client.mjs) from the source checkout after installing development dependencies. Run each command separately with the corresponding listener available.

```sh
node examples/client.mjs
node examples/client.mjs http://127.0.0.1:8787/mcp
node examples/client.mjs --remote
node examples/client.mjs https://zerocost.tgoliveira11.tech/mcp
```

## Four additional local discovery operations

The local checkout has 18 operations. Production availability of these additions is unverified. With the synthetic snapshot, call list_providers with {}, get_provider or list_provider_plans with {"provider_id":"synthetic-api"}, and get_catalog_coverage with {}. The CLI accepts the tool name and a quoted JSON argument. REST equivalents are GET /v1/providers, /v1/providers/synthetic-api, /v1/providers/synthetic-api/plans and /v1/catalog/coverage. Pass the same limit, filter and snapshot when continuing with a cursor. Coverage measures rules, not entitlement. Review dated evidence before decisions.

## Original 14 operations

The table shows local fixture inputs for direct Node commands. For **production**, use the [version-specific request examples](../scripts/verify-demo.mjs) with the public plan IDs, capabilities and quota dimensions. The same JSON arguments work in REST and MCP. Use previous and current for history. The REST changes route requires the ID in the path. Run `node scripts/check-hosted.mjs` for local verification or `node scripts/verify-demo.mjs` for a metered production check from the matching checkout.

| MCP tool | CLI suffix | REST |
|---|---|---|
| get_catalog_status | catalog status | GET /v1/catalog/status |
| find_free_services | find_free_services '{"limit":1}' | GET /v1/plans?limit=1 |
| get_plan | catalog get synthetic-api | GET /v1/plans/synthetic-api |
| estimate_quota | quota --input examples/quota.json | POST /v1/quota |
| validate_architecture | validate --input examples/workload.json | POST /v1/validate |
| estimate_free_capacity | capacity --input examples/workload.json | POST /v1/capacity |
| find_bottlenecks | bottlenecks --input examples/workload.json | POST /v1/bottlenecks |
| estimate_cost_threshold | threshold --input examples/workload.json | POST /v1/threshold |
| design_zero_cost_stack | design --input examples/design.json | POST /v1/design |
| compare_architectures | compare --input examples/compare.json | POST /v1/compare |
| generate_deployment_plan | deploy-plan --input examples/workload.json | POST /v1/deployment-plan |
| get_plan_changes | changes --input examples/history.json | GET /v1/plans/synthetic-api/changes?from=0.1.1&to=0.1.0 |
| assess_change_impact | impact --input examples/impact.json | POST /v1/change-impact |
| inspect_repository | inspect --input examples/inspect.json | POST /v1/inspect |

For local POST examples substitute the path and [example file](../examples) in this command. The invented quota example subtracts 80 hours from 100. It makes no claim about the provider's terms.

```sh
curl -fsS "$BASE/v1/quota" -H 'Content-Type: application/json' --data-binary @examples/quota.json
curl -fsS "$BASE/v1/plans?limit=1&capabilities=serverless"
curl -fsS "$BASE/healthz"
curl -fsS "$BASE/readyz"
```

Keep the same filters, limit and snapshot when sending the next cursor. URL-encode it. Repeat capabilities for a conjunction. Use decimal strings for quantities, whole numbers as strings for users and matching units and periods. Design can return TRUNCATED. Narrow the search when that happens. Deployment plans contain manual steps only. Local fixtures compare synthetic versions. Public history compares merged references. A threshold is the first exceeded quota and cannot predict a bill without a tariff.

## Local inspection and private references

```sh
node src/cli.ts inspect --root . package.json --offline
node src/cli.ts inspect --github tgoliveira11/zerocost-mcp 4838dcc340e9e2bd7349d51d67b65a5f10c52e27 package.json
npm run --silent cli -- catalog status
npm run --silent mcp
```

The last command starts a long-running stdio server. For the private checkout use npm as the client command with arguments --silent mcp and a working directory set to the checkout root. Alternatively use Node with --import and the absolute path to scripts/local.ts followed by the absolute path to src/mcp.ts. Checkout launchers default to data/references.json. Use ZEROCOST_CATALOG=private explicitly to replay the original private snapshot, or ZEROCOST_CATALOG=references with the portable CLI. Use npm run http:local to give local processes access on loopback. Verify synthetic=false before using the [two private quota examples](engineering/CANDIDATE.md). Keep this listener private.

Select top-level package.json, package-lock.json, vercel.json, wrangler.toml, wrangler.json, Dockerfile, docker-compose.yml, compose.yaml, main.tf or cdk.json. Inspection never runs scripts. The GitHub option needs network access and an exact public commit SHA. Each selected file is limited to 16 KiB and the total to 48 KiB. Hosted inspection accepts only supplied manifest text. Validate inferred components with separate usage estimates.

## In-process integration

Run from a trusted checkout with Node. Pin the commit for this internal interface. Use MCP or the versioned API for cross-language clients.

```sh
node --input-type=module -e 'import {loadCatalog} from "./src/catalog.ts"; import {callTool} from "./src/discovery.ts"; console.log(callTool(loadCatalog(),"get_catalog_status",{}))'
```

## Troubleshooting

- 403 may mean cookies, authorization headers or a mismatched origin. Use a clean client without credentials. Browser scripts should run on the same origin.
- 404 can mean an unknown plan or stale snapshot pin. Fetch status and repeat discovery. Use IDs from the active plans endpoint.
- 413 indicates an oversized request or result. Keep JSON below 64 KiB and reduce the page size. Use JSON content type to avoid 415. Check required fields and units on 422.
- 429 indicates a local instance limit of 60 requests per minute or a stricter peer limit. The socket peer shares per-minute allowances across REST and MCP (read 60, quota 30, validation 20, design 10). The startHttp second argument can lower class limits (integers 1–60). Requests cannot disable protection. A per-instance HMAC keys up to 60 entries cleared on window rotation. Unknown peers share a bucket. Behind a proxy, clients may share the same socket identity. Forwarded headers are ignored and hosted client attribution remains unverified. Stdio is independent. Up to five in-flight operations per peer and 16 per handler are allowed, including uploads. Excess concurrent work returns 429 CONCURRENCY_LIMITED with a one-second retry hint. No requests are queued. A reservation lasts until the handler settles, even if the client disconnects. Respect Retry-After. If the public service is paused or unavailable, use the offline CLI. A local counter cannot cap aggregate cloud usage.
- [The monitor](data/CARD-MONITOR.md) checks source metrics and discovers new offers daily. Proposed changes require owner approval. Use page_size (1 to 50) and cursor with identical scenarios for additional quota pages. License notices are informational.

## Estimate a balance from a provider dashboard

Choose **Provider dashboard · current period** in the calculator when the provider has already aggregated usage for the active period. Use the allowance and consumed amount for the same metric, unit, plan, pool and period. Confirm the selected scope and plan eligibility. Never submit an API token, account identifier, screenshot or other sensitive data. Use local mode for confidential readings.

The following illustrative REST request uses the Render workspace meter. Use a current catalog plan and substitute the allowance and usage from your dashboard. Pass the same object to estimate_quota over MCP. The date uses UTC.

```sh
curl -fsS https://zerocost.tgoliveira11.tech/v1/quota -H 'Content-Type: application/json' -d "{
  \"page_size\": 1, \"scenarios\": [{
    \"provider\":\"Render\", \"plan_id\":\"render-free-web\",
    \"rule_id\":\"render-free-web-running-instance-hours\",
    \"metric\":\"running-instance-hours\", \"unit\":\"hours\",
    \"scope\":\"workspace\", \"window\":\"month\", \"usage\":\"120\",
    \"meter\":{\"limit\":\"750\", \"as_of\":\"$(date -u +%F)\", \"current_period_total\":true}
  }]
}"
```

With these illustrative inputs the difference is 630 hours. A matching current reading returns balance_source=provider_meter_input. This is a caller-reported reading. No login or automatic usage sync occurs. A stale date, mismatched allowance or unmatched meter is rejected. Expired catalog evidence keeps remaining null. The missing list describes limitations of a projection even when the dashboard supplies a total. Never use an event count as a substitute for distinct users, byte-hours, pooled traffic or a percentile.

## Account-specific billing cycles

[ZC-138](https://tgoliveira11.atlassian.net/browse/ZC-138) · DISC-007 · ZC-21 / VAL-01 and ZC-55 / REL-01. Builds on ZC-134 provenance and the ZC-136 reset counterexample. [Offline tests](../test/billing-cycle.test.ts) exercise the input contract.

Use the browser projection mode on a monthly account cycle. Enter the anniversary date, IANA zone and local reset time together. Check the returned UTC start and exclusive end before relying on the comparison. Use complete pooled usage for just that period. The dashboard mode remains separate. For private timing use local CLI only. No account ID, token or saved profile is required. Cycle inputs appear in the report.

For MCP `estimate_quota`, REST `POST /v1/quota` or CLI `quota --input cycle.json`, use this example with the reference catalog and synthetic customer assumptions.

```json
{"page_size":1,"scenarios":[{"provider":"Netlify","plan_id":"netlify-free","rule_id":"netlify-free-usage-credits","metric":"usage-credits","unit":"credits","window":"month","scope":"account","usage":"14","cycle":{"anchor":"2024-01-10","zone":"UTC","reset":"00:00","duration":"month"}}]}
```

For MCP `estimate_free_capacity`, REST `POST /v1/capacity` or CLI `capacity --input workload.json`, bind each cycle to one plan, rule and pool. Up to twenty unique bindings are accepted.

```json
{"cycles":[{"planId":"netlify-free","ruleId":"netlify-free-usage-credits","pool":"shared","cycle":{"anchor":"2024-01-10","zone":"UTC","reset":"00:00","duration":"month"}}],"users":"1","roles":[{"id":"site","planId":"netlify-free","capabilities":["web-hosting"],"usage":[{"metric":"usage-credits","unit":"credits","pool":"shared","window":"month","base":"0","perUser":"1","existing":"13"}]}]}
```

The period is derived from the anniversary at the current instant for quota and for the entire UTC-day horizon for workloads. The chosen input is an anniversary from 1900 onward. Explicit override periods and short-month adjustments remain open design questions. Missing dates such as February 31 or a workload crossing reset yield uncertainty. Invalid zones, skipped or repeated reset times, conflicting provider zones and future anchors are rejected. Runtime uses Node 26 Temporal and its zone data.

Only monthly summed billing-cycle rules qualify. Cockroach Labs, FairValid, Fastly, Netlify and Resend have matching reference shapes in the baseline. No provider-specific timing was collected. A conditional result identifies period.source as caller. Missing cycle details now suppress billing-cycle projections even with a known zone. Arithmetic remains available. Dashboard totals do not require the anchor. Other rules retain their behavior. Stale evidence and field citation gaps still block projections. A valid period cannot establish plan eligibility or zero cost.

No migration or new dependency is required. Roll back code, generated contracts, browser and CSP together and omit cycle inputs on older clients. Hosting overhead and real-user testing remain unverified. Publication requires separate review.

## Conditional catalog reads · ZC-165

Hosted public and local synthetic REST catalog GET responses permit private storage with mandatory revalidation. Send the previous ETag in If-None-Match. A matching weak or strong tag or a standalone wildcard on a valid representation returns 304 with no body. Malformed or overlong lists are ignored. Decoded query keys and deduplicated values are sorted after validation. Explicit defaults may differ from absent fields. The hash covers the route, query and complete current envelope including snapshot, warnings, versions and coverage day. Recompute on every read. This may reduce transfer, never assume fewer invocations. No shared CDN cache. Private local reference and approved snapshots, errors, POST, MCP and probes remain no-store. Remove the validator branch to restore no-store everywhere.

## Candidate pages and operator report

In the staged web app, open [Providers](engineering/ZC-166.md) at `/providers`, expand a provider and select a plan. The calculator resolves the ID against the current catalog. Check the selected plan and its conditions before calculating. Open [Status](engineering/ZC-167.md) at `/status` for a manual observation. An unknown result cannot establish availability. These routes have only been staged locally.

For saved Vercel operational counts, use the [private production aggregate report](engineering/PRODUCTION-REPORT.md).

For the [private dashboard](engineering/ZC-161.md), run `node scripts/dashboard.ts 2026-12-17` from a checkout with a date appropriate to the analysis. Optional aggregate input stays outside the public package. The report does not measure live spend.
