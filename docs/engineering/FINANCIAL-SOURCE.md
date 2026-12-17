# Billing evidence for ZC-155 and ZC-244

The local command checks a current-cycle [Vercel billing usage export](https://vercel.com/docs/cli/usage) against [project budget inspection](https://vercel.com/docs/cli/budgets). It always returns HOLD for valid data. Missing or inconsistent evidence exits nonzero. Never pipe the output to the [fleet ledger](FLEET.md). It contains neither a trusted observation nor a recovery authorization.

## Capture and inspect

Use an existing authorized billing session on a private operator machine. Confirm the correct team and project against an independent inventory. Check current entitlement and cost before collecting. Use the existing CLI only. No Observability scans, invoice downloads, account changes or polling. Keep files outside Git in a new 0700 directory. Use an interactive POSIX terminal with CI and Vercel environment variables absent. Independently verify the absolute path of the installed official CLI, expected team and ZeroCost project IDs. Supply those values through BILLING_CLI, BILLING_TEAM and BILLING_PROJECT. Set PRIVATE to a new empty private directory.

```sh
(
set -euC
umask 077
export BILLING_CLI BILLING_TEAM BILLING_PROJECT
: "${PRIVATE:?}"
node scripts/financial-source.ts --inspect-current-billing > "$PRIVATE/report.json"
)
```

Only that explicit flag runs the following native commands in order. The collector timestamps each response on receipt, reconciles them in memory and writes only sanitized output. No scheduled tasks or application retries. The commands below are for reference only. Do not repeat the reads.

```sh
vercel billing budgets inspect --project "$BILLING_PROJECT" --scope "$BILLING_TEAM" --json
vercel billing usage --scope "$BILLING_TEAM" --json
```

For offline replay use `node scripts/financial-source.ts "$PRIVATE/capture.json"` with an existing private envelope containing teamId, projectId, budgetRetrievedAt, usageRetrievedAt (UTC ISO strings), budget and usage (original CLI objects). The reader requires an owned private regular file up to 64 KiB. Do not truncate a larger account or filter out other services. The caller supplies retrieval times and expected IDs on replay. The checks detect mismatches within a capture and cannot authenticate its origin. Preserve original times. Keep even sanitized output private. Invalid input must withdraw old results.

## Reconciliation and limits

- Validate project name, IDs, owner, matching team context, active budget, USD and both retrievals within the same reported usage period. Budget inspection does not independently attest its cycle. The pause flag describes configuration at 100 percent. [Spend Management](https://vercel.com/docs/spend-management) can lag. Project usage includes credit-covered activity and cannot establish invoice overage.
- Check service cost totals within one microdollar and used plus remaining credit against allocation within half a cent plus one microdollar for representation. Gross service costs precede discounts and credits. Keep the shared remaining amount separate from project usage. Never subtract the project again or add shared credit to the pause threshold.
- An old capture is flagged at processing time. Consumers must age both retrievals independently. Query bounds, configuration updates, receipt time and unchanged balances cannot date the underlying measurements. The documented daily breakdown and optional current credit balance provide no completeness guarantee within five minutes. No per-read cost or future capacity guarantee follows from a successful inspection.

## Minimum activation evidence

Require independently pinned identities, owner-approved post-reserve ceilings and compatible units for every fleet and export dimension. Verify source coverage through the oldest complete measurement, including shared-credit use by other projects. Bound reporting delay, clock error, refresh interval, in-flight work, denials, pre-admission activity, coordinator overhead and external scans. Preserve the two-second dispatch guard within the five-minute window. Reconcile durable debits without refunds and hold rollover for owner review.

A provider-enforced isolated allocation could bound one dimension if cross-project spending and uncovered overages were impossible. An internal earmark, prepaid balance or project pause cannot demonstrate that isolation or replace current measurements. A separate export limit can only reduce existing authority. Until verified, keep enforcement disconnected. A shadow evaluation may reject prospective grants offline. Activating a fail-closed guard with this evidence would interrupt service.
