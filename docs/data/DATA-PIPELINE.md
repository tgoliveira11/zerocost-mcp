# Catalog acquisition, validation and maintenance

## 1. Trust strategy (no LLM or scraping in serving path)

Prefer official machine-readable pricing/limits API, published JSON, markdown, changelog/RSS, Git repositories and provider docs. Confirm that access and republishing normalized facts are permitted; an authenticated pricing API is not automatically free or complete. If unavailable, fetch narrowly scoped public HTML using deterministic per-provider selectors; extract relevant structured facts, not whole pages. Manual curated input is acceptable and sometimes safer than brittle scraping. A collector may propose changes, never publish them automatically. Do not use a paid LLM or paid scraping service. Use a free/open-source HTTP client, HTML parser, JSON/schema validator, conditional requests and diff tools; avoid headless browser unless rights and operational cost reviewed. No CAPTCHA bypass, login bypass, anti-bot circumvention, aggressive crawling or proxy rotation. Respect robots, terms, rate limits, attribution and removal requests; robots permission alone is not a legal license.

The [approved sourcing decisions](G1-SOURCES.md) govern all three acquisition modes. The [monitor profile](../../agents/catalog-monitor.md) specifies G5 discovery and maintenance. No monitoring job is active.

## 2. Initial provider scope (candidates, NOT verified catalog)

| Provider | Target capabilities | Official source starting point |
|---|---|---|
| Cloudflare | Workers, static hosting | https://developers.cloudflare.com/workers/platform/limits/ |
| Vercel | frontend, functions | https://vercel.com/docs/plans/hobby |
| Supabase | DB, auth, storage | https://supabase.com/pricing |
| Neon | PostgreSQL | https://neon.com/pricing |
| Firebase | auth, DB, hosting | https://firebase.google.com/pricing |
| GitHub | Actions, Pages | https://docs.github.com/en/billing/concepts/product-billing/github-actions |
| Netlify | frontend/functions | https://www.netlify.com/pricing/ |
| Render | compute, DB | https://render.com/pricing |
| Upstash | Redis/queues | https://upstash.com/pricing |
| Oracle Cloud | compute/storage | https://www.oracle.com/cloud/free/ |

Retain these ten original providers, including blocked sources. Expand the queue until at least twenty distinct providers have approved recurring plans. The [working inventory](G1-SOURCES.md) separates candidates from approved evidence.

## 3. Schema and provenance

Stable provider/product/plan/rule/source identifiers; normalized facts separately from source registry. Each constraint references source ID(s), locator (section/selector/JSON pointer), content digest when permitted, observed_at, effective dates if published, review_due, extraction method/version, scope (account/project/resource/region), unit, period, aggregation, operator, value, condition and status (`proposed`, `approved`, `stale`, `conflict`, `retired`). Store minimal factual summary, not copied documentation. Distinguish usage rights for code, catalog facts, source text and provider trademarks. Source evidence should link directly to official documents, dates and locator; content hashes establish integrity, not legal permission or truth. Record reviewer/commit and rationale, plus negative/unknown facts. Missing values are null/unknown, never unlimited. Sample schema is deliberately small; full rule DSL freeze at v0.1/v0.2 gates.

## 4. Pipeline

```mermaid
flowchart LR
  A[Allowlisted official source] --> F[Conditional fetch]
  F --> P[Deterministic parser]
  P --> N[Normalize candidate]
  N --> V[Schema + semantic checks]
  V --> D[Semantic diff]
  D --> Q[Quarantine / PR]
  Q --> R[Independent human review]
  R --> S[Approved facts]
  S --> B[Immutable snapshot + digest]
  F --> E[Fetch failure / stale alarm]
  V --> E
```

