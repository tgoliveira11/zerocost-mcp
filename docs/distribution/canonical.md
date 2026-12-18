# One public page for people

ZC-241 · DISC-100 · Proposal for equivalent pages only. ZC-235 selected the [calculator](https://zerocost.tgoliveira11.tech/) in the [published overview](https://github.com/tgoliveira11/zerocost-mcp/blob/v1.9.0-rc.1/README.md). Propose this single HTML head element for both equivalent calculator pages after review.

```html
<link rel="canonical" href="https://zerocost.tgoliveira11.tech/">
```

Keep the legacy calculator reachable. Never use an HTTP redirect to deduplicate MCP, change Origin checks or apply this hint to /mcp, REST, documentation or unrelated pages. [Host tests](../../test/domain.test.ts) and the [release](https://github.com/tgoliveira11/zerocost-mcp/releases/tag/v1.9.0-rc.1) support this selection. The [dated two-host check](https://github.com/tgoliveira11/zerocost-mcp/actions/runs/50200835771) tested the release on December 18, 2026 UTC. That does not prove current page equivalence, reputation, indexing or search ranking.

**HOLD external listings.** Before enabling metadata, the release operator must verify alias ownership, TLS and routing, compare both rendered calculator pages and review the [domain runbook](../engineering/DOMAIN-HEALTH.md). Security reviews reputation reports, certificate anomalies and unexpected destinations. Documentation reviews link consistency. The project owner decides whether to resume after independent review and the [distribution gate](../../planning/ZC-132.md). A missing check or reputation concern keeps listings paused. Withdraw proposed links, preserve evidence and have the release operator restore the last reviewed HTML through the approved release path if a change was deployed. Never redirect clients to an unverified fallback.

This proposal makes no network requests. No crawler, paid SEO tooling, domain purchase or listing submission is authorized. Require separate cost evidence and approval for promotion. The existing hosting pause cannot guarantee free traffic.

## Editorial checks for ZC-213 and ZC-216

- Keep [noindex, nofollow](../../vercel.json) on both hosts pending separate authorization. Check rendered tags and HTTP headers together for duplicate indexing and conflicts before any change.
- Publish no sitemap now. A future reviewed sitemap may include only the canonical, indexable calculator URL. Exclude the fallback host, REST and MCP.
- Check proposed structured data against visible product name, release status and canonical URL. Omit ratings, savings, prices and endorsements without evidence.
- Report suspected abuse privately to the owner via the [security policy](../../SECURITY.md) with minimal redacted evidence. Never probe the public service.
- The personal portfolio can link to the project as a separate editorial entry. It does not host the service or share its canonical URL. No portfolio edits or search submissions here.
