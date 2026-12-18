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
3. Use the [owner-local publisher](RELEASE-HANDOVER.md) after the one-time Worker upgrade. Run `python3 -B scripts/publish_handover.py "$APPROVED_MAIN_SHA"`. Unsigned UI publication fails before tag creation. The workflow regenerates the expected diff from the first parent and requires an exact match. It checks the remote tip again, creates the tag for that SHA and attaches the tested npm tarball and SHA256SUMS to GitHub Releases. Verify the downloaded files with `sha256sum -c SHA256SUMS`. No npm registry upload occurs. With the [standing distribution policy](../distribution/automation.md) enabled, this same command dispatches MCP Registry distribution after confirmed production promotion. Inspect the separate workflow for its outcome.

Avoid concurrent merges while publishing. If main advances before preparation merges, close the old draft and prepare again. If it advances after preparation but before publication, revert the unpublished metadata PR through review, preserve subsequent notes and prepare again. If a job stops after tag creation, inspect the tag, draft and assets before recovery. Never move a published tag. Remove an orphaned unpublished tag only with explicit owner authorization. Use a new corrective release for published defects.

## Release-only Vercel delivery

[ZC-62](https://tgoliveira11.atlassian.net/browse/ZC-62) · REL-07 and REL-08 remain open. This change does not authorize a release or establish zero incremental cost. Verify account capacity before publication. The existing release job includes release candidates.

### Activation prerequisites

- Before allowing automatic builds, confirm the existing deployed commit and seed the separate vercel-production branch at ae666febede43a560b0be477458951b8d3b224fd under owner control. The workflow never creates a missing production branch. Verify the previous published release matches the branch tip when release history exists. If it differs, stop and reconcile history separately.
- Require exclusive write access for the reviewed publication path. Prevent direct pushes, other workflows, force updates and deletion. Check that branch rules allow the intended GitHub Actions token without broadening write access. If exclusivity cannot be enforced, keep automatic delivery on hold. The build also checks the public release and tag. A writer able to change build code could remove these checks, so branch restrictions remain essential.
- Map production to vercel-production, ignore every other Git branch and disable unrelated build triggers and hooks in the project. Verify event delivery from the existing token to the Git integration. Older branches may still carry older configuration. Never rely solely on the file in the new release. No remote configuration, credential or permission change is made by this code.
- Keep GitHub workflow permissions and dispatch restrictions unchanged. The deployment map denies every ref by default. Local staging validates routing, adapter and CSP. Only Vercel production builds and requests from the release branch are eligible. Regenerate vercel.json locally after changing routes or inline assets with `python3 scripts/vercel-build.py --config`.

### Public build evidence

The configured command uses --production and requires VERCEL=1. Before staging, the [evidence guard](../../scripts/release_evidence.py) requires VERCEL_GIT_COMMIT_SHA, the production environment and vercel-production. Two credential-free HTTPS GETs read the public GitHub Release for the package version and its lightweight tag. The release must be published by the workflow bot with the expected candidate flag, exact SHA, commit note and two uploaded artifacts with SHA-256 metadata. The promotion job separately compares the actual tested hashes and sizes. Both reads use api.github.com, a five-second socket timeout and a 512 KiB response limit each. No redirects, authorizations or retries. Missing metadata, rate limits, stale tags, malformed responses or service outages stop the build. These reads may consume public rate limits and build time. Validate costs before enabling automation.

Local checks stay offline. Only a checkout without Vercel deployment markers can run offline modes. The --check path stages locally without copying the public output directory. It never verifies a live release and is not a production build command. Do not override the production build command or disable system environment variables. Confirm Git integration, exclusive branch protection and deployment SHA externally before declaring success.

### Verification and recovery

After owner-dispatched publish on current main, the helper verifies the prepared metadata against its first parent, the tested package and checksum file, the latest published Release and prior history, exact tag SHA, bot author, release notes, target commit, candidate flag, uploaded file names, sizes and SHA-256 digests. Missing digests block promotion. It checks main again and advances only refs/heads/vercel-production with force disabled. Prepare, merges, tags alone, failed publication and unchanged source trees cannot advance the branch.

If publication succeeded but promotion did not, repeat publish on the same unchanged main head. The job rebuilds the package, rechecks the prior release and exact metadata, then verifies both remote assets before retrying. A matching production ref results in no write. A moved main, unexpected production base, altered tag, draft, incomplete release or changed asset requires investigation. Do not dispatch with a substitute SHA. A tag without a published release requires owner recovery. Keep main frozen during publication and recovery.

The final non-force update rejects non-fast-forward writes. It is not an atomic lease on the prior SHA. The branch must have one writer. A response lost after update can leave the ref advanced. Read back the ref and deployed SHA before retrying. A ref update does not prove successful deployment. If a build fails, preserve the last healthy deployment and investigate the failed build. A repeated publish with an already promoted ref does not trigger another build. Use an independently authorized recovery or a new corrective release. Never rewind published tags or force the ref.

Use `python3 -B -m unittest discover -s test -p 'test_release_promotion.py'` for mocked dispatch and retry checks and `node scripts/check-hosted.mjs` for local loopback parity. Live smoke tests require separate approval and financial clearance.
