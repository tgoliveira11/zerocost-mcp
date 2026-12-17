# ZeroCost MCP

**Architecture intelligence for zero-dollar infrastructure.**

Status: **G0 approved. Local G1 prototype in review.** Synthetic fixtures only. No public service or approved provider plans.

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
