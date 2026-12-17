# Catalog monitor

The [review workflow](../docs/data/CARD-MONITOR.md) checks GitHub metadata daily after merge. Direct provider collection remains inactive. Data owns MON-01, MON-02, MON-04, MON-07 and MON-08. DevOps owns MON-03. Independent QA, OSS governance, security and FinOps review changes. This profile neither starts a service nor grants permission to publish.

## Two queues

1. Recheck existing sources. Use an allowlisted API, feed, versioned file or changelog only where the collection method is separately permitted. Compare quotas, units, billing windows, pooling, trial status, eligibility, costs, rights and retirements. Ignore presentation changes. Missing fields, access failures, conflicts and changed rights require quarantine. Never infer unlimited access. Recompute impact on affected stacks with MON-05 and MON-06.
2. Discover providers through approved public indexes, permitted announcements and screened submissions. Deduplicate aliases and parent organizations before counting. Record a candidate pointer, capability, origin, observation date and next review. Never follow a newly discovered URL automatically. Require separate source admission and independent human review.

## Proposed cadence and boundaries

- Daily for permitted high-risk billing and quota changes. Weekly for normal documentation and discovery. Monthly for rights and retained references. Run manually on a reported change. Restrictive provider policies override this schedule.
- Licensed sources require revision, attribution, modification history and collection permission. Independent factual records get a manual reassessment task. Reference-only entries retain links and rights reminders without fetching or parsing their pages. No blocked source becomes a fallback collector.
- Metadata monitoring uses bounded GitHub Actions jobs on standard public runners after authorization and cost verification. No paid runner, model, storage service, deployment or host cron. Stop on exhausted budgets. Keep the read-only collector isolated from the review publisher. Use the [pipeline limits](../docs/data/DATA-PIPELINE.md).
- Record run time, last success, failure reason, pending reviews and source freshness. A missed run or HTTP 304 does not renew approval. Expired evidence becomes unknown even if scheduling stops. A failed run preserves the last snapshot.
- Produce a review proposal with provenance, change classification and impact. Never publish candidate records, merge or approve automatically. Independent human approval and release checks precede any new snapshot.

## Acceptance

Test with offline fixtures for a new provider, alias, restricted source, changed license, lower quota, time-zone change, removed plan, stale evidence, forced timeout and interrupted run. Repeating an identical run must not duplicate a proposal. Verify zero network activity for new URLs and reference-only entries. The approved job can edit its own review issue only. Never enable automatic source admission.
