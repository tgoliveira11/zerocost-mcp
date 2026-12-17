# MCP, CLI and HTTP contracts — draft

Transport baseline candidate: MCP revision 2026-07-28 using official SDK v2 and Streamable HTTP; compatibility adapter for 2025-11-25 considered only after matrix tests. Read-only tools, no sampling/elicitation needed, no user credentials, no mutations. Resources may expose snapshot manifest and provider source records, with pagination and bounded sizes. Use declared input and output schemas and structured results; render a concise human summary without replacing the structured report. Transport handles protocol errors; application result represents valid but infeasible/unknown scenario. Origin/Host validation, content type, header and protocol validation follow the selected revision; no untested hand-written negotiation. Use stable tool names.

| Tool | Introduced | Required input | Output |
|---|---|---|---|
| `find_free_services` | 0.1 | capabilities, filters, optional snapshot/cursor | plan summaries, eligibility/unknown, evidence, next cursor |
| `get_plan` | 0.1 | plan_id, optional snapshot | rule records, sources, scope, dates |
| `get_catalog_status` | 0.1 | optional snapshot | plan_count and provider_count, with catalog version and digest in the envelope |
| `estimate_quota` | 0.1 | optional scenarios, one per provider | exact remaining allowance, provenance, validation warning and unknowns |
| `validate_architecture` | 0.2 | scenario, stack | decision, constraints, evidence, missing inputs |
| `estimate_free_capacity` | 0.2 | scenario, stack, varied metric | bounds, binding constraints, assumptions |
| `find_bottlenecks` | 0.2 | scenario, stack | ordered blockers/slack and evidence |
| `estimate_cost_threshold` | 0.2 | scenario, stack, varied metric | threshold, possible overage vs stop, known/unknown cost |
| `design_zero_cost_stack` | 0.3 | role requirements, scenario | bounded candidate stacks, coverage/truncation |
| `compare_architectures` | 0.4 | scenario, 2–10 stacks | consistent comparison with explicit ranking criteria |
| `generate_deployment_plan` | 0.4 | selected stack, normalized scenario, trusted current time, engine and pinned snapshot. Recompute locally. Historical replay cannot authorize a current plan | dependency DAG, manual steps, verification and rollback |
| `get_plan_changes` | 0.5 | plan_id, from/to version or date | semantic rule diffs, effective/observed dates |
| `assess_change_impact` | 0.5 | scenario, stack, from/to snapshot | before/after reports and affected constraints |
| `inspect_repository` | 0.6 | bounded manifest only when hosted, optional pinned reference locally | extracted components, path evidence, unknowns; remote restricted |

At v0.1 deliver catalog via local CLI/stdio MCP prototype, not a public production endpoint; v1.0 public remote MCP/API stable release. Intermediate preview tools may be available locally. Tool result envelope: `schema_version`, `engine_version`, `catalog_version`, `catalog_sha256`, `as_of`, `status`, `assumptions`, `unknowns`, `findings`, `sources`, `warnings`, `result`, `truncated`; typed per-tool data is to be finalized at the release contract gate. Generic base schema and synthetic fixture in `contracts/` are proposed, not a complete implemented OpenAPI or MCP schema set. Each release must add strict schemas for its tool-specific fields, including enums, bounds, units, defaults and examples before implementation.

Statuses: `VERIFIED_WITHIN_LIMITS`, `CONDITIONAL`, `UNKNOWN`, `EXCEEDS_LIMIT`, `INCOMPATIBLE`, `TRUNCATED`; `INVALID_INPUT`, `SNAPSHOT_NOT_FOUND`, `UNSUPPORTED`, `RATE_LIMITED`, `SERVICE_UNAVAILABLE`, `INTERNAL_ERROR` as error codes. Application result may include both failures and unknowns. Input errors never reported as a feasible decision. Catalog queries use explicit evidence completeness independent of workload decisions.

REST v1: `GET /v1/catalog/status`, `GET /v1/plans`, `GET /v1/plans/{id}`, `GET /v1/plans/{id}/changes`, `POST /v1/validate`, `/v1/capacity`, `/v1/bottlenecks`, `/v1/threshold`, `/v1/design`, `/v1/compare`, `/v1/deployment-plan`, `/v1/change-impact`, `/v1/inspect` (only bounded manifest on hosted service); `GET /healthz`, `/readyz`. Consistent status: 400 malformed, 413 oversized, 404 unknown plan/snapshot, 422 unsupported semantic input, 429 throttled, 503 unavailable; valid negative/unknown decisions return 200. Content type JSON, bounded cursor tied to snapshot; no caching across mismatched inputs. Versioned OpenAPI and contract tests required v1.0.

