import { writeFileSync } from "node:fs";
import { z } from "zod";
import { inputs } from "../src/discovery.ts";
import { outputFor } from "../src/mcp.ts";
import { examples } from "../test/examples.ts";

const routes: Record<string, string> = {
	list_providers: "providers",
	get_provider: "providers/{id}",
	list_provider_plans: "providers/{id}/plans",
	get_catalog_coverage: "catalog/coverage",

	get_catalog_status: "catalog/status",
	find_free_services: "plans",
	get_plan: "plans/{id}",
	get_plan_changes: "plans/{id}/changes",
	estimate_quota: "quota",
	validate_architecture: "validate",
	estimate_free_capacity: "capacity",
	find_bottlenecks: "bottlenecks",
	estimate_cost_threshold: "threshold",
	design_zero_cost_stack: "design",
	compare_architectures: "compare",
	generate_deployment_plan: "deployment-plan",
	assess_change_impact: "change-impact",
	inspect_repository: "inspect",
};
function json(schema: unknown, example?: unknown) {
	return { "application/json": { schema, example } };
}
function ref(name: string) {
	return { $ref: "#/components/schemas/" + name };
}
export function generate() {
	const paths: Record<string, unknown> = {};
	const schemas: Record<string, unknown> = {
		Error: {
			type: "object",
			properties: { error: { type: "string" } },
			required: ["error"],
			additionalProperties: false,
		},
	};
	const errors = Object.fromEntries(
		Object.entries({
			400: "Malformed input",
			403: "Forbidden",
			404: "Missing resource",
			405: "Method not allowed",
			413: "Size limit",
			415: "Unsupported media type",
			422: "Invalid parameters",
			429: "Rate limited",
			503: "Unavailable",
		}).map(([code, description]) => [
			code,
			{ description, content: json(ref("Error")) },
		]),
	);
	for (const [name, input] of Object.entries(inputs)) {
		const path = routes[name];
		if (!path) throw new Error(name);
		const get =
			path.startsWith("plans") ||
			path.startsWith("catalog/") ||
			path.startsWith("providers");
		const shape = z.toJSONSchema(input, { io: "input", reused: "inline" });
		schemas[name + "Input"] = shape;
		schemas[name + "Output"] = z.toJSONSchema(outputFor(name), {
			reused: "inline",
		});
		const parameters = Object.entries(shape.properties ?? {}).map(
			([field, schema]) => {
				const id = ["plan_id", "planId", "provider_id"].includes(field);
				return {
					name: id ? "id" : field,
					in: id ? "path" : "query",
					required: id || Boolean(shape.required?.includes(field)),
					schema,
				};
			},
		);
		paths["/v1/" + path] = {
			[get ? "get" : "post"]: {
				operationId: name,
				...(get
					? {
							parameters: [
								...parameters,
								{
									name: "If-None-Match",
									in: "header",
									required: false,
									schema: { type: "string" },
								},
							],
						}
					: {
							requestBody: {
								required: true,
								content: json(ref(name + "Input"), examples[name] ?? {}),
							},
						}),
				responses: {
					...(get
						? {
								304: {
									description: "Unchanged eligible representation, no body",
									headers: { ETag: { schema: { type: "string" } } },
								},
							}
						: {}),
					200: {
						...(get
							? {
									headers: {
										ETag: {
											schema: { type: "string" },
											description:
												"Present on eligible hosted or synthetic responses",
										},
									},
								}
							: {}),
						description:
							"Read-only report including negative and unknown outcomes",
						content: json(ref(name + "Output")),
					},
					...errors,
				},
			},
		};
	}
	for (const path of ["healthz", "readyz"])
		paths["/" + path] = {
			get: {
				operationId: path,
				responses: {
					200: {
						description: "Local process available",
						content: json({ type: "object" }),
					},
					...errors,
				},
			},
		};
	return {
		openapi: "3.1.0",
		info: { title: "ZeroCost local API", version: "1.11.0-rc.1" },
		servers: [{ url: "http://127.0.0.1:8787" }],
		paths,
		components: { schemas },
	};
}
if (import.meta.main)
	writeFileSync(
		"contracts/openapi-v1.json",
		JSON.stringify(generate(), null, 2) + "\n",
	);
