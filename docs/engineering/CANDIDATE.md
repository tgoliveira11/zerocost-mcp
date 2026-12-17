# Local candidate review · 1.0.0-rc.2

The [G7 synthetic demo](DEMO.md) supersedes earlier deployment status below. Stable release remains on hold.

The owner can review the complete local query path without a cloud account. Keep the npm package private. The repository has no enabled deployment or collection job.

## Owner-approved local evaluation

On 2026-12-17 the owner authorized functional evaluation and local admission. The owner checkout loads the private 2026.12.17 snapshot with 31 provider names and 33 reference rules. The source review date is 2026-12-23. Rights remain pending. No entry counts toward the published catalog. Confirm the source, quota dimensions and eligibility before use.

```sh
npm run --silent cli -- catalog status
npm run --silent cli -- catalog list
npm run --silent cli -- quota --input private-evidence/sample-0.json --offline
npm run --silent cli -- quota --input private-evidence/sample-1.json --offline
```

The two ignored sample files use one hypothetical unit per rule. The second covers the two additional rules. Exit 2 signals uncertainty. For stdio use npm run --silent mcp in the owner checkout. Use npm run http:local only on a trusted single-user computer. This explicitly exposes the same data to local processes. The regular HTTP launcher, direct node invocations and packaged binaries retain synthetic defaults. Use --snapshot 0.1.1 for the synthetic CLI change and impact examples. There is no independently observed earlier generation of the real catalog.

The checkout launcher checks private-evidence/local-catalog.json against local-catalog.sha256 in the same ignored directory and rejects incomplete pairs. The digest detects accidental drift. It cannot authenticate a writer with access to both files. Missing both selects the portable examples. Check synthetic=false and the expected digest before a local assessment. Stop the process before replacing the pair and restart to reload. Never commit these files, the sample scenarios or provider correspondence.

## Reproduce from a clean checkout

Use Node 26.14.0, npm 11.21.3, Python 3.9+ and Git. Run from the checkout root. A first install may need the npm registry. With a populated npm cache add --offline to npm ci. No lifecycle scripts are needed.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm run build
python3 scripts/package-check.py
node dist/cli.js snapshot verify --offline
node dist/cli.js catalog list --offline
node dist/cli.js catalog get synthetic-api --snapshot 0.1.1
node dist/cli.js validate --input examples/workload.json --offline --json
```

The final example exits 2. Fifty users at two requests per day each consume 100 requests per day. Eligibility remains UNKNOWN. Compare [the two history generations](../../examples/impact.json) using the impact command. For the 31-provider reference calculator see the [README](../../README.md). Without comparable user inputs remaining capacity is null. Never interpret null as unlimited or free.

The packaging check builds two fresh trees from the tracked file list using current file contents. It compares the compressed bytes, installs the tarball into an empty consumer directory from the local npm cache, invokes the installed executable, checks the snapshot and compares a workload with the source CLI. Temporary build directories expire after the check. The printed digest applies only to those exact inputs. Review a clean commit before any signing step.

## Interface matrix

| Client | Local invocation | Evidence |
|---|---|---|
| Native CLI | node dist/cli.js catalog status | [Candidate checks](../../test/candidate.test.ts) |
| MCP stdio | node dist/cli.js mcp --stdio | [SDK legacy and pinned 2026-07-28](../../test/transport.test.ts) |
| Streamable HTTP | POST http://127.0.0.1:8787/mcp | [Both SDK modes](../../test/equivalence.test.ts) |
| REST | GET http://127.0.0.1:8787/v1/catalog/status | [Operation definitions](../../contracts/openapi-v1.json) |

For stdio clients use an absolute executable and compiled script path. A sample client entry follows. Adapt the paths locally.

```json
{"mcpServers":{"zerocost":{"command":"node","args":["/absolute/path/to/zerocost-mcp/dist/cli.js","mcp","--stdio"]}}}
```

For HTTP run npm run http and stop with Ctrl+C. Use only on a trusted, single-user computer. Any process on the machine can query the service. Never proxy it, bind a public interface or forward ports. No user authentication or shared billing controller is provided. Exact Host and matching or absent Origin are required. Cookies and authorization headers are refused. The service sets no-store, allows 32 simultaneous connections and counts all requests against 60 per fixed 60-second window per process. A restart resets that counter. Each tool input and report has a 64 KiB ceiling. Results may contain caller values. Keep credentials and private workloads out of arguments, files and traces.

## Release decision

| Gate | Local evidence | Remaining condition |
|---|---|---|
| REL-01, REL-02 | Generated schemas, pinned versions, equivalent results and offline package rehearsal | Owner review of compatibility and migration policy |
| REL-03, REL-04 | Official SDK and REST exercised on loopback | Separate approval for an isolated host test, authentication and shared admission controls |
| REL-05, REL-06 | Markdown links, install rehearsal, independent QA, [security checks](HARDENING.md) | Host-specific controls, artifact provenance and final review |
| REL-07 | Discovery and 14 tool calls took 18 legacy requests or 16 pinned requests. REST used 16 requests including both probes. Request 61 received HTTP 429 | Refresh private account usage and measure compute, bandwidth, retries and shared budget before a zero-increment claim |
| REL-08, REL-09 | Changelog, reproducible local package and trace register | Confirm publisher identity, package availability and registry rules. Complete rights, freshness, independent review and owner acceptance for a real snapshot covering 20 organizations. Obtain explicit publication approval |

The portable package contains three synthetic plans and zero admitted real plans. Historical snapshots use synthetic versions 0.1.0 and 0.1.1. Keep the scheduler disabled. Provider messages remain with the owner. No hosted readiness, signed artifact, published package, public endpoint or registry entry is asserted. To roll back stop the process, rebuild a previously reviewed commit in a clean checkout and verify its snapshot. Repeat the smoke tests before local reuse. Never disable freshness or digest checks.
