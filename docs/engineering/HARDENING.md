# G7 local security and release hold

The [G7 synthetic demo](DEMO.md) supersedes earlier deployment status below. Stable release remains on hold.

**Decision — HOLD public release.** REL-06 through REL-09 require independent review, delivery evidence and owner authorization. These checks operate on local fixtures and a loopback listener. A successful run leaves the hold in place.

## Reproducing the checks

Use a trusted checkout with Git, Python 3, Gitleaks and the Node and npm versions in package.json. Install from the lockfile using `npm ci --ignore-scripts`. Run `npm run check` separately for the full regression suite.

- `python3 scripts/harden.py` runs local checks and skips the advisory service. The HTTP tests use ephemeral ports on 127.0.0.1.
- `python3 scripts/harden.py --audit` also submits dependency metadata to the public npm registry for an advisory lookup. No automatic fix, upload of repository contents or package publication is performed.
- Use the printed, ignored `.cache/hardening-*/` directory. A completed run contains `report.json`, `licenses.json` and `sbom.cdx.json`. Treat a missing report or a nonzero exit as incomplete. Preserve artifacts privately with the reviewed commit and lock digest. Each CycloneDX run can have a different serial number and timestamp.
- Gitleaks covers HEAD history and staged changes. Stage intended changes before the review and repeat on a clean final commit. Untracked and unstaged files fall outside that scan. Never stage private research or local reports. Review any finding privately and revoke exposed credentials before resuming.

## Local evidence

The 2026-12-17 working-tree rehearsal based on a3bca9d used Node 26.14.0, npm 11.21.3 and Gitleaks 8.30.1. The base commit identifies the starting point. Repeat for the final release candidate.

| Control | Observation and limit |
|---|---|
| Static application security | Biome security rules examined 24 TypeScript files. The only two diagnostics corresponded to the public SHA-256 pins of the synthetic catalogs. Any different diagnostic stops the check. This narrow scan still needs independent review of trust boundaries and dependencies. |
| Dependency inventory | CycloneDX lockfile inventory matched 49 package versions. The lock declared 25 Apache-2.0, 11 MIT, 11 MIT OR Apache-2.0 and 2 ISC entries, including development and optional dependencies. Check distributed files and required notices separately. Data rights require independent review. |
| Software composition | npm audit reported zero known advisories at rehearsal time. Repeat immediately before release. The script checks exact direct versions, registry location, SHA-512 integrity metadata and lifecycle flags. Installed package contents require clean installation and artifact checks. |
| Secrets | Gitleaks passed for the scanned history and staged diff. Keep release jobs free of private data, cloud credentials and repository write tokens. |
| Local dynamic tests | HTTP fixtures exercised origin and credential rejection, malformed requests, payload limits, canary redaction and rate exhaustion. Loopback success provides no evidence about a public edge, TLS termination or distributed rate limits. |
| Integrity and rollback | Synthetic snapshots, rejected tampering, revoked admissions, expiry and immutable staging passed. Real catalog release and hosted recovery remain untested. |

## Stop and recovery procedure

1. On unexpected exposure, integrity failure or unexplained usage, stop the affected local listener and pause the release. Preserve the commit, checksums, timestamps and sanitized failure category. Keep raw prompts, headers, billing details and source files out of incident reports.
2. Identify the previous independently approved package and catalog from immutable evidence. Verify checksums, source permissions, revocations, review deadlines and effective dates at the current time. If any check fails, leave the affected service unavailable. Never backdate evidence or restore a revoked admission.
3. Rehearse locally in an isolated checkout. Run the full tests, hardening and package verification. Follow the [catalog rollback procedure](RELEASE-REVIEW.md) for any approved pin change. Require independent review and explicit owner approval before activation.
4. Restart only the approved local process. Check `/healthz`, `/readyz` and `/v1/catalog/status`, verify the expected catalog digest, run one known fixture and record the outcome. Stop on disagreement. A synthetic response cannot validate a real catalog.

## Gates before any external release

- [ ] Record the clean commit, exact build inputs, reproducible archive hash, SBOM, dependency notices and signature or provenance attestation where supported. Verify installation from the intended artifact.
- [ ] Complete security review and triage all findings. Hold for any unresolved exploitable high or critical issue. Establish a private reporting route, response owner and recovery drill.
- [ ] Confirm fresh provider rights, independent plan reviews, real coverage, source admissions and explicit publication authorization. Keep collection and publication permissions separate.
- [ ] Recheck [hosting and incremental cost](../architecture/HOSTING-G0.md) with account evidence. Include shared usage, request fan-out, retries, transfer, builds, logging, observability and storage. Require enforceable exhaustion controls and headroom. Do not treat alerts or shared credits as spending caps.
- [ ] Obtain specific authorization before any remote test. Verify endpoint controls, fail-closed exhaustion and zero additional charges in the approved environment. Keep scheduled jobs, metered resources and automatic upgrades disabled. Never alter other projects.
- [ ] Verify publisher identity, registry requirements, supported clients, public endpoints and rollback with independent QA and owner sign-off before tagging, publishing or listing. Preserve local-only operation while any gate is open.
