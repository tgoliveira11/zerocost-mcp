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

The following notes describe the initial investigation before the owner decision below. Cloudflare and GitHub identify [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) for covered documentation. Google indicates the same license with exceptions in the Firestore page footer. Confirm the exact file or page, exceptions, creator, title, permanent link, attribution, license and modifications. No reuse determination has been made for the other seven sources. A code license does not settle rights to a catalog, third-party text or branding.

Treat candidate notes as local review material. Do not publish raw pages, unapproved provider records or pricing exports. Access for a manual check does not authorize automation. Before any collector work, document the allowed method, terms URL and date, rate limits, robots policy, applicable license and redistribution basis for the exact material. Prefer a permitted versioned source or structured endpoint. Retain a manual process or exclude the source when permissions are unclear.

## Promotion and removal

1. A contributor proposes one provider per change. Record the source URL and locator, retrieval date, plan and region, exact unit, reset window, pooling scope, conditions, exceptions and possible charges. Confirm contributor provenance. Record supplemental links for qualitative fields separately. Split fields into independently sourced records before promotion if they rely on different pages.
2. An independent human reviewer reopens each source and verifies the facts, effective intervals, commercial applicability, payment requirements, recurring status, overage behavior and collection and redistribution rights. Record identity, review date, commit, evidence, attribution and rationale. A missing value stays unknown. A region marked unknown cannot match a specific location. A billing hard stop for one metric cannot establish a plan-wide guarantee.
3. Quarantine missing, conflicting, stale, disputed or restricted records. No successful fetch or unchanged response renews approval automatically. If collection is prohibited, stop and exclude the record until a permitted alternative is reviewed.
4. Require explicit maintainer approval, a reviewed snapshot digest and independent QA before release. Count distinct providers with current approved plans. Reject twenty plans from nineteen providers, nineteen approvals plus one pending source, or a tampered approval. Recheck freshness during rollback.
5. Use the [catalog correction form](../../.github/ISSUE_TEMPLATE/catalog-correction.md) for a public factual dispute without private evidence. Quarantine affected rules immediately, document the decision and issue a corrected snapshot. Escalate sensitive removal requests privately to the maintainer.

No provider parser has been exercised. Before automation, add synthetic fixtures for table drift, missing columns, unit changes, redirects, expired records and contradictory material as described in the [pipeline](DATA-PIPELINE.md).

## Approved G1 acquisition policy

Owner approval on 2026-12-16 covers G1-D01 through G1-D08. The same decision raises the CAT-01 threshold from ten to **at least twenty distinct providers**. This supersedes the size stated in the historical G0 ballot. The original ten providers stay in scope. Approval of a sourcing route is separate from independent approval of a complete, current plan.

| Decision | Scope | Treatment |
|---|---|---|
| G1-D01 | Cloudflare, Firebase, GitHub | Licensed source. Approved for the specific documentation identified below with attribution. |
| G1-D02 | Supabase | Conditional licensed source. Restrict to the repository file below. Confirm license scope and notices before admission. |
| G1-D03 | Independent factual record | Manual original factual summary only, with a documented collection and redistribution basis and individual review. No inferred permission. |
| G1-D04 | Vercel, Neon | Retain both for independent factual research. No automatic collection or inclusion while rights remain unsettled. |
| G1-D05 | Netlify, Render, Upstash, Oracle Cloud | Reference only. Preserve official links and review reminders. Include all four in scenario arithmetic using explicitly supplied reference amounts. Require validation and retain the source links. Never promote these inputs to verified coverage or collect restricted pages automatically. |
| G1-D06 | Additional providers | Expand the queue without dropping original sources. Prioritize reusable first-party documentation. |
| G1-D07 | Coverage | Count each canonical provider once, with a current independently approved recurring plan. No trial-only, unknown recurring status, pending, stale, disputed, reference-only or synthetic entries. |
| G1-D08 | Provenance | Record source revision, link, author, license or rights basis, attribution, modifications, independent reviewer, date and decision bound to the normalized digest. |

### Evidence for the initial sourcing decisions

