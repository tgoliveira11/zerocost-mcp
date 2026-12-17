> Historical survey. See the [current review](../engineering/G1.md) and [follow-up sources](OWNER-OUTREACH.md).

# G1 follow-up · 2026-12-16 BRT

Two data sessions examined the twenty additional leads. A separate reviewer compared the headline measurements against first-party pages and challenged scope, billing and time windows. An independent OSS review investigated terms and source paths. The research file contains 26 pending plan samples. The four reference-only providers remain link-only. No numeric candidates are published here. Zero complete plans have release approval.

The [approved sourcing routes](G1-SOURCES.md) remain unchanged. The review below records research leads and unresolved permissions. It does not confer rights or authorize collection.

## New source review

| Provider | Evidence to inspect | Next decision |
|---|---|---|
| [GitLab](https://docs.gitlab.com/ci/pipelines/compute_minutes/) | [Rights lead](https://github.com/gitlabhq/gitlabhq/blob/master/LICENSE) | Pin the file and license together. Assess attribution and share-alike compatibility separately from the Apache code. |
| [Deno](https://docs.deno.com/deploy/usage/) | [Rights lead](https://github.com/denoland/docs/blob/3ded386c530356ac203dafe5cc50e3ca50854377/LICENSE) | Keep notices. Require separate evidence for current numeric allowances. Do not inherit MIT onto the external pricing site. |
| [Microsoft Azure](https://learn.microsoft.com/en-us/azure/cosmos-db/free-tier) | [Rights lead](https://learn.microsoft.com/en-us/legal/termsofuse) | Find the exact current Cosmos DB source and license. Do not transfer the azure-docs license to another repository. |
| [MongoDB](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) | [Rights lead](https://www.mongodb.com/legal/terms-of-use) | Retain only the pointer until permission or a licensed source is secured. |
| [Grafana Labs](https://grafana.com/docs/grafana-cloud/learn-and-build/get-started/set-up-your-account/) | [Rights lead](https://grafana.com/legal/terms/) | Verify an explicitly licensed source separately from the Grafana product license. |
| [Sentry](https://sentry.io/pricing/) | [Rights lead](https://github.com/getsentry/sentry-docs/blob/master/LICENSE.md) | Locate a covered file, verify permitted uses and conversion date or obtain permission. |
| [PostHog](https://posthog.com/pricing) | [Rights lead](https://github.com/PostHog/posthog.com/blob/134625718d1b8cd9ac4db583c04167d958f3e43c/LICENSE) | Use only in-scope static facts with notice. Verify imported pricing data separately. |
| [Cockroach Labs](https://www.cockroachlabs.com/cockroachdb/pricing/) | [Rights lead](https://github.com/cockroachdb/docs/blob/main/LICENSE) | Hold current pricing facts pending current licensed evidence. Do not use stale archive values. |
| [Aiven](https://aiven.io/docs/products/postgresql/concepts/pg-free-tier) | [Rights lead](https://github.com/aiven/aiven-docs/blob/89dc112503b24397da4d87b4b3a1a7958d3bb1fd/LICENSE) | Review source and included free-tier disclaimer and upgrade files at the same commit. Preserve notices, license and changes. |
| [IBM Cloud](https://cloud.ibm.com/docs/Cloudant?topic=Cloudant-faq-pricing) | [Rights lead](https://www.ibm.com/legal/terms) | Do not automate or republish. Verify any more specific document grant. |
| [AWS](https://aws.amazon.com/lambda/pricing/) | [Rights lead](https://aws.amazon.com/terms/) | Do not collect from pricing pages automatically. Require a permitted source and verify redistribution terms separately. |
| [Backblaze](https://www.backblaze.com/cloud-storage/pricing) | [Rights lead](https://www.backblaze.com/company/policy/terms-of-service) | Reference only pending permission or an alternate grant. |
| [Fastly](https://www.fastly.com/documentation/guides/organizations-and-accounts/billing/account-types/) | [Rights lead](https://docs-archive.fastly.com/tos/2025/11/04/tos/) | Check current terms and exact guide permissions before extraction. |
| [DigitalOcean](https://www.digitalocean.com/pricing/app-platform) | [Rights lead](https://www.digitalocean.com/legal/terms-of-service-agreement) | Require the exact licensed source. Do not extend community tutorial permissions to pricing. |
| [Koyeb](https://www.koyeb.com/docs/reference/instances) | [Rights lead](https://www.koyeb.com/docs/legal/terms) | Check governing agreement and obtain an article-specific basis. |
| [Fly.io](https://fly.io/changelog/introducing-the-free-plan/) | [Rights lead](https://github.com/superfly/docs/blob/bf38907bc0262619a97c2e3b3c14dd48edc6f169/LICENSE) | Prefer the versioned MDX. Preserve required license and notices, disclose edits, distinguish introductory credit from recurring benefits and paid transition. |
| [Resend](https://resend.com/pricing) | [Rights lead](https://resend.com/legal/terms-of-service) | Seek an explicit reusable source or permission. |
| [Convex](https://www.convex.dev/pricing) | [Rights lead](https://github.com/convex/convex-backend/blob/main/LICENSE.md) | Review website rights and any alternative documentation separately. |
| [Honeycomb](https://www.honeycomb.io/pricing/) | [Rights lead](https://www.honeycomb.io/terms) | Confirm pricing-specific permissions or use only a pointer. |
| [Clerk](https://clerk.com/pricing) | [Rights lead](https://clerk.com/legal/website-terms) | Reference only until explicit permission or another qualifying source is available. |

## Review priorities

- [GitLab compute guide](https://github.com/gitlabhq/gitlabhq/blob/72eff6eb86eaa72b4d250c4d1c56ba6314bb8c99/doc/ci/pipelines/compute_minutes.md) and [license at the same revision](https://github.com/gitlabhq/gitlabhq/blob/72eff6eb86eaa72b4d250c4d1c56ba6314bb8c99/LICENSE). Resolve the share-alike implications for adaptations separately from the code license.
- [Aiven PostgreSQL guide](https://github.com/aiven/aiven-docs/blob/89dc112503b24397da4d87b4b3a1a7958d3bb1fd/docs/products/postgresql/concepts/pg-free-tier.md). Review the imported [disclaimer](https://github.com/aiven/aiven-docs/blob/89dc112503b24397da4d87b4b3a1a7958d3bb1fd/static/includes/free-tier-disclaimer.md) and [upgrade conditions](https://github.com/aiven/aiven-docs/blob/89dc112503b24397da4d87b4b3a1a7958d3bb1fd/static/includes/free-tier-upgrade-downgrade.md) before approval.
- [PostHog pricing documentation](https://github.com/PostHog/posthog.com/blob/134625718d1b8cd9ac4db583c04167d958f3e43c/contents/docs/product-analytics/pricing.mdx). The repository grant covers the contents directory. The page imports a pricing component. Its dynamic values require separate verification.
- [Fly.io versioned source](https://github.com/superfly/docs/blob/bf38907bc0262619a97c2e3b3c14dd48edc6f169/about/free-plan.mdx). [Current plan terms](https://fly.io/docs/about/free-plan/) supersede the older announcement for the review. Hold because automatic conversion can affect the full billing period.

## Corrections and limits

The private review uses application scope for Clerk and DigitalOcean, team scope for Convex, two independent Resend windows and monthly storage metering for Backblaze. Hold Backblaze until the byte-hour interpretation is settled. Exclude Deno from long-term recommendations pending retirement. A recurring credit alone cannot establish a hard spending cap.

The original licensed candidates still require extra checks. [Workers placement](https://developers.cloudflare.com/workers/configuration/placement/) cannot establish data residency. [Actions cache controls](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching) depend on repository configuration. [Firestore locations](https://firebase.google.com/docs/firestore/locations) and [Supabase regions](https://supabase.com/docs/guides/platform/regions) describe product regions. Verify availability on the specific free plan before counting any regional match. Vercel and Neon remain under manual factual review. Netlify, Render, Upstash and Oracle remain reference-only.

Review expiry is evaluated in UTC. Check the privately observed candidates again before 2026-12-23. A successful fetch alone cannot renew eligibility.

## Independent follow-up against ed768cd

This supplement supersedes the corresponding research leads above. Three independent sessions investigated licensing, first-party usage rules and regional scope. Their evidence supports review only. No admission, collection grant, human decision or release changed.

| Source review | Scope and next check |
|---|---|
| [Microsoft guide](https://github.com/microsoft/azure-skills/blob/a3d98746a04f9da6fcf1ec436f007876f6751bbe/skills/azure-app-onboard/prepare/references/pricing-guide-services.md) and [MIT license](https://github.com/microsoft/azure-skills/blob/a3d98746a04f9da6fcf1ec436f007876f6751bbe/LICENSE) | Review the Cosmos DB allowance fields with copyright and permission notice. Independently check [activation, exclusions and exposure](https://learn.microsoft.com/en-us/azure/cosmos-db/free-tier). The repository license cannot establish rights for Microsoft Learn. Check organizational overlap with GitHub before counting coverage. |
| [Cockroach Labs guide](https://github.com/cockroachdb/docs/blob/27e64c5d4481a3c888f8f1f61c540fcba37e0594/src/current/cockroachcloud/plan-your-cluster-basic.md) and [CC BY 4.0 license](https://github.com/cockroachdb/docs/blob/27e64c5d4481a3c888f8f1f61c540fcba37e0594/LICENSE) | Check attribution, changes and correspondence with the [current guide](https://www.cockroachlabs.com/docs/cockroachcloud/plan-your-cluster-basic). Keep PAYG exposure visible even if redistribution clears. |
| [MongoDB Atlas source](https://github.com/mongodb/docs/blob/7dd98b8a8f66837f855cbdb3cf36a6b88ffd120b/content/atlas/source/reference/free-shared-limitations.txt) | Hold publication pending an affirmative grant. Public source access alone is insufficient. |

### Scope findings and acceptance checks

- High risk of false availability. Separate the [Supabase project comparison](https://supabase.com/docs/guides/platform/billing-on-supabase) from the [organization fair-use calculation](https://supabase.com/docs/guides/platform/database-size). A project below its allowance cannot clear an organization restriction. Test with earlier high usage and a low current value.
- Check [Firestore eligibility](https://firebase.google.com/docs/firestore/pricing) after database deletion. Never multiply the allowance by the database count. Check [GitLab runner architecture](https://docs.gitlab.com/ci/runners/hosted_runners/linux/) and [identity verification](https://docs.gitlab.com/security/identity_verification/) independently of the compute reset clock.
- Restrict [Koyeb placement](https://www.koyeb.com/docs/reference/instances) to documented [region identifiers](https://www.koyeb.com/docs/reference/regions). Reject simultaneous deployment assumptions. Treat [Resend selection](https://resend.com/changelog/multi-region-for-everyone/) as [sending geography](https://resend.com/docs/dashboard/domains/regions). Reject account residency inferred from it. Avoid selectable placement claims for [Aiven](https://aiven.io/docs/products/postgresql/get-started).
- [AWS billing periods](https://docs.aws.amazon.com/aws-cost-management/latest/APIReference/API_payments_BillingPeriod.html) alone cannot establish an account entitlement. [Grafana metering](https://grafana.com/docs/grafana-cloud/platform/pricing-and-usage/metrics/) requires frequency and percentile checks. Test both before making any capacity claim.

The separate private v2 worksheet maps 153 field slots across 26 candidate records. Regional evidence remains missing in 24. The original offline preflight still reads the baseline packet. The worksheet preserves previous and proposed digests and leaves every decision pending. The local arithmetic check reproduced all 30 reference scenarios and separately checked the secondary Neon and Resend limits. Those checks establish subtraction and labeling only. The scope tests above remain acceptance requirements for real data.
