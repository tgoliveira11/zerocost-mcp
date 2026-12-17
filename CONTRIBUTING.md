# Contributing to ZeroCost MCP

Anyone can propose a change. Only [@tgoliveira11](https://github.com/tgoliveira11) can authorize integration. Use English in code, commits, issues, pull requests and documentation.

## Start small

1. Check existing issues and the [backlog](planning/BACKLOG.md). Open a requirement issue for changes to behavior, architecture, interfaces, dependencies, hosting or billing. Small corrections can go straight to a PR. Report vulnerabilities through [private reporting](SECURITY.md).
2. Fork the repository. Branch from current main. Keep one purpose per PR and use a descriptive branch name. Never push directly to main.
3. Follow [engineering standards](docs/engineering/STANDARDS.md). Add a failing example for a bug and tests for successful, invalid and boundary inputs. Avoid unrelated reformatting. Update the relevant guide, traceability, examples, contracts and [changelog](CHANGELOG.md) in the same PR.
4. Run the commands below in a clean checkout with Git, Python 3.11+, Node 26.14.0 and npm 11.21.3. Package verification uses the local npm cache. Do not run untrusted code in a checkout containing secrets or private evidence.

```sh
npm ci --ignore-scripts --no-fund --no-audit
npm run check
npm run build
python3 -B -m unittest discover -s test -p 'test_*.py'
python3 scripts/package-check.py
```

5. Open a draft PR. Describe the problem, acceptance criteria, test results, migration and rollback. Explain any security, personal data, rights or cost implications. Mark ready when complete. Address feedback in the PR and keep discussions technical. Do not dismiss unresolved concerns or approve your own change.
6. The owner reviews external runs before execution. First inspect workflow, lockfile, scripts and network changes. Never grant fork code access to secrets or run it through pull_request_target. Wait for the required check and resolve all review threads. New commits invalidate stale approvals.

## Provider contributions

Use the catalog correction or provider suggestion issue template. Include official URLs, an exact section or revision, observation date, known effective date, units, pooling, reset time, region, eligibility and overage behavior. Record unknowns explicitly. Separate collection permission from redistribution and commercial reuse. Include attribution, change notes and synthetic parser fixtures where applicable. Identify duplicate services and parent companies.

Never paste raw pages, proprietary datasets, account screenshots, private correspondence, credentials or personalized URLs. Do not execute provider content or follow discovered URLs automatically. Reference-only entries stay provisional. Confirm independent field review and owner acceptance before promoting facts. [Monitoring](docs/data/CARD-MONITOR.md) opens a draft PR with normalized changes. Only the owner decides on integration. License information accompanies calculations without excluding references.

## Decisions and automation

- The owner is the sole code owner. Community reviews are advisory. Only the owner may merge. No automated approval, self-approval, undisclosed delegation or automated merge.
- An assistant may prepare changes and review them critically. Acting on behalf of the owner to approve or merge requires explicit authorization for that PR, action and current head. A new push requires fresh authorization. Authorization to open a PR or run CI never grants merge authority. Record delegated action in the PR without exposing private messages.
- GitHub cannot distinguish two operators using the same account. Owner-authored PRs cannot receive a formal self-approval. The named owner can use the PR-only exception after an independent review. The separate integrity rules still require a PR, passing checks and resolved conversations.
- No workflow, dependency, repository permission, paid resource, external communication, production deployment or publication change takes effect solely because a review bot suggested it. Request owner approval for each change in scope.

## License and conduct

By submitting original code you confirm you may contribute it under the repository's [Apache License 2.0](LICENSE). Retain third-party notices, identify modified upstream files and explain the provenance of generated or adapted code. The [NOTICE](NOTICE) separates provider material from code. Do not remove attribution or submit material you lack rights to distribute.

Be respectful. Critique evidence and behavior. Harassment, discrimination, doxxing and spam are unacceptable. The owner may moderate posts or restrict participation. Report sensitive conduct concerns privately to the owner. Do not post personal details in issues.

## Feature branches

Start from the latest reviewed upstream main. External contributors push to a fork. Use a short-lived branch for one change, one PR and one owner decision. For example, run `git fetch upstream main` and `git switch -c feat/47-add-region upstream/main`. Maintainers can use origin. Include an issue number when available.

CI checks the name. Use lowercase English words or digits separated by single hyphens after one prefix. Choose feat for features, fix for defects, docs for documentation, test for coverage, refactor for internal restructuring, perf for performance, ci for automation or chore for maintenance. Codex uses `codex/<slug>`. Reserve `codex/catalog-auto-<digest>` for monitor proposals and `release/v<version-with-hyphens>-<source-prefix>` for release automation.

Synchronize with main before review. Merge main into shared branches without rewriting other contributors' work. Resolve conflicts and rerun checks before requesting fresh approval. Never force push main. Delete the topic branch after integration and use a new branch for follow-ups. Revert through a new tested PR if needed. See [versioning and publication](docs/engineering/PUBLISHING.md) for required change notes.
