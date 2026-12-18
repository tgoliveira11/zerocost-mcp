import { McpServer } from "@modelcontextprotocol/server";
import {
	StdioServerTransport,
	serveStdio,
} from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { callTool, DiscoveryError, inputs } from "./discovery.ts";
import { estimatesOutput } from "./estimates.ts";
import { loadActiveCatalog, outputPlan } from "./release.ts";
import { observe } from "./telemetry.ts";
import { extensions } from "./tools.ts";
import { verdict } from "./validation.ts";

const version = "1.10.0-rc.1";
const envelope = {
	schema_version: z.literal("0.1"),
	engine_version: z.literal(version),
	catalog_version: z.string(),
	catalog_sha256: z.string().regex(/^[a-f0-9]{64}$/),
	synthetic: z.boolean(),
	status: z.literal("UNKNOWN"),
	warnings: z.array(z.string()),
};
const outputs = {
	estimate_quota: z.strictObject({ ...envelope, result: estimatesOutput }),
	get_plan: z.strictObject({
		...envelope,
		result: z.strictObject({ plan: outputPlan }),
	}),
	get_catalog_status: z.strictObject({
		...envelope,
		result: z.strictObject({
			plan_count: z.int().nonnegative(),
			provider_count: z.int().nonnegative(),
		}),
	}),
	find_free_services: z.strictObject({
		...envelope,
		result: z.strictObject({
			plans: z.array(outputPlan).max(50),
			next_cursor: z.string().max(2048).nullable(),
		}),
	}),
};
const descriptions = {
	estimate_quota:
		"Return all providers. For each supplied scenario subtract usage from an inclusive limit in matching units. Validate references independently.",
	get_catalog_status: "Inspect the local snapshot digest and coverage.",
	get_plan:
		"Look up a plan ID in the local snapshot. No workload verification.",
	find_free_services:
		"Filter local plans by exact flags and region and all requested capabilities. Card means a payment card is required. Unknown flags never match a requested value.",
};
export function outputFor(key: string): z.ZodType<Record<string, unknown>> {
	const ext = Object.hasOwn(extensions, key)
		? extensions[key as keyof typeof extensions]
		: undefined;
	return ext
		? z.strictObject({ ...envelope, status: verdict, result: ext.output })
		: outputs[key as keyof typeof outputs];
}
export function createServer() {
	return serverFor(loadActiveCatalog);
}
export function serverFor(
	load: typeof loadActiveCatalog,
	protocol: "mcp" | "stdio" = "stdio",
) {
	const server = new McpServer({ name: "zerocost-mcp", version });
	for (const [key, inputSchema] of Object.entries(inputs)) {
		const ext = Object.hasOwn(extensions, key)
			? extensions[key as keyof typeof extensions]
			: undefined;
		const name = key as keyof typeof outputs;

		const outputSchema = outputFor(key);
		server.registerTool(
			name,
			{
				description: ext?.description ?? descriptions[name],
				inputSchema,
				outputSchema,
				annotations: {
					readOnlyHint: true,
					openWorldHint: false,
					idempotentHint: true,
					destructiveHint: false,
				},
			},
			async (args: unknown) => {
				try {
					const report = observe(protocol, name, () =>
						outputSchema.parse(callTool(load(), name, args)),
					);
					const body = {
						structuredContent: report,
						content: [{ type: "text" as const, text: JSON.stringify(report) }],
					};
					if (Buffer.byteLength(JSON.stringify(body)) > 196608)
						throw new DiscoveryError("RESPONSE_TOO_LARGE");
					return body;
				} catch (error) {
					return {
						isError: true as const,
						content: [
							{
								type: "text" as const,
								text:
									error instanceof DiscoveryError
										? error.message
										: "SERVICE_UNAVAILABLE",
							},
						],
					};
				}
			},
		);
	}
	return server;
}
export function startStdio() {
	serveStdio(createServer, {
		transport: new StdioServerTransport(process.stdin, process.stdout, {
			maxBufferSize: 65536,
		}),
	});
}
if (import.meta.main) startStdio();