- Cloudflare and contributors, [Workers limits](https://github.com/cloudflare/cloudflare-docs/blob/ac27cafcef74a056c59b480295bb2009798a6f16/src/content/docs/workers/platform/limits.mdx), [documentation terms](https://github.com/cloudflare/cloudflare-docs/blob/ac27cafcef74a056c59b480295bb2009798a6f16/README.md#license-and-legal-notices). Model the account pool and UTC reset.
- Google, [Firestore usage and limits](https://firebase.google.com/docs/firestore/quotas), revision observed 2026-12-16. Follow the [modified content policy](https://developers.google.com/terms/site-policies). Check Pacific reset and database selection separately.
- GitHub and contributors, [Actions billing](https://github.com/github/docs/blob/c72952f0092799b95e55dac70aa51fa5c98b2f6a/content/billing/concepts/product-billing/github-actions.md), [content license](https://github.com/github/docs/blob/c72952f0092799b95e55dac70aa51fa5c98b2f6a/README.md#license). Normalize the binary cache unit to GiB while retaining the original notation and hourly peak semantics.
- The first three use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) for covered material. Retain source titles, creators, links, notices and a description of changes. Exclude marks and third-party assets.
- Supabase, [billing guide](https://github.com/supabase/supabase/blob/7b5b05402ee7867e8a04368d9e8469fd1543dc48/apps/docs/content/guides/platform/billing-on-supabase.mdx) and [repository license](https://github.com/supabase/supabase/blob/7b5b05402ee7867e8a04368d9e8469fd1543dc48/LICENSE). Check Apache-2.0 section 4 obligations and project scope.
- Revisit [Vercel terms](https://vercel.com/legal/terms) and the [Neon website repository](https://github.com/neondatabase/website) before any factual entry. Reassess [Netlify](https://www.netlify.com/legal/terms-of-use/), [Render](https://render.com/terms), [Upstash](https://upstash.com/trust/terms) and [Oracle](https://docs.oracle.com/en-us/iaas/Content/legalnotices.htm) permissions manually.

## Expansion queue

Twenty additional leads identified on 2026-12-16. See the [follow-up review](G1-AUDIT.md) for updated evidence. These are research pointers only. No terms, service eligibility, numeric quotas or monitoring permissions have been approved for these leads. First resolve organizational aliases, recurring status, source permissions and possible charges. Never count a different product name alone as a new provider.

| Potential provider and official source | Capability | First question for review |
|---|---|---|
| [GitLab](https://docs.gitlab.com/ci/pipelines/compute_minutes/) | CI | Review namespace pooling and [documentation share-alike conditions](https://github.com/gitlabhq/gitlabhq/blob/master/LICENSE). |
| [Deno](https://docs.deno.com/deploy/usage/) | Edge compute | Hold for the [announced retirement](https://deno.com/deploy/pricing). |
| [Microsoft Azure](https://learn.microsoft.com/en-us/azure/cosmos-db/free-tier) | Document database | Check opt-in, eligible configurations, organizational independence and spillover. |
| [MongoDB](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) | Managed database | Separate recurring clusters from promotional offers. |
| [Grafana Labs](https://grafana.com/docs/grafana-cloud/learn-and-build/get-started/set-up-your-account/) | Observability | Separate trial from ongoing Free access. |
| [Sentry](https://sentry.io/pricing/) | Error monitoring | Check account eligibility and metering. |
| [PostHog](https://posthog.com/pricing) | Analytics | Check card-enabled features and [content exclusions](https://github.com/PostHog/posthog.com/blob/master/LICENSE). |
| [Cockroach Labs](https://www.cockroachlabs.com/cockroachdb/pricing/) | Distributed SQL | Review monthly allowance and overages. |
| [Aiven](https://aiven.io/docs/products/postgresql/concepts/pg-free-tier) | PostgreSQL | Check inactivity policy. |
| [IBM Cloud](https://cloud.ibm.com/docs/Cloudant?topic=Cloudant-faq-pricing) | Document database | Check Lite plan limits and behavior at capacity. |
| [AWS](https://aws.amazon.com/lambda/pricing/) | Functions | Separate recurring Lambda allowances from [time-limited account benefits](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier.html). |
| [Backblaze](https://www.backblaze.com/cloud-storage/pricing) | Object storage | Evaluate egress and operations independently. |
| [Fastly](https://www.fastly.com/documentation/guides/organizations-and-accounts/billing/account-types/) | Edge compute | Check automatic billing and possible refusal controls. |
| [DigitalOcean](https://www.digitalocean.com/pricing/app-platform) | Static hosting | Check component types and bandwidth. |
| [Koyeb](https://www.koyeb.com/docs/reference/instances) | Application hosting | Review organization pool, sleep and use restrictions. |
| [Fly.io](https://fly.io/changelog/introducing-the-free-plan/) | Compute | Prioritize the current [Free plan documentation](https://fly.io/docs/about/free-plan/) over the announcement. |
| [Resend](https://resend.com/pricing) | Transactional email | Compare daily and monthly windows. |
| [Convex](https://www.convex.dev/pricing) | Application backend | Verify regional pooling and plan selection. |
| [Honeycomb](https://www.honeycomb.io/pricing/) | Observability | Check event volume and retention. |
| [Clerk](https://clerk.com/pricing) | Authentication | Verify user definitions, add-ons and billing triggers. |

The [monitor profile](../../agents/catalog-monitor.md) describes the proposed G5 process for expanding and maintaining these queues. No recurring execution has been activated.

The [source queue](../../data/source-queue.json) contains only identities, links, acquisition routes and review states. A null route means unassessed. The queue is neither a fetch allowlist nor an approval ledger. Reviewers must verify the canonical organization ID for each decision. Multiple brands under the same reviewed organization count once.

## Owner approval of G1-D09 through G1-D16

The owner approved these decisions against e11de5f and designated the owner as the human reviewer through project chat. G1 stays open. This section supersedes earlier research counts and routes. No real plan, release, deployment, external service purchase or scheduled collection is approved.

| Decision | Approved scope |
|---|---|
| G1-D09 | Keep all 30 providers in scenario arithmetic. The [queue](../../data/source-queue.json) records the current routes. Three source approvals remain in force. |
| G1-D10 | Prepare conditional licensed records for Supabase, GitLab, Aiven, Microsoft Azure, Cockroach Labs and Fly.io. Verify file scope, dependencies, notices and attribution before admission. |
| G1-D11 | Research original factual records for Vercel, Neon, Grafana Labs, Sentry, PostHog, DigitalOcean, Koyeb, Resend, Convex, Honeycomb and Clerk. All remain on hold pending individual rights checks. |
| G1-D12 | Retain Netlify, Render, Upstash, Oracle Cloud, MongoDB, IBM Cloud and Backblaze as references. Apply extra cautions to AWS, Fastly and Deno. All ten require caller-supplied limits and validation. |
| G1-D13 | Warn about cards, excess charges, automatic billing and lifecycle risks as applicable. Positive arithmetic never proves cost eligibility. |
| G1-D14 | Research up to 50 providers. Keep the [additional leads](G1-LEADS.md) separate from the 30 scenario providers pending evaluation. Count only independently approved recurring plans from at least 20 distinct organizations. |
| G1-D15 | Individual permission inquiries are authorized without financial or contractual commitments. Track replies privately. Silence conveys no permission. |
| G1-D16 | The owner may review agent-authored records in chat and decide final publication separately. Preserve independent agent review and the [human decision procedure](../engineering/RELEASE-REVIEW.md). |

Before G1-B01, the private working set contained 20 candidates and 120 field checks. Earlier research sheets are archival. Verify canonical ownership before counting GitHub and Azure. No candidate has completed human review.

The [owner correspondence decision](OWNER-OUTREACH.md) supersedes G1-D15 for sending messages.

## G1-D17 through G1-D20 · Owner decision on 2026-12-17

The owner approved these decisions in project chat against 0500278. G1 remains open for rights, independent review, human plan decisions and separate approval of the release digest. No deployment or paid activity is authorized.

| Decision | Approved behavior |
|---|---|
| G1-D17 | Accept all 20 [G1-B01 research dispositions](G1-B01.md), including their restrictions, bound to manifest SHA-256 `5e5322dd18be40718938853d42de926ae39f0936ccf1bbb524a989b56d8c86ee`. Preserve original digests. Recompute and review any changed record. |
| G1-D18 | Add [Turso](https://turso.tech/pricing) as candidate 21. Use a held independent factual record pending rights and scope review. The [documentation license](https://github.com/tursodatabase/turso-docs/blob/fa4dfe27d86fc52fb11914bc4fb9eb180d3701a3/LICENSE) does not establish coverage of the pricing page. Check the [organization usage API description](https://github.com/tursodatabase/turso-docs/blob/fa4dfe27d86fc52fb11914bc4fb9eb180d3701a3/api-reference/openapi.json) separately. |
| G1-D19 | Accept a single region marker of `unknown`, `automatic` or `not-applicable`. No marker may be combined with a location or match a geographic filter. Require reviewed regional evidence even for a marker. |
| G1-D20 | Accept explicit `unknown` reset zones and `pending` aggregation. Return the reviewed limit with a warning and null balance for the affected rule. Do not infer UTC, reset dates, forecasts or available capacity. Explicit caller inputs remain reference arithmetic only. |

The 31 scenario providers include ten reference-only entries. The 21 candidates span at most 20 groups, counting GitHub and Azure once. The discovery inventory remains at 50. Publication requires confirmed identities, valid evidence and a separate human decision. Existing source grants remain unchanged.
