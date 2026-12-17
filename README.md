# ZeroCost MCP

**Architecture intelligence for zero-dollar infrastructure.**

Status: **G0 approved. Local G1 prototype in review.** Synthetic fixtures only. No public service or approved provider plans.

G1 requires at least **20 distinct providers** with independently approved recurring plans. Follow [source decisions and research](docs/data/G1-SOURCES.md). [Periodic monitoring](agents/catalog-monitor.md) is planned for G5 and remains disabled.

See the [research audit](docs/data/G1-AUDIT.md) and [offline approval procedure](docs/engineering/RELEASE-REVIEW.md).

## Try the local prototype

Use Node 26.14.0, npm 11.21.3 and Python 3.9+ from a Git checkout. Installation uses the npm registry unless the lockfile packages are cached. The tools read only bundled examples.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check
node src/cli.ts get_catalog_status '{}'
node src/cli.ts find_free_services '{"capabilities":["api"],"limit":1}'
node src/cli.ts get_plan '{"plan_id":"synthetic-api"}'
```

For an MCP client using stdio, launch `node` with the absolute path to `src/mcp.ts` as its only argument. Reserve stdout for protocol traffic. No API keys, server URL or cloud account are required. The SDK client tests use two protocol modes. Other clients remain unverified.

The sample catalog has three synthetic plans. A successful query returns `UNKNOWN` for workload eligibility. See [G1 evidence and limitations](docs/engineering/G1.md) and the [source review queue](docs/data/G1-SOURCES.md).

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

## Review and development

[Apache-2.0](LICENSE) covers code. Provider material needs separate permission. See [contribution guidance](CONTRIBUTING.md), [security](SECURITY.md) and [review history](docs/discovery/REVIEW-LOG.md).
