# Public discovery and privacy

ZC-241 · DISC-100. The [overview](https://zerocost.tgoliveira11.tech/about) supersedes the earlier calculator indexing proposal. Only the exact custom host and /about route receive the discovery policy. The calculator remains at / with its original protections. Existing client URLs and both MCP aliases are unchanged.

## Crawl and indexing

The generated robots.txt advertises the sitemap. Crawlers may read exclusion headers. The sitemap contains only the overview, whose canonical link points to the same URL. The fallback host, direct HTML path, calculator, provider and status pages, documents, REST and MCP retain noindex, nofollow. Robots directives cannot enforce authorization or guarantee search placement.

## Optional measurement

The overview has no inputs, account or session handling. Keep it public and separate from sensitive content. Its dedicated CSP restricts the external script to Google's tag loader and permits analytics connections only. The other application pages retain their existing hash policy. No Google script loads before a visitor chooses Allow this view. Decline, framing, noncanonical URLs, query strings, fragments, incoming referrers, readable cookies, Do Not Track and Global Privacy Control suppress the tag. The page never stores the choice. Browser JavaScript cannot inspect HttpOnly cookies. If authentication is introduced, disable this integration until the server enforces isolation.

One explicit page view uses a fixed URL and title and an empty referrer. Automatic page views, Google signals, personalization and ad and analytics storage are disabled. Keep enhanced measurement, signals, cross-domain linking and user-provided data collection off in the dedicated property. The external SDK can still transmit technical metadata and consent pings after opt-in. Google sees the network address. Never promise anonymity or complete traffic counts.

## Operator checks

Regenerate headers with `python3 -B scripts/vercel-build.py --config`. Test with intercepted requests and no live Analytics events. Verify the deployed canonical, sitemap, robots and header scope on both hosts before submitting a sitemap. Search submission and Analytics administration are separate owner actions. Do not change DNS, budgets or Registry settings here. Roll back the feature through the reviewed release process, restoring the previous header policy and removing the overview links and sitemap together.
