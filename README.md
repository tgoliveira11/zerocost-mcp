# ZeroCost MCP

[Shared daily operation limits](docs/engineering/OPERATIONS.md) · Hosted REST and MCP also share [minute limits by client address](docs/engineering/ZC-151-hosted.md). Cloudflare receives short-lived pseudonyms when enabled.

[Distributed financial controls and activation prerequisites](docs/engineering/FLEET.md) · Inactive by default.

**Hosted privacy** · [Vercel counts every eligible hosted call when enabled, data fields and local alternatives](docs/engineering/ZC-254.md).

See the [candidate directory, status page and offline dashboard](docs/USAGE.md#candidate-pages-and-operator-report) for their availability and limits.

The owner selected local CLI and stdio MCP for 1.0.0 under ZC-19. The remote benchmark exception applies only to that local scope. Stable release remains on hold. See [delivery boundaries and open gates](planning/ZC-132.md).

**Architecture intelligence for zero-dollar infrastructure.**

[Project overview](https://zerocost.tgoliveira11.tech/about) · [Open the provider calculator](https://zerocost.tgoliveira11.tech/) · [Usage and examples](docs/USAGE.md) · [REST contract](https://zerocost.tgoliveira11.tech/openapi.json)

**Production MCP** · Connect a Streamable HTTP client to `https://zerocost.tgoliveira11.tech/mcp`. The browser, REST and MCP read the reference snapshot packaged with the deployed release. Check [live coverage](https://zerocost.tgoliveira11.tech/v1/catalog/status) and the snapshot digest before comparing results. The initial rollout covers 56 providers and 58 counters. Provider limits are estimates. Confirm terms and pricing before relying on them. Private evidence stays local. [Deployment procedure](docs/engineering/DEMO.md).

Directory listings · [Official MCP Registry](https://registry.modelcontextprotocol.io/?q=io.github.tgoliveira11%2Fzerocost-mcp) · [Glama](https://glama.ai/mcp/servers/tgoliveira11/zerocost-mcp)

**Manual fallback** · Existing clients can use `https://zerocost-mcp.vercel.app/mcp`. To switch, open a new session at this URL. Never replay a failed call automatically.

Stable release requires at least **20 distinct organizations** with independently approved recurring plans. Follow [source decisions and research](docs/data/G1-SOURCES.md). [Daily automated discovery](docs/data/CARD-MONITOR.md) and source checks propose reference updates by PR. Only the owner decides on integration. See [scaling thresholds](docs/architecture/CATALOG-SCALE.md). See [contribution rules](CONTRIBUTING.md) and the [Apache-2.0 code license](LICENSE).

See the [research audit](docs/data/G1-AUDIT.md) and [offline approval procedure](docs/engineering/RELEASE-REVIEW.md).

See [owner-local release handover](docs/engineering/RELEASE-HANDOVER.md) and [manual GitHub Releases and release-only Vercel delivery](docs/engineering/PUBLISHING.md). See the [changelog](CHANGELOG.md) for implemented changes and [provider correspondence](docs/data/OWNER-OUTREACH.md) for deferred owner actions.

- [G1 · Local discovery and reference estimates](docs/engineering/G1.md)

- [G2 · Deterministic workload validation](docs/engineering/G2.md)

- [G3 · Bounded architecture design](docs/engineering/G3.md)

- [G4 · Architecture comparison and manual migration](docs/engineering/G4.md)

- [G5 · Offline catalog monitoring and impact analysis](docs/engineering/G5.md)

- [G6 · Static repository inspection](docs/engineering/G6.md)

- [G7 · Release candidate for owner review](docs/engineering/G7.md)

## Reference calculations

Compare projected workloads or enter current-period totals from a provider dashboard. Read the [meter instructions](docs/USAGE.md#estimate-a-balance-from-a-provider-dashboard) and [quota evidence](docs/data/CARD-MONITOR.md#quota-evidence).

Use `npm run --silent cli -- catalog status` or `npm run --silent mcp` for the latest merged references. Use `npm run http:local` on a trusted machine. The explicit ZEROCOST_CATALOG=references setting also selects them in the compiled CLI. The synthetic examples below use direct node commands. Reference values always carry uncertainty. Source licensing is informational. The app does not grant rights to provider materials.

## Try the local prototype

Follow the [release candidate walkthrough](docs/engineering/CANDIDATE.md) for the offline package, CLI exit codes, local HTTP, MCP clients and publication holds. The [versioned OpenAPI contract](contracts/openapi-v1.json) covers 18 local operations and two probes. See [provider discovery](docs/engineering/ZC-163.md), [coverage](docs/engineering/ZC-164.md), [optional instrumentation](docs/engineering/ZC-157.md) and [quality definitions](docs/engineering/ZC-158.md). Hosted availability requires a separately verified release.

Use Node 26.14.0, npm 11.21.3 and Python 3.9+ from a Git checkout. Installation uses the npm registry unless the lockfile packages are cached. Discovery uses bundled examples. The quota calculator also accepts explicit scenario inputs.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check
node src/cli.ts get_catalog_status '{}'
node src/cli.ts find_free_services '{"capabilities":["api"],"limit":1}'
node src/cli.ts get_plan '{"plan_id":"synthetic-api"}'
```

For an MCP client using stdio, launch `node` with the absolute path to `src/mcp.ts` as its only argument. Reserve stdout for protocol traffic. No API keys, server URL or cloud account are required. The SDK client tests use two protocol modes. Other clients remain unverified.

The sample catalog has three synthetic plans. A successful query returns `UNKNOWN` for workload eligibility. See [G1 evidence and limitations](docs/engineering/G1.md) and the [source review queue](docs/data/G1-SOURCES.md).

## Compare reference limits locally

A reviewed rule with an unresolved formula or reset time returns its limit and a null remaining balance. Only concrete regions can match geographic filters.

Run `node src/cli.ts estimate_quota '{}'` to list every provider with links for validation. The following **invented arithmetic example** uses a hypothetical limit and usage. It makes no claim about Render pricing.

```sh
node src/cli.ts estimate_quota '{"scenarios":[{"provider":"Render","metric":"running-instance-hours","unit":"hours","scope":"workspace","window":"month","usage":"80","limit":"100"}]}'
```

The example leaves 20 hours under the assumed limit. Supplied values always carry a reference warning. Read the [calculator contract](docs/architecture/INTERFACES.md) before interpreting results.

## Start here

1. [Review guide](docs/discovery/REVIEW-GATE.md) — approval questions and blockers.
2. [Product specification](docs/product/SPECIFICATION.md) — problem, scope, policies, personas, workflows.
3. [Architecture](docs/architecture/ARCHITECTURE.md) — components, boundaries, diagrams and portability.
4. [Data strategy](docs/data/DATA-PIPELINE.md) — official sources, extraction, change detection and human review.
5. [Hosting evaluation](docs/architecture/HOSTING.md) — Vercel versus Cloudflare, spike criteria.
6. [Roadmap](planning/ROADMAP.md), [backlog](planning/BACKLOG.md), [traceability](planning/TRACEABILITY.csv) — v0.1–v1.0.
7. [MCP and API contracts](docs/architecture/INTERFACES.md) and [engine semantics](docs/architecture/ENGINE.md).
8. [Agent operating instructions](AGENTS.md), [agent registry](agents/README.md), [engineering](docs/engineering/STANDARDS.md), [testing](docs/engineering/TEST-STRATEGY.md), [security](docs/security/THREAT-MODEL.md), [operations](docs/operations/RUNBOOK.md).

## Intended deliverables

- Evidence-backed free tier catalog, with geographic, commercial and billing restrictions.
- Deterministic usage/constraint validation, architecture design and comparison.
- Change history with impact analysis; read-only repository configuration inspection.
- CLI, remote MCP, HTTP API and public documentation.

No server-side LLM, paid data source, customer credentials, automatic provisioning or billing changes. Core functionality runs offline against a versioned catalog. A public instance may refuse traffic or degrade gracefully rather than incur costs.

[Cloud cost consulting with Thiago Goulart de Oliveira](https://www.tgoliveira11.tech/consulting/cloud-cost-optimization)

## Review and development

[Apache-2.0](LICENSE) covers code. Provider material needs separate permission. See [contribution guidance](CONTRIBUTING.md), [security](SECURITY.md) and [review history](docs/discovery/REVIEW-LOG.md).
