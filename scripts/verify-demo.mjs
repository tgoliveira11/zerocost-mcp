// Explicit verification of the public deployment or an isolated loopback instance.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
	Client,
	StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import spec from "../contracts/openapi-v1.json" with { type: "json" };
import inspection from "../examples/inspect.json" with { type: "json" };
import { callTool, inputs } from "../src/discovery.ts";
import { parseReferenceCatalog } from "../src/release.ts";

const production = "https://zerocost-mcp.vercel.app";
const root = process.argv[2] ?? production;
const hosted = root === production || root === "https://zerocost.tgoliveira11.tech";
assert(
	hosted || /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(root),
	"Expected production or http://127.0.0.1:PORT",
);
const catalog = parseReferenceCatalog(
	readFileSync(new URL("../data/references.json", import.meta.url)),
);
const id = "cloudflare-workers-free";
const role = {
	id: "backend",
	capabilities: ["serverless"],
	usage: [
		{
			metric: "requests",
			unit: "count",
			window: "day",
			pool: "account-a",
			base: "0",
			existing: "0",
			perUser: "2",
		},
	],
};
const workload = { users: "50", roles: [{ ...role, planId: id }] };
const design = { users: "50", roles: [role] };
const history = { from: "previous", to: "current" };
const requests = {
	get_catalog_status: {},
	list_providers: { limit: 25 },
	get_provider: { provider_id: "cloudflare" },
	list_provider_plans: { provider_id: "cloudflare" },
	get_catalog_coverage: {},

	get_plan: { plan_id: id },
	find_free_services: { limit: 25 },
	estimate_quota: {
		page_size: 25,
		scenarios: [
			{
				provider: "Cloudflare",
				metric: "requests",
				unit: "count",
				window: "day",
				scope: "account",
				usage: "100",
			},
		],
	},
	inspect_repository: inspection,
	generate_deployment_plan: workload,
	validate_architecture: workload,
	estimate_free_capacity: workload,
	estimate_cost_threshold: workload,
	find_bottlenecks: workload,
	design_zero_cost_stack: design,
	compare_architectures: {
		...design,
		designs: [id, "aws-sample"].map((planId, i) => ({
			id: i ? "alternative" : "primary",
			assignments: [{ role: "backend", planId }],
		})),
	},
	get_plan_changes: { ...history, planId: id },
	assess_change_impact: { ...history, workload },
};
const client = new Client(
	{ name: "zerocost-public-test", version: "1.0.0" },
	{
		versionNegotiation: { mode: { pin: "2026-07-28" } },
	},
);
const names = Object.keys(inputs).sort();
assert.deepEqual(Object.keys(requests).sort(), names);
const checked = [];
try {
	await client.connect(
		new StreamableHTTPClientTransport(new URL("/mcp", root), {
			requestInit: { redirect: "error", ...(hosted ? { headers: { origin: root } } : {}) },
		}),
	);
	const { tools } = await client.listTools();
	assert.deepEqual(tools.map((t) => t.name).sort(), names);
	for (const [path, methods] of Object.entries(spec.paths)) {
		const name = (methods.get ?? methods.post).operationId;
		let args = requests[name];
		const seen = [];
		for (;;) {
			const url = new URL(path.replace("{id}", args?.provider_id ?? id), root);
			if (methods.get)
				for (const [k, v] of Object.entries(args ?? {})) {
					if (!["planId", "plan_id", "provider_id"].includes(k))
						url.searchParams.set(k, v);
				}
			const res = await fetch(url, {
				redirect: "error",
				signal: AbortSignal.timeout(20000),
				...(methods.post
					? {
							method: "POST",
							headers: {
								"content-type": "application/json",
								...(hosted ? { origin: root } : {}),
							},
							body: JSON.stringify(args),
						}
					: {}),
			});
			assert.equal(res.status, 200, name + " HTTP " + res.status);
			const data = await res.json();
			if (!args) {
				assert(["/readyz", "/healthz"].includes(path));
				assert.equal(data.ok, true);
				break;
			}
			assert.equal(data.synthetic, false);
			assert.equal(data.catalog_sha256, catalog.digest);
			const expected = JSON.parse(
				JSON.stringify(callTool(catalog, name, args)),
			);
			assert.deepEqual(data, expected);
			const rpc = await client.callTool({ name, arguments: args });
			assert(!rpc.isError, name);
			assert.deepEqual(rpc.structuredContent, expected);
			if (name === "find_free_services")
				seen.push(...data.result.plans.map((p) => p.id));
			if (name === "estimate_quota")
				seen.push(...data.result.providers.map((p) => p.provider));
			if (name === "list_providers")
				seen.push(...data.result.providers.map((p) => p.provider_id));
			if (name === "list_provider_plans")
				seen.push(...data.result.plans.map((p) => p.id));
			if (!data.result.next_cursor) break;
			assert(seen.length < catalog.plans.length);
			args = { ...args, cursor: data.result.next_cursor };
		}
		if (name === "find_free_services" || name === "estimate_quota") {
			assert.deepEqual(
				seen.sort(),
				catalog.plans
					.map((p) => (name === "find_free_services" ? p.id : p.provider))
					.sort(),
			);
		}
		if (args) checked.push(name);
		console.log(name, "OK", seen.length || "");
	}
	assert.deepEqual(checked.sort(), names);
	// Public fixture, never account data. Exercise the optional meter contract.
	const rule = catalog.plans
		.find((p) => p.id === id)
		.rules.find((r) => r.metric === "requests");
	const args = {
		page_size: 1,
		scenarios: [
			{
				...requests.estimate_quota.scenarios[0],
				plan_id: id,
				rule_id: rule.id,
				meter: {
					as_of: new Date().toISOString().slice(0, 10),
					limit: rule.limit,
					current_period_total: true,
				},
			},
		],
	};
	const response = await fetch(root + "/v1/quota", {
		method: "POST",
		redirect: "error",
		headers: { "content-type": "application/json", ...(hosted ? { origin: root } : {}) },
		body: JSON.stringify(args),
		signal: AbortSignal.timeout(20000),
	});
	assert.equal(response.status, 200);
	const data = await response.json();
	const rpc = await client.callTool({
		name: "estimate_quota",
		arguments: args,
	});
	assert.deepEqual(rpc.structuredContent, data);
	assert.deepEqual(
		data,
		JSON.parse(JSON.stringify(callTool(catalog, "estimate_quota", args))),
	);
	console.log("Meter input parity OK");
} finally {
	await client.close();
}
