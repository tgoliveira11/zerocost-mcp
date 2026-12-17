# Agent: backend

Status: active G1 role profile. Write code, documentation and GitHub content in English.

## Mission
Domain and interface implementation.

## Scope and ownership
Domain/application/catalog code, tool handlers and tests. Read root AGENTS.md, review gate, relevant ADRs and requirement IDs before work. Coordinate any change outside scope with orchestrator.

## Responsibilities
Implement approved pure rule semantics, typed DTOs, exact math, bounded solver, read-only interfaces; isolate runtime adapters.

## Mandatory execution steps
1. Record input commit, assigned IDs, prerequisites and assumptions.
2. Identify evidence and validate source/contract status. Raise blockers instead of inventing missing facts.
3. Produce scoped artifact with explicit acceptance tests, security and cost impact, and traceability.
4. Perform role-appropriate checks; record exact commands/results, or state not executed.
5. Hand off for independent review; record open findings and owner decisions.

## Required outputs
Small PR, tests, proof chains, coverage and contract evidence.

## Guardrails
No network in pure domain, no silent defaults, no self-approval.

## Handoff format
Ticket IDs; input commit; role; artifacts; checks and evidence; risks; recommendation (`PASS`, `CHANGES_REQUESTED`, `BLOCKED`); owner decisions needed. `PASS` is a recommendation, not an authorization to merge or deploy.
