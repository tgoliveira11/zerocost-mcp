# Production reference service

The hosted adapter reads data/references.json independently of local overrides. The prior merged snapshot powers previous/current history and impact analysis. Synthetic IDs remain local fixtures. The browser uses the same paginated discovery and quota endpoints as clients. A missing public snapshot fails closed. Treat all values as estimates. A null balance means arithmetic alone is insufficient. No private evidence is deployed.

Before merge run `node scripts/check-hosted.mjs` against the staged application. After an authorized release promotion and separate cost clearance, verify the production alias commit and run `node scripts/verify-demo.mjs` to compare all operations and paginated coverage to the published tag. If verification fails, restore the previous tested deployment and prepare a corrective PR.

## Historical authorization

The owner authorized a public synthetic demonstration with project-specific automatic pausing and accepted possible additional charges. This supersedes the local-only restriction solely for this demonstration. Commercial terms, separately reviewed provider data, publishing credentials, registry listing and a stable release are outside this authorization.

## Current operation

See [endpoint selection](DUAL-HOST.md) and [on-demand DNS and certificate verification](DOMAIN-HEALTH.md). Historical deployment addresses below describe earlier releases.

The release-only configuration targets vercel-production through native Git integration. Confirm the external settings before activation. [Publication procedures](PUBLISHING.md) supersede the manual-only deployment steps below. Commit 45a2ffb was deployed as dpl_2P7FfUy2sF1dVG54xTd6Hqv2Yvbp with engine 1.0.0-rc.4. All 14 REST and MCP operations and both probes passed after alias propagation. The project budget is USD 5 with notifications at 50, 75 and 100 percent and automatic pausing at 100 percent. This is a reactive usage control. Check current team credits and the upcoming invoice separately.

## Historical evidence · 2026-12-17

- [Production alias](https://zerocost-mcp.vercel.app/) and [user guide](../USAGE.md). Vercel deployment dpl_CvfW769tMsjS5kcMMfyccnKo8KYJ serves the demo. Its source is captured by the G7 pull request. Automatic Git deployment was not configured.
- REL-01 through REL-05. All 14 CLI examples returned reports. The browser returned one request remaining for 50 users at two requests each. The public REST API and official SDK 2.5.0 Streamable HTTP client pinned to 2026-07-28 matched the engine for every operation. Both health probes returned 200. The initial wildcard rewrite injected an extra parameter. Explicit operation routes fixed it.
- REL-06. Independent tests cover foreign hosts, origins, credentials, REST and MCP isolation with a private override. 127 automated tests passed. No private snapshot, private launcher or local repository reader was staged for Vercel. Only synthetic version 0.1.1 is active, with 0.1.0 available for history. The quota calculator accepts caller assumptions.
- REL-07. The project budget was active before deployment. The provider reported zero on-demand project spend at the post-test check. That reading can lag. Concurrent billing, shared credits, retries, scale-out and platform processing prevent a guarantee of zero incremental cost. A budget pause is reactive. The per-instance request counter cannot bound global cost.
- REL-08 and REL-09. The demo milestone is complete. Stable 1.0 remains on hold. No package or registry publication, release tag, provider approval or attestation is implied. See the [backlog](../../planning/BACKLOG.md) for the outstanding criteria.

## Historical manual staging procedure

Use a clean checkout with locked dependencies. Run npm run check, python3 scripts/package-check.py and python3 scripts/harden.py --audit. The advisory check sends package metadata to npm. Use python3 scripts/stage-demo.py to generate a new directory under .cache. Inspect the printed directory, verify file names and scan it for secrets. The build copies an explicit allowlist of compiled modules, four data files, the demo, public notices, runtime lock and API contract. It rejects nonempty admissions. Never point a deploy at the repository root.

Only with deployment authorization, verify that the isolated project's budget is active and pauseUsage is enabled at 100 percent. Confirm the project identity and scope before any write. Deploy only the reviewed staging directory to the existing zerocost-mcp project. Recheck /healthz, /readyz and /openapi.json. Run node scripts/verify-demo.mjs from the checkout for live SDK and REST comparisons. This sends the public examples and consumes metered requests. Keep it outside automated tests. Check the project budget and credit usage again after reporting catches up.

If the data boundary, billing controls or integrity fail, pause only this project. Do not change a team budget. In case of a regression, restore a previously tested synthetic deployment after reviewing its digest and scope. Do not promote the first build with the faulty wildcard rewrite. If no safe deployment is available, leave the project paused and use the local CLI.