1. Registry entry includes allowlisted host/path, method, license/terms review, robots policy, parser and owner, fetch frequency, expected fields/units and fallback. Reject arbitrary input URLs. Resolve host safely; allow HTTPS only, block private/link-local/loopback and metadata networks; verify redirects at each hop and restrict to approved hosts; defend against DNS rebinding via validated connection or controlled egress. Limit time, content type, compressed/decompressed bytes, concurrency and redirects.
2. Use ETag/Last-Modified where supported. 304 means same representation, not automatic renewal of a legally effective condition. Record successful check and distinguish `observed_at` from `checked_at`. Respect Retry-After; exponential bounded backoff; max 1 retry within the total daily request budget; do not retry forbidden/auth responses; no polling loops. Proposed per-host concurrency 1, max 2 requests/source/day, 15s timeout, 2 MiB decoded payload. Tune to provider policy.
3. Parse known table/JSON/Markdown selectors; maintain fixture for each rule and parser revision. Detect missing required sections, layout drift, unit changes, unexpected large differences. Normalize with exact decimals and explicit windows. No `eval`, executable code, embedded commands, external entities or instruction following. Strip scripts; treat all content as untrusted.
4. Compare semantic rule identity (ignore formatting), classify added/removed/changed/ambiguous, impact type (restriction/expansion/unknown), effective dates and source links. A disappearance is a candidate removal/unknown, not proof of unlimited entitlement. Conflicting official sources quarantine, retain last approved fact flagged as conflict; do not silently select the more generous one.
5. Write proposed PR with machine-readable candidate and human diff; no auto-merge. Prefer one provider per PR. For sensitive changes (price, commercial rights, card/overage, hard stop) require independent review and official source evidence; maintainer approves. Unreviewed candidates excluded from production. Public CI logs must not contain full fetched pages, secrets or PII. If source cannot be retained legally, link and hash only when permitted.
6. Merge approved rules; build schema/semantic validation, uniqueness, cross-reference, history and deterministic digest checks. Rebuild canonical snapshot, retain prior snapshot, publish after checks. Serve new snapshot only after atomic deploy. Rollback previous version explicitly; never rewrite effective history.

## 5. Scheduling and freshness

Proposed: daily high-risk sources (billing/limits), weekly normal docs, monthly terms review and event-driven official changelog. Use GitHub Actions standard public runners (free under current policy) at off-peak times, bounded jobs, no paid runners/storage; schedule may be delayed or disabled after 60 days of public repo inactivity. Manual dispatch and a freshness monitor are required. No Vercel/Workers scraping jobs needed. Freshness TTL candidates: 7 days critical numeric/eligibility, 30 days normal capabilities, 90 days static definitions; review and adjust per provider. `review_due` derived from rule risk and last verified check under policy; failed fetch does not reset it. If overdue, mark stale on query regardless of scheduler status. Report last successful harvest, approvals backlog, unknowns, sources blocked, drift and freshness coverage. No external heartbeat service required; docs/status exposes last successful timestamp, manual maintainer check and notification on CI failure when available.

## 6. Testing / contributor protocol

Fixtures (minimal permitted or synthetic), parser golden tests, malformed HTML, layout drift, removed table, 304/403/429/5xx, redirect to private network, decompression bomb, timeout, conflicting docs, unit change, duplicate IDs, expired trial, effective-date ambiguity, permission withdrawal. For new provider: source review, capabilities/limits/eligibility mapping, unknown list, parser fixture, two-person review, snapshot validation and attribution. Community PR cannot change workflow credentials; CI runs untrusted forks read-only, no secrets. Human research via agent may propose source pointers but cannot approve facts. Manual updates supported when scraping prohibited; no attempt to evade restriction.

## 7. Retention, correction, licensing

Normalized data only; propose separate catalog licensing once rights reviewed. Apache-2.0 code license does not grant rights to third-party text, data or logos. Keep approved history, provenance and minimal permitted evidence; no public raw HTML archives by default. Bounded temporary CI artifact retention; delete expired candidate files; remove prohibited content through documented correction/takedown process, avoid retaining restricted raw data in Git history. Report incorrect data with source URL, affected rule, proposed correction and date. Mark disputed rules conflict/unknown immediately through reviewed hotfix, then publish corrected snapshot.

## G5 offline operations

Run `node scripts/monitor.ts` for the review queue and `node scripts/staging.ts rehearsal` for an isolated suggestion. The [workflow template](../../automation/catalog-monitor.yml.disabled) lives outside the active workflows directory. It schedules daily, weekly and monthly checks, plus manual dispatch, on public repositories only. It has read-only permissions and cannot publish. Never enable until the owner verifies cost, runner eligibility, cross-run request budgets, source permission, persistence of retry deadlines and freshness telemetry. No production source pin is configured. The HTTPS adapter requires a single reviewed DNS address, direct TLS and explicit rights. Network collection remains untested outside controlled fixtures. Rehearsal success never renews an observation.

Stage submissions through stageSuggestions with a bounded JSON list. A maintainer must isolate public-safe changes on a reviewed branch named codex/catalog-review- followed by its 64-character content hash. Only an authorized maintainer may run the separate propose subcommand with that branch to open a draft review. It has no merge or activation path. Compare both versions, check the diff and [review evidence](../engineering/RELEASE-REVIEW.md), then stageReviewedRelease verifies a supplied digest and writes an immutable offline candidate. A separate decision controls activation. Withdraw affected admissions immediately on disputes. Never infer a missing fact from an unavailable source.
