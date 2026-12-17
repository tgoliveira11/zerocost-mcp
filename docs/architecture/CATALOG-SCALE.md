# Catalog capacity and review triggers

**Review at 500 providers or earlier if the triggers below fire. Plan sharding by 1,000.** These are planning thresholds, not admission limits. More records can be represented. The bottleneck depends on how many distinct sites require network access. One shared index can cover many cards.

## Local measurement · 2026-12-17

Run `node scripts/catalog-scale.mjs` with Node 26.14.0. The original 31-card distribution was repeated with synthetic unique identifiers. Cold time measures parsing, validation, canonicalization and hashing in process across 20 samples. It excludes disk access and process start. Warm timings use 40 calls with a 50-row quota page or 10 search results. Values are p95 milliseconds on one developer machine. These figures are not hosted latency, throughput or billing guarantees.

| Providers | JSON bytes | Cold parse | Quota | Search |
|---:|---:|---:|---:|---:|
| 31 | 30,524 | 0.67 | 0.19 | 0.03 |
| 100 | 98,511 | 1.33 | 0.25 | 0.05 |
| 500 | 493,342 | 5.97 | 0.42 | 0.21 |
| 1,000 | 987,024 | 11.27 | 0.62 | 0.37 |
| 2,500 | 2,472,269 | 24.79 | 1.33 | 0.94 |
| 5,000 | 4,948,351 | 53.57 | 2.91 | 1.79 |

The 5,000-provider quota response used about 30 KiB. Page size and row length matter more than total count for the 64 KiB report budget. Lower page_size when necessary. Search and quota cursors are snapshot-bound. Requesting all pages requires repeated scans. The design solver keeps a bounded set per role. Inspect truncation when adding providers with overlapping capabilities.

## Collection dominates first

With five concurrent fetches and a 15-minute job budget, 500 independent sites averaging five seconds consume about 500 seconds before setup, validation and publication. At 1,000 the same workload takes roughly 1,000 seconds and misses the deadline. At 24 seconds per source even 188 sources could consume the whole budget. These are estimates, not observed site timings. Index-derived cards share a single download. An outage can dominate average performance.

| Trigger, whichever comes first | Action |
|---|---|
| 250 direct sites, 8 minutes per run or more than 5% unresolved twice | Track per-source timings, stagger hosts, prioritize expiring rules and cache validators |
| 500 total records, 1 MiB JSON or more than 10 minutes per run | Review architecture. Partition collectors by host and risk, merge deterministic deltas and isolate failures |
| 1,000 records, cold parse above 50 ms, warm p95 above 20 ms or frequent truncation | Move to immutable shards with an indexed manifest. Precompute capability, provider and metric indexes. Keep an offline export |
| 5,000 records or repeated timeouts | Benchmark partitioned storage, incremental diffs and a local embedded database. Re-evaluate hosting cost before changing services |

Technical bounds remain deliberate. Proposal payloads have a 16 MiB guard. The private legacy importer is separate and retains its original 1 MiB limit. The discovery archive has a 2 MiB safety budget. Large review histories require an indexed PR lookup before 1,000 PRs. The hosted demo has not been load-tested with real data. Re-run the measurements after schema changes and at every doubling. Never assume unbounded growth on a free runner.
