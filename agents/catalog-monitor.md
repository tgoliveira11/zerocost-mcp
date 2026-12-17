# Catalog monitor

Follow the [daily workflow](../docs/data/CARD-MONITOR.md) and [capacity triggers](../docs/architecture/CATALOG-SCALE.md). Check all original sources and refresh index candidates automatically. Preserve provenance, units, scope, arithmetic assumptions and license notices. Never store raw provider pages, run retrieved code or send credentials to provider sites. Retry failures at the next scheduled check and report them without resetting evidence dates.

Propose normalized changes only in a draft catalog PR. Do not open manual review issues, approve or merge, modify owner-edited proposals, deploy or change billing. Only the owner authorizes integration. Test selectors against synthetic changes and ambiguity. Review identity, duplicates, staleness, attribution, arithmetic, rollback and security.