CLI planned: `zerocost catalog status|list|get`, `validate --input file.json --snapshot version`, `design`, `compare`, `changes`, `inspect --repo path --ref sha`, `mcp --stdio`, `snapshot verify`; `--json`, `--offline`, `--as-of`. Exit codes 0 verified/successful query, 2 conditional/unknown/truncated, 3 known infeasible, 4 invalid/unsupported, 5 unavailable/internal. No secret reading or outbound connections in offline mode. JSON stdout; diagnostics stderr; no arbitrary shell commands. Local npm/package name availability must be checked; names above are tentative.

## Implemented G1 subset

The [quickstart](../../README.md) uses one tool name and a JSON object. Three discovery tools and a reference calculator are available. Read [input definitions](../../src/discovery.ts) and [MCP outputs](../../src/mcp.ts). The strict G1 envelope contains schema and engine versions, catalog version and digest, synthetic flag, UNKNOWN status, warnings and result. The broader release envelope above is future work. Successful discovery exits 0, bad CLI arguments exit 4 and unavailable snapshots exit 5.

Every input can include the 64-character lowercase SHA-256 snapshot pin. A mismatch fails. List filters use all requested capabilities, exact region and optional exact boolean flags for commercial permission, card requirement, trial-only status and overage billing. Unknown values match neither true nor false. Pagination defaults to 10, maximum 50. Repeat the same filters and limit with the returned cursor. Get-plan requires plan_id. The status tool returns plan_count and provider_count. For reviewed data the latter counts independent organizations. Region markers never match a geographic filter. No tool accepts a file, URL or reviewer decision.

CLI input and SDK read buffer are bounded at 64 KiB. On oversized frames the SDK closes the transport. Start a fresh local process. A report above 64 KiB is rejected. On RESPONSE_TOO_LARGE restart pagination with a smaller limit and the same snapshot. Discard cursors from the larger limit. The MCP result body including its text copy also has a 192 KiB limit. These are local limits. Never expose the process over HTTP.

### Reference calculations

Owner amendment to G1-D05. Every provider in the source queue participates in `estimate_quota`, including Netlify, Render, Upstash and Oracle Cloud. Each scenario has provider, metric, unit, scope, window and total usage as a decimal string. Use one comparable inclusive maximum per provider per request. Supply either a decimal limit or the exact plan_id and rule_id of a current reviewed rule. Missing values and mismatched dimensions return UNKNOWN with null remaining. No provider is silently deleted. An explicit zero is valid.

- REFERENCE_ONLY identifies a caller-supplied limit. The linked site is a validation destination, not evidence that it supplied the number. Never promote the input or turn it into a verified feasibility claim.
- REVIEWED_LIMIT requires a matched rule in a pinned, admitted snapshot. Usage still needs validation. No conversion, pooling or automatic pricing inference is performed.
- Pending aggregation or explicit unknown reset time returns a reviewed limit with null remaining and a warning. Otherwise remaining equals limit minus usage in identical units. Negative means over the assumed limit. Every row flags validation_required. Keep results separate by provider. Never total unrelated units, assume a missing price is zero or turn unused capacity into an invoice prediction.

Reference calculations do not grant extraction rights or change the twenty-provider release gate. The CLI and MCP do not read private research files. Inputs are processed in memory. Do not place secrets in arguments. Future architecture comparisons must carry reference warnings through dependent results.

## Local validation, design and comparison

For the exact inputs and output fields use the typed [registry](../../src/tools.ts). The four validation tools return the complete proof, threshold and capacity envelope. Scenario quantities are decimal strings. Users are whole counts. Do not sum overlapping account scopes manually. The local examples use fictional plans and never certify commercial eligibility.

| Operation | Example file | Interpretation |
|---|---|---|
| validate_architecture | [Workload](../../examples/workload.json) | Fixed usage plus per-user consumption, with prior usage counted once per pool |
| design_zero_cost_stack | [Design](../../examples/design.json) | A complete search is distinct from a limited display of ranked results |
| compare_architectures | [Comparison](../../examples/compare.json) | Same roles and snapshot for both alternatives. The unsupported alternative illustrates a capability rejection. |
| generate_deployment_plan | [Workload](../../examples/workload.json) | Manual instructions only, no changes applied |

Connections in design and comparison run from the calling client to its server. For a deployment dependency graph, reverse the connection so the dependency appears before its consumer. Confirm integration support and credentials outside the tool. Never submit credentials in workload JSON.
