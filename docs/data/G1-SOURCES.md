# G1 source review queue

**Status on 2026-12-16 (São Paulo)** · Ten distinct candidates examined, zero independently approved. CAT-01 remains blocked. This list points to research sources for CAT-02, CAT-04 and CAT-05. No row grants usage, redistribution rights or production eligibility.

The data and OSS reviewer examined public first-party documentation manually against baseline `2058b85`. No authenticated API, scraper, account setup or service test was used. Recheck critical fields by 2026-12-23, or sooner on a terms change. The observation date does not establish a provider's effective date.

| Candidate and primary source | Locator | Independent checks needed |
|---|---|---|
| [Cloudflare · Workers Free](https://developers.cloudflare.com/workers/platform/limits/) | Requests, daily account limit | Review the account boundary, UTC reset and route failure mode. Check the [documentation license](https://github.com/cloudflare/cloudflare-docs#license). |
| [Vercel · Hobby](https://vercel.com/docs/plans/hobby) | Comparing Hobby and Pro plans, domains per project | Check the personal or non-commercial restriction in the [Hobby terms](https://vercel.com/legal/terms). Keep commercial workloads excluded pending review. |
| [Supabase · Free](https://supabase.com/docs/guides/platform/billing-on-supabase) | Plan comparison, Database Size row, Free column | Verify the database-specific project exception to general organization pooling. Check project inactivity policy. |
| [Neon · Free](https://neon.com/docs/introduction/plans) | Storage, Free plan limits | Check the second account-wide cap and [signup and duration terms](https://neon.com/pricing). |
| [Firebase · Spark](https://firebase.google.com/docs/firestore/quotas) | Free quota, Document reads | Check the free database selection, Pacific reset and [Spark billing rules](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans). Review Google’s license footer. |
| [GitHub · GitHub Free](https://docs.github.com/en/billing/concepts/product-billing/github-actions) | Included compute usage and storage, Cache storage per repository | Use the repository as the resource and the hourly peak as the measure. Check custom limits and [documentation licensing](https://github.com/github/docs#license). |
| [Netlify · Free](https://www.netlify.com/pricing/) | Included credits per month, Free column and free plan FAQs | Distinguish legacy accounts, pooled credits and the effect on other sites when credits run out. |
| [Render · Free web service](https://render.com/docs/free) | Free instance hours | Map organization to workspace. Keep build and bandwidth exposure separate from instance hours and verify idle behavior. |
| [Upstash · Redis Free](https://upstash.com/pricing/redis) | FAQ, How many databases can I create? | Distinguish the recurring Redis plan from a trial. Check throughput, storage, bandwidth and inactivity restrictions. |
| [Oracle Cloud · Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | Block Volume, combined storage in home region | Confirm the tenancy home region, boot volume consumption and any paid spillover. Exclude temporary credits. |

## Rights and data boundaries

All ten sources are pending review. Cloudflare and GitHub identify [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) for covered documentation. Google indicates the same license with exceptions in the Firestore page footer. Confirm the exact file or page, exceptions, creator, title, permanent link, attribution, license and modifications. No reuse determination has been made for the other seven sources. A code license does not settle rights to a catalog, third-party text or branding.

Treat candidate notes as local review material. Do not publish raw pages, unapproved provider records or pricing exports. Access for a manual check does not authorize automation. Before any collector work, document the allowed method, terms URL and date, rate limits, robots policy, applicable license and redistribution basis for the exact material. Prefer a permitted versioned source or structured endpoint. Retain a manual process or exclude the source when permissions are unclear.

## Promotion and removal

1. A contributor proposes one provider per change. Record the source URL and locator, retrieval date, plan and region, exact unit, reset window, pooling scope, conditions, exceptions and possible charges. Confirm contributor provenance. Record supplemental links for qualitative fields separately. Split fields into independently sourced records before promotion if they rely on different pages.
2. An independent human reviewer reopens each source and verifies the facts, effective intervals, commercial applicability, payment requirements, recurring status, overage behavior and collection and redistribution rights. Record identity, review date, commit, evidence, attribution and rationale. A missing value stays unknown. A region marked unknown cannot match a specific location. A billing hard stop for one metric cannot establish a plan-wide guarantee.
3. Quarantine missing, conflicting, stale, disputed or restricted records. No successful fetch or unchanged response renews approval automatically. If collection is prohibited, stop and exclude the record until a permitted alternative is reviewed.
4. Require explicit maintainer approval, a reviewed snapshot digest and independent QA before release. Count distinct providers with current approved plans. Reject ten plans from nine providers, nine approvals plus one pending source, or a tampered approval. Recheck freshness during rollback.
5. Use the [catalog correction form](../../.github/ISSUE_TEMPLATE/catalog-correction.md) for a public factual dispute without private evidence. Quarantine affected rules immediately, document the decision and issue a corrected snapshot. Escalate sensitive removal requests privately to the maintainer.

No provider parser has been exercised. Before automation, add synthetic fixtures for table drift, missing columns, unit changes, redirects, expired records and contradictory material as described in the [pipeline](DATA-PIPELINE.md).
