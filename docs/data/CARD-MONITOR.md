# Provider review cards

The [scheduled workflow](../../.github/workflows/catalog-monitor.yml) runs on the original public repository from main at 03:17 UTC daily or by manual dispatch. GitHub schedules begin after merge. Runs can be delayed and public schedules may be disabled after inactivity. Check the [run history](https://github.com/tgoliveira11/zerocost-mcp/actions/workflows/catalog-monitor.yml) and re-enable the schedule if necessary. Use **Run workflow** on main to recover a missed check.

## What changes automatically

The first successful publication creates one [bot-maintained issue](https://github.com/tgoliveira11/zerocost-mcp/issues?q=is%3Aissue+is%3Aopen+author%3Aapp%2Fgithub-actions). Later runs refresh its body. Discuss findings in comments. Leave the marker, state and title intact. Each provider has a public pointer, review route, signal and observation field. An observed revision date refers to GitHub metadata only.

- Cloudflare, GitHub and Supabase have explicit public documentation paths and historical pins. The monitor compares the latest commit touching that file at the pin and at the default branch. A difference requires manual inspection. Advance pins only through reviewed changes.
- The other 28 cards remain manual. No provider page is fetched. Reference-only and rights-restricted records retain their existing route. A changed commit cannot establish an allowance or extend a review deadline.
- Discovery screens up to 20 recently updated public GitHub repositories tagged free-tier and keeps up to 30 deduplicated pointers. These may include lists and examples. A candidate is neither a service recommendation nor an admitted provider. Check official ownership, aliases, parent companies, recurring terms and rights. Use the provider issue template to propose an addition.
- The private snapshot, released data, runtime history, quotas and Vercel deployment remain unchanged. The history tool's disabled scheduler field refers to direct provider collection. No numerical refresh occurs without evidence and approval.

## Review and recovery

Run `python3 -B scripts/card-monitor.py` to see a live, read-only report. Run `python3 -B -m unittest discover -s test -p 'test_card_monitor.py'` offline. The monitor uses fixed GitHub API requests, a 12-call budget and no redirects. No personal access token or paid runner is required. Only the scheduled or manually dispatched main job receives issue-write permission. PR checks have read-only access.

Inspect incomplete signals and their previous observation dates. Keep the last valid evidence. Never interpret a failed check as no change. If the bot issue is closed, ambiguous or damaged, restore the unique bot issue and its marker and valid state from issue history before retrying. Do not replace it with a user-authored copy. Update the coverage guard and tests alongside intentional provider count changes.

For a changed source, review the official section and applicable rights. Record normalized facts, dated provenance, aggregation, attribution and limitations in a separate PR. Include a synthetic regression and impact analysis. Resolve conflicts independently. The owner makes the final decision. Never approve or merge from scheduled code.
