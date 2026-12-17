# On-demand domain check · ZC-237

From a checkout with the repository's Node version, run this command once when checking the service or before changing published links.

```sh
node scripts/domain-health.mjs
```

No account, installation, paid monitoring plan, cron job or Vercel function invocation is needed. Run on an existing machine with included network access. The check uses the system DNS resolver, opens one authenticated TLS connection to each public host without an HTTP request and reads public [IANA bootstrap data](https://data.iana.org/rdap/dns.json) and the listed .tech registry over HTTPS. Those services can observe the caller's network address. Only the signal states and dates are printed. No credentials, raw registry records, application payloads or external notifications are saved by the tool.

## Interpreting results

| Exit | State | Operator action |
|---|---|---|
| 0 | Healthy | Record the UTC observation and review the individual dates. |
| 1 | Warning | At most 21 days of certificate validity or 30 days of registration remain. Ask the project or domain owner to confirm renewal before the seven-day boundary. |
| 2 | Critical | At most seven days remain, a certificate fails validation or DNS is missing or conflicts. Suspend link migration. Escalate immediately to the project and zone owners. Use the [rollback procedure](DUAL-HOST.md#rollback) after checking the fallback independently. |
| 3 | Unknown | Review connectivity, resolver replies, registry availability and bootstrap changes. Recheck manually before making an availability claim. |

Critical takes precedence over warning, then unknown. Inspect every signal even on a nonzero exit. Treat reports older than 24 hours, future timestamps and conflicting observations as unknown for current decisions. Never suppress an independent critical finding. For handoff share only the alias role, signal, severity and UTC time with the owner. Record a new incident update only when state changes. Confirm recovery independently on both endpoints. A renewal purchase, DNS change or new service requires separate authorization.

The expected CNAME is pinned to this project's assigned target. A change requires an independently verified Vercel assignment and a reviewed update. Only one resolver perspective and one negotiated certificate per hostname are checked. This command does not verify the Vercel control plane, wildcard records, all network locations, app behavior, registrar auto-renew settings or future renewals. Use a read-only project domain inventory and authoritative DNS answers before a cutover. Keep production functional checks separate because they can consume budget.

## Recorded production observation

At 2026-12-17 19:48:51 UTC the command returned exit 0. The configured CNAME matched and both hostnames passed chain and hostname checks. The custom certificate listed an expiry of 2027-03-17 18:42:56 UTC and the legacy certificate on 2027-01-29 11:46:09 UTC. The parent registry reported expiration on 2027-04-27 23:59:59 UTC. These dates describe that one observation. Run the command again for a current decision.

Run `node --test test/domain-health.test.mjs` for offline threshold and failure checks. No live monitoring runs in CI.
