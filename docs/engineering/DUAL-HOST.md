# ZeroCost domain rollout

[ZC-229](https://tgoliveira11.atlassian.net/browse/ZC-229) · [ZC-230](https://tgoliveira11.atlassian.net/browse/ZC-230) · [ZC-232](https://tgoliveira11.atlassian.net/browse/ZC-232) · [ZC-234](https://tgoliveira11.atlassian.net/browse/ZC-234) · [ZC-236](https://tgoliveira11.atlassian.net/browse/ZC-236)

For future decisions see [commercial domain migration](ZC-239.md) and [MCP Registry publisher identity](ZC-240.md). Both are research recommendations.

## Endpoint selection

[ZC-233](https://tgoliveira11.atlassian.net/browse/ZC-233) and [ZC-235](https://tgoliveira11.atlassian.net/browse/ZC-235) · Use the currently published address in the [client setup guide](../USAGE.md). Both domains passed production verification on 2026-12-17 with release v1.4.0-rc.1. All 18 tools returned the expected REST and MCP results. The two origins served identical OpenAPI and HTML files. The Vercel address remains a direct fallback with no automatic replay.

The [release input](../../examples/public-base.mjs) selects the exact HTTPS origin for outbound setup. Browser fetches and OpenAPI stay relative. The calculator's copy field uses the reviewed absolute endpoint even on the fallback host. No header, query or environment variable selects published links. Local stdio and explicit client URLs are unchanged. Registry listings and personal sites are outside this rollout.

To roll back publication, switch the argument of selectBase from custom to legacy in the release input, run `node scripts/public-links.mjs --write`, then `npm run check` and review the changed links. The live fallback must pass verification before promoting it. Never recommend the unavailable host during an incident. Update external listings separately after owner authorization. For operations see [domain health and escalation](DOMAIN-HEALTH.md).

The [handler](../../src/http.ts) accepts both literal hosts in the Vercel production runtime regardless of which production URL Vercel prefers. Exact platform environment authorities remain available. There is no wildcard, request-driven alias selection, cross-origin trust, POST redirect or automatic replay. Use HTTPS on the default port without an explicit port in Host. A native client can omit Origin. A browser must match its own origin exactly. Send no credentials. Cookies scoped to the parent can reach the service and cause rejection. Browser API calls omit credentials. Keep personal site sessions host-only and never reuse them here.

## Cutover and verification

1. Preserve the original endpoint and the existing project. Check domain ownership, conflicting records, delegation, CAA, expected TTL, project budget and rollback access. Do not move the parent zone. Check the [production metrics setting](ZC-254.md) on each deployment. Both aliases share the same telemetry policy.
2. Release through the normal workflow. Check the deployed SHA and legacy endpoint before DNS routing. Use only the current project-issued CNAME for the exact subdomain with proxy disabled. Preserve the previous record or confirmed absence. Do not change the apex, sibling hosts or unrelated verification records.
3. Confirm authoritative resolution, Vercel association, certificate chain, SAN, expiry and renewal on both hosts. Verify same-origin browser behavior and denial of cross-origin and credential-bearing requests at the edge. Confirm direct responses without redirects. An offline pass cannot certify edge normalization.
4. With traffic and budget clearance, compare independent sessions on both origins. Run `node scripts/verify-demo.mjs https://zerocost-mcp.vercel.app` and `node scripts/verify-demo.mjs https://zerocost.tgoliveira11.tech` against the released checkout in separate allowance windows. The verification suite issues many requests. Do not load-test public rate limits. Check inventory, catalog identity, warnings, coverage and MCP results. Investigate mismatches before changing canonical links.
5. Switch clients explicitly using the same paths and a new transport session. Keep the working legacy client configuration for rollback. Never copy cookies or session IDs between origins.

## Rollback

Halt publication on either host failing checks. Restore legacy client URLs, reverse only the scoped DNS change and retain the custom binding until prior TTLs expire and public resolution confirms it is safe to remove. Verify the legacy endpoint before rolling back application code. Avoid restoring an older build whose environment rejects the current primary host. No identity, fleet limit, billing or telemetry policy changes are required by this patch.
