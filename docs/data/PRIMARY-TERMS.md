# Monthly meter evidence

Observed on 2026-12-17 using the public HTML reader. The [selectors](../../scripts/primary_terms.py) emitted eight monthly observations from nine first-party URLs. They identify the period for an existing additive meter. A billing cycle can have an account-specific anchor. A calendar month alone does not establish a timezone. Usage should include the entire relevant pool and come from the same period.

| Provider and source | Observable fact | Remaining qualification |
| --- | --- | --- |
| [AWS Lambda](https://aws.amazon.com/lambda/pricing/) and [AWS BillingPeriod](https://docs.aws.amazon.com/aws-cost-management/latest/APIReference/API_payments_BillingPeriod.html) | Monthly requests use a free allowance in the bill. AWS represents calendar billing periods with UTC midnight boundaries. | UTC is a billing-period inference. Confirm account eligibility and excluded meters. |
| [Cockroach Labs](https://docs.cockroachlabs.com/docs/cockroachcloud/plan-your-cluster-basic) | Monthly billing-cycle pool shared across Basic clusters. | Use the eligible organization’s benefit consumption in USD. |
| [Fastly](https://www.fastly.com/documentation/guides/organizations-and-accounts/billing/about-the-charges-on-your-bill/) | Free-tier excess is tracked by billing period. | Confirm the service order and billing boundary. |
| [Fly.io](https://docs.fly.io/about/free-plan) | Card-backed Free plan allowance renews on the first of the month. | Automatic upgrade may charge the full month. The legacy waiver is separate. |
| [GitLab](https://docs.gitlab.com/ci/pipelines/compute_minutes/) | Namespace balance resets on the first day. | Apply runner cost factors and separate purchased minutes. |
| [Netlify](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/) | Plan credits renew per billing cycle. | Additional credits can have different expirations. |
| [Render](https://render.com/docs/free) | Workspace allowance is per calendar month. | Sum running instance hours only. |
| [Resend](https://resend.com/docs/knowledge-base/account-quotas-and-limits) | Monthly sending quota follows a billing cycle. | Daily UTC boundary does not establish the monthly timezone. Count sent and received emails and individual recipients. |

## Unresolved terms

| Source | Why direct automatic balance inference is unsafe |
| --- | --- |
| [Backblaze](https://www.backblaze.com/cloud-storage/pricing) | Monthly storage depends on byte-hours. A single storage reading is insufficient. |
| [Clerk](https://clerk.com/pricing) | Retained users require distinct identities and qualification, not sign-in totals. |
| [Convex](https://docs.convex.dev/production/state/limits) | The monthly function-call allowance needs a team-specific reporting interval. |
| [Deno](https://deno.com/deploy/pricing) | The pricing counter does not establish the precise renewal boundary. |
| [DigitalOcean](https://docs.digitalocean.com/products/app-platform/details/pricing/) | Each app contributes to a team-wide transfer pool. Per-app subtraction alone cannot reproduce the team balance. |
| [Grafana Labs](https://grafana.com/pricing/) | A single series count does not establish the billing statistic. The HTML observation was also unavailable in this run. |
| [Honeycomb](https://www.honeycomb.io/pricing) | The monthly event quantity does not specify a verified reset zone. |
| [PostHog](https://posthog.com/pricing) | Monthly renewal is explicit. The observed pricing page does not establish the exact boundary. |

Run `python3 -B -m unittest discover -s test -p 'test_primary_terms.py'` for synthetic checks of visibility, meter identity, missing evidence and competing period scopes.
