# Distributed controls · ZC-155 and ZC-244

Financial mode is dormant. [Operation limits](OPERATIONS.md) are a separate policy with no financial recovery rights. No fleet settings are required for the existing service. The [private Worker](../../coordinator/README.md) and the local operator CLI use the same [policy](../../scripts/fleet-policy.ts). Only a single authoritative ledger may be used for a deployment. Never use a local file in a serverless function, or run two ledgers for the same budget.

See [billing source reconciliation](FINANCIAL-SOURCE.md) for the private operator command and limits of current provider evidence.

## Evidence and recovery

An authenticated reader submits a strict fleet observation with scope fleet, approved and measured true, positive increasing epoch, observedAt, expiresAt and periodEnd (all times Unix milliseconds). Use the oldest underlying measurement time. The window must be positive, no longer than 300,000 ms and contained within the allocation period. A newly fetched billing page does not establish measurement freshness. A trusted collector must verify the sources and conservative bounds independently of the schema.

Each resources entry (compute, requests, transfer, logging, telemetry, storage, automation, shared) and exports entry (points, compute, queryBytes, shared) holds integer limit, used and cost. Limit is positive safe capacity after reserve. Used is nonnegative cumulative external consumption. Cost is a positive upper bound per grant. Include the cost of coordination, in-flight work, requests before admission, denied traffic, provider lag and other tenants' use of shared credit. Define a single unit per dimension across both sections. Use the same currency scale for shared and the same point units for telemetry and points. Reserve externally for scans that do not pass through this service. Never count a provider refresh as a refund. If measurements overlap debits, conservative double counting can stop the service early. Do not supply invented costs or timestamps.

The fleet peak uses the highest utilization of any resource. Service and export reservations both debit compute, telemetry and shared capacity. Export sublimits never add spending power. The policy rejects in-period cap increases, cost reductions, consumption regressions and changes of period end. Counters persist on refresh and recovery. Requests at 70% alert and stop exports, 85% restricts service to discovery, 95% suspends guarded work. Export exhaustion alone leaves the service running within its own limits. Reservations stop two seconds before expiry. Stale, absent or invalid evidence suspends. The application returns 503 for a denied guarded operation. Health probes bypass admission. Unreachable storage denies new grants. It cannot write a durable incident during a total outage. Treat outages as operational holds.

Initial state and period rotation are suspended. Recovery needs two consecutive increasing observations below 70% made strictly after the last detected fault, both still fresh, plus owner confirmation of that exact pair. No automatic recovery. If cumulative consumption cannot fall below the threshold, wait for period close. Archive status, reconcile provider lag, confirm outstanding work is covered in the next period and rotate only after periodEnd. An owner rotation discards the prior counters and requires a new pair and owner recovery. Never delete the live ledger to reset a balance.

## Application boundary

The hosted client uses only production configuration. Leave ZEROCOST_FLEET, ZEROCOST_FLEET_ORIGIN and ZEROCOST_FLEET_TOKEN absent. Partial or malformed settings deny reservations. For a future authorized integration, pin the exact approved TLS endpoint first. The current client accepts the exact zerocost-fleet Worker name under a configured workers.dev account subdomain. Verify ownership and pin the account before supplying the reservation-only token. No public route is part of staging. The explicit mode is enforce-v1. Use a separate release review before activation.

The client submits only a class and random response challenge with a reservation-only credential. It never forwards request identities or tool arguments. The coordinator sees platform network metadata. No redirects, body, retries or refunds. The 1,200 ms client bound is shorter than the expiry margin. A service grant precedes guarded dispatch. The first eligible observation then requests a separate export grant via the SDK lifetime extension. Rejected traffic may request an export alone. The coordinator rechecks the current state on every debit. A committed grant is consumed even on timeout or downstream failure. Later suspension cannot cancel work already admitted. A denied export must not change application results. Without fleet configuration the existing [production counter](ZC-254.md) remains unchanged.

## Local durable operation

Use an absolute path in a private operator directory outside the checkout. On POSIX create that directory with mode 0700. The file is created once with mode 0600. Protect backups and prevent untrusted local access.

```sh
node scripts/fleet-service.ts init "$DB"
node scripts/fleet-service.ts ingest "$DB" < "$MEASUREMENT"
node scripts/fleet-service.ts status "$DB"
node scripts/fleet-service.ts recover "$DB" "$FIRST_EPOCH" "$SECOND_EPOCH"
node scripts/fleet-service.ts serve "$DB" "$PORT"
```

Repeat ingest only with a new verified observation. The local filesystem owner operates the CLI. Serving binds loopback only and requires a reservation-only FLEET_TOKEN in the process environment. Administrative actions are never exposed by that listener. For a reconciled closed period only, use `node scripts/fleet-service.ts rotate "$DB"`. SQLite uses BEGIN IMMEDIATE and durable commits before granting. Stop the listener to withdraw it, preserve the ledger and keep guarded work suspended on uncertainty.

## Rollout holds and verification

Run `node --test test/fleet*.test.ts coordinator/*.test.mjs` offline. Before activation verify the hosted reader, exact ownership and endpoint, durable storage, administrative separation, key rotation, timing and actual charges. Review capacity on both platforms. A fully measured request may require two Worker calls, two object calls and two ledger writes. Additional readings, denial traffic and operational checks consume capacity too. Free account limits can halt coordination. No independent event allocation proves a fleet-wide spending bound. Do not enable on uncertain evidence. During rollback stop traffic before changing guards, preserve counters and keep incident recovery owner-controlled. The project pause is separate and can lag.
