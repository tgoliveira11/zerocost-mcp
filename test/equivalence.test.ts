import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import {
	Client,
	StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { loadCatalog } from "../src/catalog.ts";
import { callTool, inputs } from "../src/discovery.ts";
import { startHttp } from "../src/http.ts";
import { examples } from "./examples.ts";

const catalog = loadCatalog();
const routes: Record<string, string> = {
	list_providers: "/v1/providers",
	get_provider: "/v1/providers/synthetic-api",
	list_provider_plans: "/v1/providers/synthetic-api/plans",
	get_catalog_coverage: "/v1/catalog/coverage",

	get_catalog_status: "/v1/catalog/status",
	get_plan: "/v1/plans/synthetic-api",
	find_free_services: "/v1/plans?capabilities=api&region=global&limit=1",
	get_plan_changes: "/v1/plans/synthetic-api/changes?from=0.1.1&to=0.1.0",
	estimate_quota: "/v1/quota",
	validate_architecture: "/v1/validate",
	estimate_free_capacity: "/v1/capacity",
	find_bottlenecks: "/v1/bottlenecks",
	estimate_cost_threshold: "/v1/threshold",
	design_zero_cost_stack: "/v1/design",
	compare_architectures: "/v1/compare",
	generate_deployment_plan: "/v1/deployment-plan",
	assess_change_impact: "/v1/change-impact",
	inspect_repository: "/v1/inspect",
};
const gets = new Set([
	"list_providers",
	"get_provider",
	"list_provider_plans",
	"get_catalog_coverage",
	"get_catalog_status",
	"get_plan",
	"find_free_services",
	"get_plan_changes",
]);
const cases: Record<string, Record<string, unknown>> = {
	...examples,
	get_catalog_status: {},
	list_providers: {},
	get_provider: { provider_id: "synthetic-api" },
	list_provider_plans: { provider_id: "synthetic-api" },
	get_catalog_coverage: {},

	get_plan: { plan_id: "synthetic-api" },
	find_free_services: { capabilities: ["api"], region: "global", limit: 1 },
	get_plan_changes: { ...examples.get_plan_changes, planId: "synthetic-api" },
	estimate_quota: {
		scenarios: [
			{
				provider: "Render",
				metric: "requests",
				scope: "account",
				unit: "count",
				window: "day",
				usage: "1.5",
				limit: "2",
			},
		],
	},
};
const names = Object.keys(inputs).sort();
async function local(t: TestContext) {
	const server = await startHttp(0);
	t.after(async () => {
		server.closeAllConnections();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});
	const address = server.address();
	assert.ok(address && typeof address !== "string");
	assert.equal(address.address, "127.0.0.1");
	let requests = 0;
	server.on("request", () => {
		requests++;
	});
	const root = `http://127.0.0.1:${address.port}`;
	return {
		root,
		count: () => requests,
		request: (path: string, init?: RequestInit) =>
			fetch(root + path, {
				...init,
				redirect: "error",
				signal: AbortSignal.timeout(5000),
			}),
	};
}

test("AT-REL-04 every REST operation matches its local evaluation", {
	timeout: 20000,
}, async (t) => {
	const { request, count } = await local(t);
	assert.deepEqual(Object.keys(cases).sort(), names);
	assert.deepEqual(Object.keys(routes).sort(), names);
	for (const path of ["/healthz", "/readyz"]) {
		const response = await request(path);
		assert.equal(response.status, 200, path);
		await response.text();
	}
	let bytes = 0;
	for (const name of names) {
		const input = cases[name];
		const expected = callTool(catalog, name, input);
		const response = await request(
			routes[name],
			gets.has(name)
				? {}
				: {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify(input),
					},
		);
		assert.equal(response.status, 200, name);
		assert.equal(
			response.headers.get("cache-control"),
			gets.has(name) ? "private, no-cache" : "no-store",
		);
		assert.equal(response.headers.get("x-content-type-options"), "nosniff");
		assert.equal(response.headers.has("set-cookie"), false);
		assert.match(
			response.headers.get("content-type") ?? "",
			/^application\/json/,
		);
		const body = await response.text();
		bytes += Buffer.byteLength(body);
		assert.deepEqual(
			JSON.parse(body),
			JSON.parse(JSON.stringify(expected)),
			name,
		);
	}
	assert.equal(count(), names.length + 2);
	t.diagnostic(
		`REST requests including both probes: ${count()}. Tool response bytes: ${bytes}.`,
	);
});

for (const mode of ["legacy", { pin: "2026-07-28" }] as const) {
	test(`AT-REL-03 stateless SDK round trip ${JSON.stringify(mode)}`, {
		timeout: 20000,
	}, async (t) => {
		const { root, count } = await local(t);
		const client = new Client(
			{ name: "loopback-qa", version: "1.0.0" },
			{ versionNegotiation: { mode } },
		);
		try {
			await client.connect(
				new StreamableHTTPClientTransport(new URL("/mcp", root), {
					requestInit: { redirect: "error" },
				}),
			);
			const { tools } = await client.listTools();
			assert.deepEqual(tools.map((tool) => tool.name).sort(), names);
			const overhead = count();
			for (const tool of tools) {
				const { name } = tool;
				assert.ok(tool.outputSchema, name);
				assert.equal(tool.annotations?.readOnlyHint, true, name);
				const rpc = await client.callTool({ name, arguments: cases[name] });
				assert.ok(!rpc.isError, name);
				assert.deepEqual(
					rpc.structuredContent,
					JSON.parse(JSON.stringify(callTool(catalog, name, cases[name]))),
					name,
				);
			}
			assert.ok(count() <= 60);
			t.diagnostic(
				`SDK discovery requests: ${overhead}. Requests through all ${names.length} tool calls: ${count()}.`,
			);
			const bad = await client.callTool({
				name: "inspect_repository",
				arguments: {
					files: [
						{ path: "package.json", content: "{}", LOCAL_INPUT_CANARY: true },
					],
				},
			});
			assert.equal(bad.isError, true);
			assert.doesNotMatch(JSON.stringify(bad), /LOCAL_INPUT_CANARY/);
		} finally {
			await client.close();
		}
	});
}

test("AT-REL-06 reject foreign origins and malformed or oversized requests without echoing input", async (t) => {
	const { request } = await local(t);
	const secret = "LOCAL_INPUT_CANARY";
	const post = {
		method: "POST",
		headers: { "content-type": "application/json" },
	};
	for (const [path, init, status] of [
		[
			"/v1/catalog/status",
			{ headers: { origin: "https://example.invalid" } },
			403,
		],
		["/v1/catalog/status", { headers: { authorization: secret } }, 403],
		["/v1/catalog/status", { headers: { cookie: secret } }, 403],
		["/v1/validate", { ...post, body: secret }, 400],
		["/v1/validate", { ...post, body: JSON.stringify({ secret }) }, 422],
		["/v1/validate", { ...post, body: secret.repeat(4000) }, 413],
		["/v1/validate", { method: "POST", body: secret }, 415],
		["/v1/plans/no-such-plan", {}, 404],
		["/v1/providers/no-such-provider", {}, 404],
		["/v1/providers/synthetic-api?provider_id=wrong", {}, 422],
		["/v1/providers?cursor=fake", {}, 422],
		["/v1/validate", {}, 405],
	] as const) {
		const response = await request(path, init);
		const body = await response.text();
		assert.ok(!body.includes(secret));
		assert.equal(response.status, status, path);
		assert.equal(typeof JSON.parse(body).error, "string");
	}
});

test("AT-REL-07 loopback request budget applies across operations", {
	timeout: 15000,
}, async (t) => {
	const { request, count } = await local(t);
	for (let i = 0; i < 60; i++) {
		const response = await request("/v1/catalog/status");
		assert.equal(response.status, 200);
		await response.text();
	}
	const next = await request("/v1/plans");
	assert.equal(next.status, 429);
	const retry = Number(next.headers.get("retry-after"));
	assert.ok(retry >= 1 && retry <= 60);
	await next.text();
	assert.equal(count(), 61);
});
