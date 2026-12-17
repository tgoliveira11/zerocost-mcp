# Automatic reference updates

The [workflow](../../.github/workflows/catalog-monitor.yml) runs daily at 03:17 UTC and supports manual dispatch on main. [Check runs here](https://github.com/tgoliveira11/zerocost-mcp/actions/workflows/catalog-monitor.yml). GitHub can delay schedules or disable them after prolonged repository inactivity. No persistent worker, paid API, third-party model or Vercel job is involved.

## From observation to a pull request

1. The [reference snapshot](../../data/references.json) is the input. All original providers use the same collection path regardless of licensing classification. The [reader](../../scripts/public_source.py) handles bounded public HTTPS responses with address checks, verified TLS and same-host redirects. It sends no account credentials. No automatic browser, login or access-control bypass.
2. The [extractors](../../scripts/extract_facts.py) cover 33 metrics across 31 original cards. They check context, units and numeric formats. An unexpected layout, missing value, conflicting amount or unavailable page retains the previous observation and triggers another attempt at the next run. Partial matches never renew a whole card. The workflow summary lists failures. A failed observation is never interpreted as zero. No manual issue queue is required.
3. The [discovery job](../../scripts/discover_providers.py) reads a revision of [Stack on a Budget](https://github.com/255kb/stack-on-a-budget). It checks archive size and structure in memory and screens named, recurring, numeric offers. It excludes ambiguous counters, obvious trials and duplicate names or hosts. Discovered plans retain a pinned source locator and provisional scope. They refresh through the same index. The job never visits an arbitrary discovered link. The index may be stale and does not cover every provider.
4. An observed amount change, new plan or successful refresh within one day of the seven-day deadline produces a proposed snapshot. The [publisher](../../scripts/propose_catalog.py) writes data/references.json and copies the base snapshot to data/references-previous.json to a bot branch. It opens a draft PR or fast-forwards its unchanged draft. The digest avoids repeated proposals. A rejected identical change stays closed. A human-edited, stale or ready PR remains untouched. New changes can be proposed after that PR is resolved. The automation never approves, merges, deploys, publishes a package or modifies private evidence.
5. Only the owner decides on the PR. Review the diff and the summary together. If GitHub requests **Approve workflows to run**, inspect the proposed changes before starting CI. This does not approve the PR. Mark the draft ready and approve the exact head after checks. The next checkout loads merged data through the npm launchers. Existing processes need a restart. Vercel deploys the merged references from main. Each proposal retains the previous merged snapshot for change and impact queries.

## Scope and limitations

Automatic monitoring covers all current plan records. It extracts selected numeric counters and renews the observation for those counters. Eligibility, regional availability, billing behavior, units, retirement and legal terms can change independently. The service does not certify those conditions or silently change a metric definition. If a site changes its markup, fix the selector and add a synthetic regression. The expired record remains visibly uncertain. A new primary source needs an extractor and coverage tests. Discovery through the index needs no per-provider code.

Only normalized facts, project-authored caveats and links are stored as catalog records. Selectors contain short labels for matching. No HTML, screenshots or provider manuals are included. Code licensing and third-party terms are distinct. Licensing information is advisory in reference calculations. It is not a permission grant or a reason to exclude a provider. See [NOTICE](../../NOTICE) for attribution. A changed index license produces a warning. Access controls, data minimization and validation remain in force.

## Operations

Run `python3 -B scripts/refresh_catalog.py` for a live dry run. Use --write in an isolated checkout to generate a candidate. Run `node --test test/references.test.ts` and `python3 -B scripts/propose_catalog.py` for offline validation and a proposed PR description. Run `python3 -B -m unittest discover -s test -p 'test_*.py'` for offline tests. Only the publish step receives GH_TOKEN. The job requests contents and pull requests write permissions. The repository enables GitHub's combined create-and-approve switch. Owner-only integration and mandatory checks remain independent. Keep unrelated workflows read-only.

The previous issue monitor and issue #10 are historical evidence. The daily workflow no longer edits issues. If the publisher fails, inspect the run, verify the branch head and rerun from main. Do not force-push or weaken protection. [Capacity planning](../architecture/CATALOG-SCALE.md) tracks when to split the pipeline.

## Owner notification

The bot mentions @tgoliveira11 in the initial draft body so GitHub routes the notification through the account's participating and mention preferences. Keep email enabled for that category. No email address or mail credential is stored. Draft updates reuse the same thread.
