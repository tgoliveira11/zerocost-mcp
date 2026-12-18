# Release-to-registry rehearsal

ZC-211 · DISC-071 · **Live HOLD**. No authorization, publisher, credential, external verification or new runner exists in this rehearsal. The [capacity decision](capacity.md) still blocks every channel.

Run `node scripts/registry-rehearsal.mjs` and `node --test test/registry-rehearsal.test.mjs` offline. The sample assumes fictional clearances for the [historical release record](metadata.md). It checks exact equality to pinned evidence, including the package digest. It cannot authenticate an owner or attest a downloaded artifact. A positive result is an in-memory proposal only.

## Recommended future procedure

1. Keep the existing release and deployment triggers unchanged. Ignore pushes, tags, PRs, preparation and failed promotion. After successful handover, require a separate manual owner decision per listing version, bound to action, release and commit. Reject stale approvals and require a protected single-use record. No standing approval.
2. Require independent [REL-08](readiness.md), budget, privacy and [client](clients.md) clearance. Verify repository and publisher rights. Match the non-draft release ID, target, tag, SHA, version and both production aliases against the confirmed coordinator. Hash the artifact and compare to release digest. Validate the remote manifest. Any drift stops the operation.
3. Serialize by verified namespace and version. Read the exact authorized listing snapshot. Unknown or incomplete evidence stops the process. An identical listing is a no-op. A different record or duplicate requires owner review. Only verified absence permits one proposed creation. A future writer would need a narrowly scoped, short-lived identity and server-side uniqueness. Keep secrets outside logs.
4. After an interrupted write never resubmit from the previous empty snapshot. Obtain a fresh authorized read and compare the full record. Preserve decision, version, digest, action, channel and time. Confirm visibility separately. If wrong, disable synchronization, flag the owner and request an authorized correction. Do not assume immutable versions can be overwritten or deleted.
