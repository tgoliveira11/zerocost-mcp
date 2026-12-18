# Official registry decision

ZC-207 · DISC-067 · 2026-12-18 UTC · **HOLD** · ZC-62 owns REL-08.

[Release v1.9.0-rc.1](https://github.com/tgoliveira11/zerocost-mcp/releases/tag/v1.9.0-rc.1) is a public prerelease. Stable acceptance and whether to list a candidate at all remain open owner decisions. Default to waiting. A release or an operational domain is insufficient authorization.

| Requirement | Dated evidence and gap |
| --- | --- |
| Release integrity | [Publication](https://github.com/tgoliveira11/zerocost-mcp/actions/runs/50200504332) matched commit 2ad3e41ee94141f600fd2d6d631ece30bcd0a213 and archive SHA256 002bd37983c42d8082984c215ea09caa107830e540b82865d941bc2947216049. Reverify on any change. |
| Remote transport | [Official remote rules](https://modelcontextprotocol.io/registry/remote-servers) permit a public Streamable HTTP remote without packages. Propose https://zerocost.tgoliveira11.tech/mcp only. [Previous bounded observation](https://github.com/tgoliveira11/zerocost-mcp/actions/runs/50200835771) is historical. Registry URL verification remains unauthorized. |
| Publisher | [Authentication rules](https://modelcontextprotocol.io/registry/authentication) and [ZC-240](../engineering/ZC-240.md) support proposing io.github.tgoliveira11/zerocost-mcp. Ownership verification, name availability and conflict review are pending. GitHub identity does not certify the host. |
| Metadata | [Official quickstart](https://modelcontextprotocol.io/registry/quickstart) uses the 2025-12-11 schema. Recheck preview rules, name, version, repository, transport, URL and server metadata before use. No install claim or package entry. |
| REL-02 and REL-05 | Local package and [usage](../USAGE.md) exist. [Main CI](https://github.com/tgoliveira11/zerocost-mcp/actions/runs/50198446645) passed. Require an independent clean client walkthrough on the chosen listing release. |
| REL-06 and ZC-60 | [Hardening](../engineering/HARDENING.md) and signed coordinator handover provide limited evidence. Require current security disposition, artifact provenance, tamper and rollback review. A signed handover is not an artifact attestation. |
| REL-07 and ZC-61 | No accepted incremental cost proof or guaranteed headroom. ZC-155 cancellation supplies none. Keep promotion blocked. |
| REL-08 and REL-09 | [Traceability](../../planning/TRACEABILITY.csv) retains REL-08/09 blocks. Missing explicit listing authorization, stable acceptance, catalog sign-off and verified listing record. |

Each gap independently blocks promotion. Reopen on drift or changed costs. Stop before publisher login, public URL check or submission. Preserve the previous approved record and escalate conflicts to the owner. Do not assume deletion or version reuse is possible.

A listing can trigger [downstream imports and recurring checks](directories.md) without a second submission. Include these in the [financial decision](capacity.md) before official listing.
