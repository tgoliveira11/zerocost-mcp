# Using ZeroCost MCP

[Try the demo](https://zerocost-mcp.vercel.app/) · [OpenAPI](https://zerocost-mcp.vercel.app/openapi.json) · [Local review](engineering/CANDIDATE.md)

## Choose a mode

| Goal | Entry point | Data |
|---|---|---|
| Try a capacity calculation in a browser | Open the demo, edit the numbers and submit | Fictional API plan |
| Connect an assistant without installing the project | Streamable HTTP at `https://zerocost-mcp.vercel.app/mcp` | Synthetic plans and explicit scenario values |
| Query from a script or API client | REST endpoints below or import the OpenAPI document | Same public examples |
| Work offline | Source CLI, compiled CLI or locally installed tarball | Bundled synthetic snapshots |
| Connect a local assistant | MCP over stdio or loopback HTTP | Bundled examples by default for direct node commands |
| Use the owner's private catalog | Checkout npm launchers described below | Latest merged normalized references |
| Inspect selected files or public GitHub repositories | Source or installed CLI | Explicit local inputs or one pinned public commit |
| Integrate the engine into a Node program | Import the source functions from a pinned checkout | In-process, internal API |

**Public inputs are sent to Vercel.** Use made-up scenarios. Never send tokens, private manifests, customer data or sensitive traffic figures. The shared demo needs no account or API key. The platform can process request metadata. Other visitors may exhaust capacity. The demo can be paused. The synthetic demo does not serve the separate reference catalog.

## Start with one calculation

Run in a POSIX shell. Fifty users making two requests each consume 100 daily requests with zero existing usage. The sample quota is 101. Change 50 to 51 to exceed it by one.

```sh
BASE=https://zerocost-mcp.vercel.app
curl -fsS "$BASE/v1/catalog/status"
curl -fsS "$BASE/v1/capacity" -H 'Content-Type: application/json' -d '{
  "users":"50",
  "roles":[{"id":"backend","planId":"synthetic-api","capabilities":["api"],
    "usage":[{"metric":"requests","unit":"count","window":"day",
    "pool":"account-a","base":"0","existing":"0","perUser":"2"}]}]
}'
```

Read result.proofs for each bound. Here capacity is 50 and firstExcess is 51 for this rule. The overall decision remains UNKNOWN at 50 because eligibility is unresolved. A null price or remaining value means insufficient evidence. A negative slack means the assumed limit was exceeded. Use distinct pool IDs for separate resources and the same existing usage for a shared pool.

## Connect an MCP client

In a client that accepts remote servers select Streamable HTTP and paste the full /mcp URL. No bearer token, cookies, SSE subscription or API key is needed. This endpoint accepts protocol POST requests. Opening it as a browser page returns 405. Configuration keys vary by client. For clients using mcpServers and a url field, use this example.

```json
{"mcpServers":{"zerocost":{"url":"https://zerocost-mcp.vercel.app/mcp"}}}
```

Run tools/list, then call get_catalog_status with an empty object. The demo should show synthetic=true and three plans. Try these prompts.

- “Find API plans, then explain why eligibility is unknown.”
- “Compare 50 and 51 users at two requests per day on synthetic-api. Show the first exceeded quota.”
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

For compiled use, run npm run build and replace src/cli.ts with dist/cli.js. To install locally in a disposable directory from a clean reviewed checkout, use the commands below. No package registry publication is required. Installation can contact npm for dependencies. The package includes only synthetic snapshots.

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
node examples/client.mjs https://zerocost-mcp.vercel.app/mcp
```

## All 14 operations

Use the CLI suffix after `node src/cli.ts`. REST POSTs consume the same JSON file contents. For MCP call the named tool with its JSON object. For the GET examples use {}, {"limit":1}, {"plan_id":"synthetic-api"} or the history object with planId set to synthetic-api. The REST changes route requires the ID in the path.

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

For any POST substitute the path and [example file](../examples) in this command. The invented quota example subtracts 80 hours from 100. It makes no claim about the provider's terms.

```sh
curl -fsS "$BASE/v1/quota" -H 'Content-Type: application/json' --data-binary @examples/quota.json
curl -fsS "$BASE/v1/plans?limit=1&capabilities=api"
curl -fsS "$BASE/healthz"
curl -fsS "$BASE/readyz"
```

Keep the same filters, limit and snapshot when sending the next cursor. URL-encode it. Repeat capabilities for a conjunction. Use decimal strings for quantities, whole numbers as strings for users and matching units and periods. Design can return TRUNCATED. Narrow the search when that happens. Deployment plans contain manual steps only. History and impact compare two synthetic versions. A threshold is the first exceeded quota and cannot predict a bill without a tariff.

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
- 404 can mean an unknown plan or stale snapshot pin. Fetch status and repeat discovery. Use the demo IDs for the public service.
- 413 indicates an oversized request or result. Keep JSON below 64 KiB and reduce the page size. Use JSON content type to avoid 415. Check required fields and units on 422.
- 429 indicates a local instance limit of 60 requests per minute. Respect Retry-After. If the public demo is paused or unavailable, use the offline CLI. A local counter cannot cap aggregate cloud usage.
- [The monitor](data/CARD-MONITOR.md) checks source metrics and discovers new offers daily. Proposed changes require owner approval. Use page_size (1 to 50) and cursor with identical scenarios for additional quota pages. License notices are informational.
