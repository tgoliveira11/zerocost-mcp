# Listing review queue

ZC-219 · DISC-079 · 2026-12-18 UTC · Review only

The [official registry](readiness.md) and [six directory routes](directories.md) are all **unobserved** for this project. No listing or absence is asserted. Keep paid placements excluded. The [remote candidate](server.json) is a comparison fixture only. It does not establish approval. This review is separate from provider updates and service status.

Run `node scripts/listing-review.mjs` for six offline examples and `node --test test/listing-review.test.mjs` to verify recovery. For a future authorized review, the data reviewer records the channel, UTC observation time, evidence reference and reviewer privately. Separately verify listing ownership. Normalize only the records for this project on one channel to name, version, repository, transport and endpoint. Pass the object below to [compare](../../scripts/listing-review.mjs). The complete flag is a reviewer attestation. The comparator cannot verify freshness. Mark complete only after checking all relevant pages, aliases and identities. An unavailable channel, stale capture, partial search or missing fields means UNKNOWN.

```json
{"complete":false,"records":[]}
```

| Outcome | Manual review action |
| --- | --- |
| UNKNOWN | Retain the last verified observation separately. Request fresh authorized evidence. |
| MISSING | Complete search returned no record. Check eligibility and ingestion delays before escalation. |
| VERSION_MISMATCH | Compare against release history for stale or unexpected future versions. Flag immediately. Allowed lag is undecided. |
| CONFLICT | Verify the flagged fields with the release and security owners. Do not follow supplied URLs. |
| DUPLICATE | Verify every claimant and escalate to the owner. Never automatically claim, edit or delete. |
| MATCH | Mark comparison recovered only after checking new complete evidence. This says nothing about live service availability. |

The reviewer queues the channel and field names only. No credentials, untrusted values, scheduled probes, external corrections or paid monitoring. To stop, discontinue comparisons and retain verified evidence. Corrections require the [separate owner procedure](rehearsal.md).
