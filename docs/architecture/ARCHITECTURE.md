# Architecture — proposed baseline

## 1. Quality attributes

Determinism, auditable evidence, portability, no uncontrolled spend, bounded runtime, minimal dependencies, no untrusted code execution, predictable schema evolution and accessible documentation. Prefer modular monolith/packages over microservices. Data gathering is offline relative to the serving path. No database, user accounts or LLM required for initial release.

```mermaid
flowchart LR
  C[Agent / MCP client] --> M[HTTP MCP adapter]
  U[CLI / HTTP API] --> A[Application use cases]
  M --> A
  A --> E[Pure domain engine]
  A --> R[Catalog read port]
  R --> S[Immutable snapshot]
  E --> R
  O[Official provider sources] --> I[Isolated collectors in CI]
  I --> N[Normalize and validate]
  N --> D[Candidate diff / quarantine]
  D --> H[Human reviewed PR]
  H --> B[Build and hash snapshot]
  B --> S
```

## 2. Logical modules and dependency rules

| Proposed workspace | Owns | Must not depend on |
|---|---|---|
| `packages/domain` | units, limits, scopes, conditions, decision rules, pure functions | transport, provider SDK, clock/network/filesystem |
| `packages/catalog` | JSON schemas, snapshot loader, indexes, source/plan IDs | web framework |
| `packages/application` | use cases, validation/solver orchestration, ports | concrete hosting adapters |
| `packages/contracts` | external DTOs and error schemas | runtime-specific code |
| `packages/collector` | allowlisted fetch, parsers, candidate extraction, diffs | serving path; arbitrary commands |
| `packages/repo-inspector` | static bounded config parsing | execution of repo code; dependency install |
| `apps/mcp-worker` | Cloudflare handler; caps, origin, rate control | collector |
| `apps/mcp-vercel` | Vercel handler; same application ports | collector |
| `apps/cli` | local stdio MCP/CLI; local snapshots and manifests | hosted services mandatory |
| `apps/api` | REST adapter (may share runtime process) | business rules duplication |
| `apps/docs` | static public documentation | private usage data |

Domain inward dependency only. Inject clock, catalog, fetch and logger where appropriate; no Date.now or randomness in decisions. Each request pins a snapshot and engine version. External contracts validated at adapter boundary; domain values created by validated constructors. TypeScript strict; use standard Web APIs for shared code and Node only for local ingestion/CLI. Package manager and exact supported Node versions to be selected/pinned at G1. No dependencies installed in this discovery repository.

## 3. Runtime interaction

```mermaid
sequenceDiagram
  participant Client
  participant Adapter
  participant UseCase
  participant Engine
  participant Snapshot
  Client->>Adapter: validate_architecture(scenario, stack, snapshot?)
  Adapter->>Adapter: bounds and schema check
  Adapter->>UseCase: normalized request + budget
  UseCase->>Snapshot: resolve immutable version
  Snapshot-->>UseCase: plan rules and evidence
  UseCase->>Engine: evaluate each constraint and shared pool
  Engine-->>UseCase: decisions, slack, unknowns
  UseCase-->>Adapter: sorted report + provenance
  Adapter-->>Client: typed response (no live fetching)
```

## 4. Catalog model and persistence

Use append-only Git history for reviewed sources/rules; build immutable compact JSON snapshots and indexes, with manifest including schema version, catalog version, engine compatibility, source IDs, SHA-256, creation time, approval commit, plan effective/observed timestamps. Atomic deploy from approved commit. Never overwrite prior version identifier. Public historical artifacts stored in release assets or versioned static files with bounded retention; local export supports long-term reproducibility. Snapshot loader checks schema and digest before readiness. On mismatch refuse requests; last-known-good artifact via explicit rollback. See data pipeline and contracts.

## 5. Deployment topology

```mermaid
flowchart TD
  G[GitHub reviewed main] --> CI[Build/test/scan + snapshot]
  CI --> W[Cloudflare Workers Free candidate]
  CI --> V[Vercel Functions alternative]
  CI --> L[CLI / local stdio package]
  CI --> P[Static docs and catalog assets]
  W --> X[Read-only MCP endpoint]
  V --> Y[Read-only MCP endpoint]
```

Stateless Streamable HTTP; no Redis, Durable Objects, session database or provider-specific logic in core. Protocol baseline 2026-07-28 candidate; negotiate/validate per specification and SDK, legacy support only if tested. Use official SDK rather than implementing JSON-RPC manually. REST and MCP use same application functions; transport failures separate from domain results. Static docs/CLI available when hosting is exhausted. Keep expensive solving and repository fetching local if bounded hosted CPU proves insufficient. No unapproved paid fallback.

## 6. Performance and design constraints

Proposed initial caps: body 64 KiB, 20 roles, 100 catalog plans returned in pages of 20, max 10 candidate plans per role, 2,000 explored solver nodes (or lower measured limit), 20 ranked results, 256 KiB response. Enforce limits before expensive parsing/expansion; budget-aware termination returns `TRUNCATED`, never “no feasible stack” on incomplete search. Cloudflare target p95 CPU ≤ 5 ms, p99 ≤ 8 ms, every measured supported invocation <10 ms under spike; evaluate real runtime, not local timings alone. Local CLI may accept higher explicit limits. Measure protocol overhead, worst-case serialization, cold startup and concurrent traffic. Reduce bounds/precompute indexes or restrict hosted operations if thresholds fail; never silently switch to paid compute.

## 7. Failure and migration

No outbound network in normal read path. Invalid inputs -> stable error; unknown rules -> UNKNOWN; stale sources -> flagged; data corruption -> fail readiness; partial solver -> explicit truncation. Adapter outage -> CLI/static snapshot fallback. Version external DTOs; additive changes compatible; breaking change new major API/schema, migration guide, parallel compatibility window if affordable. Snapshot migrations deterministic and tested. Record supported prior protocol/client combinations; do not imply universal compatibility.

See [engine](ENGINE.md), [interfaces](INTERFACES.md), [hosting](HOSTING.md), [threat model](../security/THREAT-MODEL.md) and accepted ADRs.
