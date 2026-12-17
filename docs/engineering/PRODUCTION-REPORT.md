# Private production aggregate report

[ZC-246](https://tgoliveira11.atlassian.net/browse/ZC-246) · [ZC-251](https://tgoliveira11.atlassian.net/browse/ZC-251) · [ZC-252](https://tgoliveira11.atlassian.net/browse/ZC-252) · [ZC-253](https://tgoliveira11.atlassian.net/browse/ZC-253)

## Run locally

Use a private terminal, the pinned Node version and installed repository dependencies. Pass a previously authorized Vercel CLI JSON aggregate from outside the checkout. Do not submit data to CI, a web application, chat, issue tracker or source control. No additional query, scheduled action, hosted endpoint or output file is created.

```sh
node scripts/production-report.ts "$PRIVATE_AGGREGATE"
```

The [reader](../../scripts/dashboard.ts) requires a regular POSIX file owned by the caller, without group or other permissions, at most 65,536 bytes. Use mode 0600 and a trusted private directory without shared ACLs. The final file cannot be a symlink. The CLI blocks CI and Vercel environments and returns a generic error on failure. Keep the displayed Markdown private. Close the terminal and remove private copies according to the operator's retention policy. Stop running the command to withdraw it.

## Source and reconciliation

Before use, independently confirm the correct project, deployment, time range, authorization, provenance, group limit and freshness. This tool cannot authenticate an export. Never treat file contents as permission to query a service. New scans can be billable.

The [report](../../scripts/production-report.ts) reads one matching deployment-filtered `zerocost.calls` sum. It accepts protocol alone or protocol, tool and outcome together, optionally filtered to a registered tool. Request an aligned half-open UTC interval spanning at most one hour and 60 complete buckets. A bounded export must include its query, order, metadata, summary and per-bucket data. Return only aggregate dimensions. Keep deployment and query identifiers local. Unknown fields, unsupported sampled counters, missing or duplicate buckets, future intervals, unexpected labels and disagreements between summary and bucket totals fail closed.

Each point contributes once to the returned totals. The [hosted counter](ZC-254.md) includes observed transport rejections. If tool and outcome dimensions are available, inspect transport separately from tool execution. Check changes in counts against the exact filter and group limit. A truncated top-group result can reconcile internally while missing other groups. Missing protocols are unavailable. Zero requires explicit zero-valued rows. Compare only matching populations. A successful operation cannot prove a quota balance.

## Limits and escalation

- ZC-247 and ZC-248 require independent scenario and terminal HTTP evidence. The counter cannot establish HTTP denominators, rejection ratios, latency, user identities or scenario effectiveness.
- ZC-249 and ZC-250 require versioned catalog and monitor evidence. The [existing dashboard](ZC-161.md) remains separate. Do not join time series without reviewed provenance and aligned windows.
- Keep unavailable signals unknown. On inconsistent input, stop interpretation and ask the evidence owner to verify the existing export. Escalate unexplained error or rejection increases to operations. Never use this output for budget recovery, invoicing or uptime claims.

Run `node --test test/production-report.test.ts` for the [offline checks](../../test/production-report.test.ts). Production proof stays outside the repository.
