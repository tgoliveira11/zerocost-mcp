# ZC-254 · Historical 24-hour pilot

Archived procedure for v1.3.0-rc.1 only. Do not use these instructions to activate metrics. See the [ongoing call counting notice and current operator controls](ZC-254.md).

[ZC-254](https://tgoliveira11.atlassian.net/browse/ZC-254) · [ZC-244](https://tgoliveira11.atlassian.net/browse/ZC-244) · [Policy](ZC-156.md) · [Adapter](https://github.com/tgoliveira11/zerocost-mcp/blob/v1.3.0-rc.1/src/pilot.ts) · [Tests](https://github.com/tgoliveira11/zerocost-mcp/blob/v1.3.0-rc.1/test/pilot.test.ts)

## Public notice

For service reliability, the hosted REST and MCP endpoints may count the first observed tool operation or transport rejection in 1% of randomly selected function invocations during one 24-hour pilot. The app sends Vercel a count of one with registered tool, protocol and outcome only. No raw IP, headers, arguments, response contents, errors, provider IDs or user identifiers are submitted by the adapter. Vercel adds requestId, deploymentId, functionRegion, edgeNetworkRegion and pathType. The request ID can link to platform logs. Separate platform logging still applies.

Vercel processes these points in its managed observability service. Specific storage location and deletion time are unconfirmed. [Plus history](https://vercel.com/docs/observability/observability-plus) is a viewing window, not a deletion promise. No application event store. Use local CLI or stdio to avoid this hosted path. There is no individual switch or retroactive recall. The operator can suspend the pilot. Resolve applicable notice and consent obligations before enablement.

## Operator controls

Default off. One owner exception permits variable cost without fleet reservations for this pilot only. ZC-244 remains open for ongoing use. No ZC-151 or ZC-155 activation. Do not change spend settings. Confirm the project pause and emergency access before starting. Record one immutable UTC start and end, the release and the full reviewed main merge SHA. After the release preparation PR merges and before manual publication, set production-only ZEROCOST_METRICS_PILOT to the 40 lowercase hex characters of that release commit, a colon and the 13-digit Unix millisecond start. No secrets. Never reset the start on retry or redeploy. Only the production environment on vercel-production with that SHA qualifies. Expiry is exclusive at start plus 86,400,000 ms, checked again before dispatch. A late rollout shortens the window. Remove the setting after launch for future deployments. No renewal without fresh approval.

Use the existing release-only workflow. Inspect zerocost.sampled_calls in [Custom Metrics](https://vercel.com/docs/observability/custom-metrics) during organic traffic. Avoid synthetic production load and extra paid scans. No points may mean low volume, an expired window or ingestion failure. Do not infer exact traffic. At USD 1.20 per million points, one million invocations at 1% have expected point cost up to USD 0.012 and worst-case USD 1.20 before shared credits, compute, transfer and query costs. Sampling gives no fleet limit. Pausing may lag and costs can exceed budget.

For emergency withdrawal [pause this project](https://vercel.com/docs/projects/managing-projects) immediately, accepting downtime. Remove the setting, restore the previous telemetry-free deployment and block access to pilot deployment URLs before resuming. If unable to isolate the pilot, stay paused through expiry. Environment edits alone do not update already deployed functions. Pending platform events cannot be recalled.

## Verification

The pinned Apache-2.0 @vercel/functions 4.0.3 metric API writes via Vercel runtime IPC or nonblocking FIFO. No custom endpoint, retries, app queue or SDK credentials. The lock adds Apache-2.0, MIT and ISC dependencies. The isolated [staging check](https://github.com/tgoliveira11/zerocost-mcp/blob/v1.3.0-rc.1/scripts/check-pilot.mjs) runs through node scripts/check-hosted.mjs using synthetic IPC, stripped environment and loopback. Run npm run check for concurrent isolation, sampling, policy and clock boundaries. These checks establish dispatch only. Record actual deployment, ingestion, spend and withdrawal separately.
