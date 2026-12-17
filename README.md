# ZeroCost MCP

**Architecture intelligence for zero-dollar infrastructure.**

Status: **Discovery / DRAFT — owner approval required.** No production service, verified provider catalog, or implemented MCP server yet. This repository proposes a deterministic, evidence-backed engine that can evaluate, design and compare application stacks against recurring infrastructure budget constraints. It must not promise that an architecture will always be free.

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

All decisions are proposed, not accepted. Approve G0 before implementing. Contributions require traceable requirements, tests and independent review. See [CONTRIBUTING](CONTRIBUTING.md) and [SECURITY](SECURITY.md). The proposed license is Apache-2.0; the owner should approve it before public release. Synthetic examples are not statements about real providers.

**Licensing pending.** [Draft terms](docs/adr/Apache-2.0.DRAFT.txt) await owner approval. No license is granted by this draft.

## G0 follow-up

See the [review log](docs/discovery/REVIEW-LOG.md), [traceability overlay](planning/G0-TRACE.md) and [updated hosting model](docs/architecture/HOSTING-G0.md). Public deployment remains blocked.
