# Remote candidate validation

ZC-208 · DISC-068 · 2026-12-18 UTC · [Readiness HOLD](readiness.md)

[server.json](server.json) is a historical example for the approved application release. Neither listing approval nor namespace verification is implied. The owner chooses and verifies the GitHub namespace or reopens [the identity decision](../engineering/ZC-240.md). Engineering owns the repository and transport. Release engineering checks the tag, artifact, commit and endpoint. Security rejects extra headers, credentials, redirects and unexpected fields.

Run `node scripts/registry-candidate.mjs` to print the reviewed profile. Run `node --test test/registry-candidate.test.mjs` for exact structural comparison, invalid namespace, SSE, version drift, wrong schema, unexpected packages, headers, repository and URL drift. The archive checks release integrity only. No installation is advertised.

For the independent schema check, supply a previously reviewed local copy of the [official Draft 7 schema](https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json) as the sole argument. The script never fetches it. SHA256 3fba09590c99f61735d234822279f4223fab9e300c0a81e81c91ab62a4114de0 passed on the review date. The strict profile excludes all packages before the existing Zod translator reads the remote portion. Its translator cannot interpret the package-only negation. Without a file only the strict profile runs. This does not certify other manifests or registry acceptance.

For an upgrade independently review schema changes and publication rules before updating the pinned digest, release record, example and rejection tests together. On mismatch stop, restore the last reviewed fixture and request owner review. No workflow hook, credentials, billing or submission.
