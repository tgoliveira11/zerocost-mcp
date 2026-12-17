# First-party checks for index discoveries

Review date 2026-12-17. The 25 imported offers are leads. A price page can support a counter without confirming eligibility, fees, pooling or the reset instant. The [selectors](../../scripts/index_terms.py) use fixed HTTPS addresses and visible text. They reject mismatched dimensions and conflicting matched amounts. An index change cannot supply a new fetch target. [Synthetic fixtures](../../test/test_index_terms.py) exercise every supported selector. Run `python3 -B -m unittest discover -s test -p test_index_terms.py` offline.

## Positive observations

Live HTTPS checks matched the 14 counters below. Values describe this observation only. Check the active rule and evidence dates for current values. Unless explicitly stated the reset timezone remains unresolved. An account-scoped index assumption still needs confirmation for the actual plan.

| Source | Observation | Calculation boundary |
|---|---|---|
| [Google App Engine](https://docs.cloud.google.com/appengine/docs/standard/quotas?hl=en) | 100 non-admin recipient deliveries per application per day | Count every recipient. Midnight Pacific, including daylight saving. Per-minute restrictions and Mail API eligibility apply separately. |
| [Rollbar](https://rollbar.com/pricing/) and [billing](https://docs.rollbar.com/docs/billing) | 5,000 monthly occurrences | Use occurrences in the account billing cycle anchored to signup at midnight Pacific. A grouped error item can include multiple occurrences. |
| [CloudAMQP](https://www.cloudamqp.com/plans.html) and [FAQ](https://www.cloudamqp.com/docs/faq/) | 1 million messages on Little Lemur | Shared instance counter starts again on the first day each month. Use provider-metered messages. |
| [FairValid](https://fairvalid.com/en/pricing) | 300 monthly free credits | Sum consumed credits, distinct from verification count. Reset on the signup anniversary. A general UTC footer does not establish the reset instant. |
| [Auth0](https://auth0.com/pricing) | 25,000 monthly active users, previously indexed at 7,000 | Distinct user counts cannot be added across overlapping sets. |
| [Descope](https://www.descope.com/pricing) | 7,500 monthly active users | Deduplication and reset semantics remain open. |
| [Codemagic](https://codemagic.io/pricing/) | 250 monthly build minutes for individuals, previously indexed at 500 | Check applicable machine and account class. |
| [Mailazy](https://mailazy.com/pricing.html) | 5,000 monthly emails, previously indexed at 10,000 | Check newsletter and contact restrictions. |
| [Mailtrap](https://mailtrap.io/pricing/) | 4,000 monthly live sending emails | Sandbox and daily restrictions are separate. |
| [Emaillabs](https://emaillabs.io/en/pricing/) | 300 daily emails | A separate monthly cap also applies. |
| [Postmark](https://postmarkapp.com/pricing) | 100 monthly emails for integration testing | Check the provider counter including inbound usage. |
| [anon.li](https://anon.li/pricing) | 500 monthly API requests | Exclude form submissions. |
| [Motomarks](https://motomarks.io/pricing) | 1,000 daily requests | Check which requests consume the quota. |
| [Zuplo](https://zuplo.com/pricing) | 100,000 monthly requests | Use requests separately from monetization events. |

## No comparable observation promoted

| Source | Reason |
|---|---|
| [Aserto](https://www.aserto.com/pricing) | Directory users do not establish monthly active users. |
| [Bitbucket Pipelines](https://support.atlassian.com/bitbucket-cloud/docs/manage-your-plan-and-billing/) | Need the exact free allowance, workspace scope and renewal rule together. |
| [Bugsnag](https://www.bugsnag.com/pricing) | The bounded reader could not retrieve usable pricing evidence. |
| [CircleCI](https://circleci.com/pricing/) | Up to 6,000 minutes assumes a specific resource class. A fixed monthly minute conversion would be misleading. |
| [Elastic APM](https://www.elastic.co/apm) | No matching recurring free transaction allowance established. |
| [Elastic Email](https://elasticemail.com/email-api-pricing) | The daily sending language mentions an upgrade. Verify free sending eligibility. |
| [LogBrew](https://logbrew.co/) | Log quantities do not establish the indexed error counter. |
| [Muscula](https://www.muscula.com/) | No unambiguous matching counter found. |
| [PubNub](https://www.pubnub.com/pricing/) | Transaction and user allowances do not establish a free message allowance. |
| [SendGrid](https://support.sendgrid.com/hc/en-us/articles/35270136965403-Overview-of-60-Day-Free-Trial-Plans-for-New-SendGrid-Accounts) | A time-limited trial is insufficient evidence of a recurring allowance. |
| [SparkPost](https://developers.sparkpost.com/api/) | The API describes sending limits. Pricing and exact renewal time remain unresolved. |

These 11 retain index monitoring. The monitor also checks fixed first-party pages for narrowly matched reset and aggregation declarations. These checks cannot establish the allowance itself. Treat the amounts as unconfirmed assumptions until a comparable counter is available.
