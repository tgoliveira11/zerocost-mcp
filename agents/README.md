# Agent registry

G1 used separate Codex sessions coordinated by an orchestrator. Isolate parallel edits in worktrees. Record combined roles and actual execution in the [G1 report](../docs/engineering/G1.md). Agent review order and handoff defined in AGENTS.md.

| Agent | Responsibility |
|---|---|
| [architecture](architecture.md) | Architecture and contracts owner |
| [catalog-monitor](catalog-monitor.md) | [Scheduled discovery and change proposals](../.github/workflows/catalog-monitor.yml). Draft PRs require owner review. The workflow runs separately from this profile. |
| [data](data.md) | Data acquisition and catalog specialist |
| [backend](backend.md) | Domain and interface implementation |
| [engineering](engineering.md) | Clean code and quality architecture |
| [security](security.md) | Independent security and privacy reviewer |
| [qa](qa.md) | Independent verification and release quality |
| [devops](devops.md) | CI, release and runtime operations |
| [finops](finops.md) | Zero-cost and capacity specialist |
| [documentation](documentation.md) | Documentation and developer experience |
| [oss-governance](oss-governance.md) | Open-source governance and license review |
| [independent-review](independent-review.md) | Cross-cutting independent design reviewer |
| [orchestrator](orchestrator.md) | Delivery coordination and gate owner proxy |
| [specification](specification.md) | Requirements and scope owner |
