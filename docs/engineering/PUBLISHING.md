# Releases and continuous delivery

## Change classification

Add one English bullet under the single Unreleased heading in CHANGELOG.md per change. Use the highest applicable impact across all entries. Keep prior version sections intact.

| Entry | Meaning | Stable change | Candidate change from 1.0.0-rc.4 |
| --- | --- | --- | --- |
| `- breaking: Remove an API field.` | Incompatible contract or behavior | Major | 2.0.0-rc.1 |
| `- feat: Add an operation.` | Compatible functionality or new plans | Minor | 1.1.0-rc.1 |
| `- fix: Correct reset arithmetic.` | Correction or maintenance | Patch | 1.0.0-rc.5 |

The fix rule also covers docs, test, perf, ci, refactor and chore. The planner compares actual plan IDs and contents, adds counts and treats updates and removals as fixes unless a higher impact is recorded. Monitor PRs need no hand-written note. The owner reviews the classification. Candidates stay prereleases until a separate stable transition is approved. Catalog schema and API versions have independent lifecycles.

## Manual GitHub publication

Only @tgoliveira11 can run **Manual GitHub release** in Actions on main. A merge never creates a GitHub Release.

1. Choose **prepare** or run `gh workflow run release.yml --ref main -f operation=prepare`. The first comparison starts at the reviewed #12 baseline 45a2ffb, which has no GitHub release tag. Later comparisons use the most recently published GitHub release, including prereleases. An identical tree skips publication. A divergent baseline fails closed.
2. Review the generated draft. Check the version, package lock, engine, MCP, OpenAPI, source date, comparison link and archived notes. Authorize Actions checks if prompted. Merge the exact diff only after verification. Do not mix in other changes.
3. Choose **publish** or run `gh workflow run release.yml --ref main -f operation=publish`. The workflow regenerates the expected diff from the first parent and requires an exact match. It checks the remote tip again, creates the tag for that SHA and attaches the tested npm tarball and SHA256SUMS to GitHub Releases. Verify the downloaded files with `sha256sum -c SHA256SUMS`. No npm registry upload occurs.

Avoid concurrent merges while publishing. If main advances before preparation merges, close the old draft and prepare again. If it advances after preparation but before publication, revert the unpublished metadata PR through review, preserve subsequent notes and prepare again. If a job stops after tag creation, inspect the tag, draft and assets before recovery. Never move a published tag. Remove an orphaned unpublished tag only with explicit owner authorization. Use a new corrective release for published defects.

## Automatic Vercel production

The existing zerocost-mcp project tracks GitHub main independently of GitHub Releases. Each eligible merge builds the public reference service. Feature branches are excluded. The project ignores commits missing the production build script. The build regenerates the isolated bundle, validates routing, adapter and CSP, and exposes only public assets and the API. Regenerate vercel.json after changing routes or inline assets with `python3 scripts/vercel-build.py --config`. Production stays on the previous successful build if compilation fails. Check the Vercel deployment commit, health and readiness, then run `node scripts/verify-demo.mjs` for metered live verification. See [operations](DEMO.md) for recovery and billing controls.
