# ZeroCost domain rollout

[ZC-229](https://tgoliveira11.atlassian.net/browse/ZC-229) · [ZC-230](https://tgoliveira11.atlassian.net/browse/ZC-230) · [ZC-232](https://tgoliveira11.atlassian.net/browse/ZC-232) · [ZC-234](https://tgoliveira11.atlassian.net/browse/ZC-234) · [ZC-236](https://tgoliveira11.atlassian.net/browse/ZC-236)

## Endpoint selection

Keep existing clients on `https://zerocost-mcp.vercel.app/mcp`. The parallel hostname `zerocost.tgoliveira11.tech` requires a dual-host release, DNS, a trusted certificate and live verification before recommending it. A verified Vercel project binding alone proves none of these. Keep public examples on the original origin during rollout.

The [handler](../../src/http.ts) accepts both literal hosts in the Vercel production runtime regardless of which production URL Vercel prefers. Exact platform environment authorities remain available. There is no wildcard, request-driven alias selection, cross-origin trust, POST redirect or automatic replay. Use HTTPS on the default port without an explicit port in Host. A native client can omit Origin. A browser must match its own origin exactly. Send no credentials. Cookies scoped to the parent can reach the service and cause rejection. Browser API calls omit credentials. Keep personal site sessions host-only and never reuse them here.

## Cutover and verification

1. Preserve the original endpoint and the existing project. Check domain ownership, conflicting records, delegation, CAA, expected TTL, project budget and rollback access. Do not move the parent zone. The release-bound [metrics pilot](ZC-254-pilot.md) cannot transfer to a new release. Wait for expiry unless the owner accepts ending it early.
2. Release through the normal workflow. Check the deployed SHA and legacy endpoint before DNS routing. Use only the current project-issued CNAME for the exact subdomain with proxy disabled. Preserve the previous record or confirmed absence. Do not change the apex, sibling hosts or unrelated verification records.
3. Confirm authoritative resolution, Vercel association, certificate chain, SAN, expiry and renewal on both hosts. Verify same-origin browser behavior and denial of cross-origin and credential-bearing requests at the edge. Confirm direct responses without redirects. An offline pass cannot certify edge normalization.
4. With traffic and budget clearance, compare independent sessions on both origins. Run `node scripts/verify-demo.mjs https://zerocost-mcp.vercel.app` and `node scripts/verify-demo.mjs https://zerocost.tgoliveira11.tech` against the released checkout in separate allowance windows. The verification suite issues many requests. Do not load-test public rate limits. Check inventory, catalog identity, warnings, coverage and MCP results. Investigate mismatches before changing canonical links.
5. Switch clients explicitly using the same paths and a new transport session. Keep the working legacy client configuration for rollback. Never copy cookies or session IDs between origins.

## Rollback

Halt publication on either host failing checks. Restore legacy client URLs, reverse only the scoped DNS change and retain the custom binding until prior TTLs expire and public resolution confirms it is safe to remove. Verify the legacy endpoint before rolling back application code. Avoid restoring an older build whose environment rejects the current primary host. No identity, fleet limit, billing or telemetry policy changes are required by this patch.
