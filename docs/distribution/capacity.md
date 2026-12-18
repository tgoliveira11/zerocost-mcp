# Public distribution capacity decision

**HOLD every new channel.** ZC-210 · DISC-070 · Source 2ad3e41. ZC-155 is cancelled. Its missing financial safeguard remains a hard dependency. Keep ZC-211 and ZC-212 gated. A reviewed listing draft, an existing deployment and a project pause cannot authorize expansion. [ZC-62 / REL-08](../../planning/TRACEABILITY.csv) retains publication authority.

## Security and financial evidence

| Input | Finding and residual risk |
| --- | --- |
| [ZC-60 / REL-06](../engineering/HARDENING.md) | Local hardening evidence is release-specific. Require current artifact integrity, rollback evidence and resolution of critical or high findings before promotion. |
| [ZC-151](../engineering/ZC-151-hosted.md) and [ZC-154](../engineering/ZC-154.md) | The earlier instance-only analysis cannot describe today's shared peer and [operation quotas](../engineering/OPERATIONS.md). Check both aliases, direct ingress and the same release. Shared networks compete for one allowance. Distributed traffic still consumes ingress and coordination. |
| [ZC-152](../../test/concurrency.test.ts) and [ZC-153](../engineering/ZC-153.md) | Concurrency controls limit parallel work per instance. Tool limits bound individual inputs, work and outputs. Neither caps total transfer, retries or instance fan-out. |
| [ZC-61 / REL-07](../../planning/TRACEABILITY.csv), [ZC-155](../engineering/FINANCIAL-SOURCE.md) and [ZC-254](../engineering/ZC-254.md) | Shared credits, delayed bills, telemetry and unrelated consumption leave residual spend unknown. A stale usage export or a successful reservation cannot prove spare capacity. No current account or hosted evidence was collected here. |

## Reproduce offline

Run `node scripts/capacity.mjs` and `node --test test/capacity.test.mjs` from the repository root. The [model](../../scripts/capacity.mjs) accepts no CLI inputs. These synthetic examples use no account values or operational thresholds.

| One minute | Sessions / instances | HTTP requests | Requests per intended tool | Tool attempts denied | Response bytes | Coordinator attempts |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Baseline | 10 / 1 | 50 | 2.5 | 0 | 112,640 | 50 |
| Surge | 100 / 20 | 700 | 3.5 | 300 | 793,600 | 1,000 |
| Missing usage | 10 / 2 | 50 | 2.5 | 0 | 112,640 | 50 |
| Delayed billing | 100 / 20 | 700 | 3.5 | 300 | 793,600 | 1,000 |

Each client initializes, sends the initialized notification, lists tools and intends two calls. The surge adds one retry per tool. This models adverse client behavior. Never replay failed calls automatically. With even routing, a simultaneous surge starts five sessions per instance and offers 35 requests per instance over the minute. Hot instances can reject earlier.

Assume each control message returns 1 KiB on average, an admitted tool 4 KiB and a denial 256 bytes. Denials are scenario inputs. Assume one coordinator call per request plus a separate export reservation on every denied tool. Up to 400 counter attempts remain in the surge. During a hypothetical 15-minute billing delay, continued demand could hide 10,500 requests and 11,904,000 response bytes at this mix. Real daily throttling can change that mix. The calculation excludes headers, inputs, static traffic, scans, CPU and storage. It provides neither a forecast nor a safety ceiling.

## Restriction and recovery

- On missing or delayed evidence, unresolved abuse, routing drift or a private threshold breach, stop promotion. The release operator should escalate to the owner, suspend new referrals and restore the previous exposure policy through approved rollback. Preserve existing protections and direct users to [local operation](../USAGE.md). Keep identifiers, defensive thresholds and account data private.
- Require the owner to resolve or formally replace the cancelled dependency and designate stop authority. FinOps must independently verify shared post-reserve headroom for peak traffic, retries, delayed charges and other workloads across the billing window. Compare invoices with and without each proposed channel. Unknown or positive incremental cost keeps the hold.
- Require independent security review, QA, evidence of working stop and recovery controls and explicit owner authorization before reconsidering one channel at a time. Repeat the assessment after each change. No fixture can clear the hold, alter service limits or authorize paid probes.

At 300 control attempts per minute a fresh 2,000 daily control allowance can bind during minute seven. The 15-minute projection is offered demand under fixed assumptions. The extra export attempts assume coordinator denials. Earlier rejection changes the mix.

Before official publication include [automatic directory traffic](directories.md). One hourly checker implies 24 sessions per day. At three control messages per session that alone would add 72 daily requests. Additional discovery, retries and other consumers remain unbounded. No live checker was enabled or measured.
