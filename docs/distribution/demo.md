# A quota estimate in 27 seconds

ZC-215 · DISC-075 · 2026-12-18 UTC · Based on [v1.9.0-rc.1](https://github.com/tgoliveira11/zerocost-mcp/releases/tag/v1.9.0-rc.1). Text assets only. No video, remote calls or model required.

## Storyboard

| Time | Proposed visual and narration cue |
| --- | --- |
| 0–6 s | Run the [local walkthrough](first-use.md) with the synthetic catalog. Show 18 discovered tools. |
| 6–13 s | Highlight estimate_quota and its fictional Render inputs. Label the unit, account scope and daily window. |
| 13–19 s | Show 100 minus 37 equals 63 beside REFERENCE_ONLY and a persistent “Validate with provider” notice. |
| 19–27 s | Keep the notice visible. Show UNKNOWN and explain that missing evidence prevents a guaranteed balance. |

## Text alternative and transcript

Run the local synthetic MCP example. The client discovers 18 tools.
Choose estimate_quota. Assume 100 requests per account per day.
With 37 used, 63 remain in this example. The result is REFERENCE_ONLY.
Overall status is UNKNOWN. Validate the limit and usage with the provider.

## Asset and redaction checks

- The transcript matches the [timed captions](demo.vtt). Use descriptive narration, high contrast, visible focus, no flashing and text independent of color. Keep the transcript and captions below 8 KiB each.
- Use only the synthetic argument and selected output fields in the [client matrix](clients.md). Remove identifiers, terminal paths, addresses, browser chrome, secrets, real billing screens and unrelated data. Use original or cleared assets only.
- Recheck after any release, fixture, SDK, interface or calculation change. Retire both files together if stale. Any future recording requires separate review, a proposed 5 MiB maximum and approval for hosting and accessibility checks.
