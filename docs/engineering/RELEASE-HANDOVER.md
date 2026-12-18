# Owner-local release handover

ZC-155 and ZC-244 share one operation ledger across revisions. Only the owner initiates publication. The [release workflow](../../.github/workflows/release.yml) keeps its existing permissions. Prepare still works through the UI. A direct unsigned publish stops before creating a tag. No additional identity provider or Actions secret is required.

## One-time prerequisite

Obtain separate approval for the exact reviewed Worker bundle before publishing the first compatible release. Upgrade the existing zerocost-fleet Worker in place. Preserve the active workers.dev endpoint, disable previews, add no routes and retain the same FLEET binding, SQLite namespace, zerocost-mcp object, OPS_SHA, OPS_OWNER and OPS_TOKEN. The checked-in dormant configuration disables workers.dev. Do not deploy it unchanged. Verify the active configuration, ledger status and current primary against the existing production release before continuing. Never initialize again or downgrade the migrated storage to the single-pin Worker.

The existing v1.6.0-rc.1 deployment continues using its initial SHA. The first authorized stage migrates admission to the pair without resetting counts. Keep the legacy Vercel SHA variable. New production builds verify the published Git ref and coordinator admission before embedding their own SHA. Runtime drift fails closed.

## Publish and verify

1. Follow [preparation and review](PUBLISHING.md). Obtain publication approval for the exact merged main SHA. Freeze other promotions until reconciliation completes.
2. Use a clean trusted checkout of that SHA with full history, in a local terminal outside CI. Use authenticated GitHub owner and Vercel CLIs on PATH. Use gh with JSON dispatch and run URL support. Export HANDOVER_TEAM and HANDOVER_PROJECT from verified private project metadata. Remove CI and GitHub or Vercel environment overrides. Keep the existing operations.key in ~/.zerocost-mcp-owner with owner-only modes 0600 and 0700 respectively. Disable shell and CLI debug logging.
3. Set APPROVED_MAIN_SHA to the full reviewed merge commit and run

```sh
python3 -B scripts/publish_handover.py "$APPROVED_MAIN_SHA"
```

The launcher checks GitHub history, the serving ledger and Vercel metadata. It dispatches two single-use signatures over the exact transition with a 15-minute validity window. Treat event inputs as sensitive until expiration. Keep the owner key local. Never copy inputs into logs or retry a workflow with old proofs. The Worker checks GitHub evidence and consumes proofs transactionally. Stage follows release and asset verification and precedes the non-force production ref update.

The launcher checks READY production metadata for both aliases on the expected project and revision before confirmation. A newly dispatched GitHub run returning 404 allows up to four exact reads with waits of 1, 2 and 4 seconds. During rollout a pending candidate or incomplete alias assignment can be observed again within the existing 20 polls. Neither condition proves readiness. On a lost confirmation response the launcher rechecks the exact pair, grace deadline, production ref, aliases and main without repeating the write. This verifies routing metadata only. Record the run URL, tag, SHA, deployment and sanitized outcome. Obtain separate authorization for live checks. Existing platform quotas, API rate limits, build consumption and possible overshoot of the USD 5 pause still apply.

## Interruptions and rollback

- On timeout check the workflow and current refs before retrying. Wait for any running publication to finish. Run the same command on unchanged main for a fresh authorization or to reconcile an already advanced ref. Stop on an orphan tag and follow [publication recovery](PUBLISHING.md).
- If staging succeeded but the production ref update failed, resume the same release first. Rollback is blocked until the ref advances. While staged, both revisions remain valid even after proof expiry. A third revision is blocked until resolution and the grace period ends. Investigate a stuck pair promptly.
- If both aliases already serve the candidate, use the launcher again or run `python3 -B scripts/reconcile_release.py confirm "$APPROVED_MAIN_SHA"`. Confirmation starts 30 minutes of previous-revision admission. Repeating confirmation cannot extend it.
- For an explicitly authorized rollback, verify the prior deployment is available. Run `python3 -B scripts/reconcile_release.py rollback "$APPROVED_MAIN_SHA"` with the candidate SHA. This reopens the previous revision. Restore both aliases through the authorized Vercel rollback separately before the printed deadline and verify both targets. The candidate loses admission after 30 minutes. Stop and escalate if the aliases disagree or the deadline is at risk. Never force the Git ref. After grace, publish a reviewed corrective release from the advanced Git baseline while the prior deployment serves traffic.
- Offline coverage includes coordinator publication, replay, migration, build pinning, launcher retries and recovery. Run `npm run check` and `python3 -B -m unittest discover -s test -p 'test_*.py'` before review.

### Automatic downstream distribution

Review the [distribution controls and recovery procedure](../distribution/automation.md) before publication. Under the approved standing repository policy, the normal command above automatically dispatches distribution after confirming both production aliases and the exact coordinator release. The launcher returns after dispatch. Verify the downstream outcome separately before lifting the freeze. A listing failure does not undo GitHub publication, coordinator handover or production.

If confirmation succeeded but no distribution attempt was made, use `python3 -B scripts/publish_handover.py "$APPROVED_MAIN_SHA" --resume-distribution` only before the original stage expiry plus 600 seconds. A prior attempt or uncertain dispatch requires read-only reconciliation. Never retry a writer to resolve an unknown outcome.
