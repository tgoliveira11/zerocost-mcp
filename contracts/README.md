# Local release contracts

The [G7 synthetic demo](../docs/engineering/DEMO.md) supersedes earlier deployment status below. Stable release remains on hold.

[OpenAPI v1](openapi-v1.json) describes the loopback REST API. Regenerate with npm run contracts. npm run check compares it with runtime schemas. Read the [interface notes](../docs/architecture/INTERFACES.md) for semantic constraints and mapping to MCP and CLI.

The original catalog-synthetic example and schema are retained as historical design fixtures. The runtime verifies its own pinned synthetic snapshots and separate admission records.
