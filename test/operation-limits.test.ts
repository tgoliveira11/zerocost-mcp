// The hosted adapter runs on loopback. The coordinator is an in-memory responder.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import spec from "../contracts/openapi-v1.json" with { type: "json" };
import { withReservedMetrics } from "../src/hosted-metrics.ts";
import { hosted } from "../src/http.ts";

const origin = "https://zerocost-fleet.tgoliveira11.workers.dev";
const sha = "a".repeat(40);
const token = "b".repeat(64);
const rpc = (name: string) => ({
	jsonrpc: "2.0",
	id: 1,
	method: "tools/call",
	params: { name, arguments: {} },
});
test("Hosted operation reservations match REST and MCP, guard probes and isolate counter grants", async (t) => {
	const saved = process.env;
	const config = {
		VERCEL: "1",
		VERCEL_ENV: "production",
		VERCEL_GIT_COMMIT_REF: "vercel-production",
		VERCEL_GIT_COMMIT_SHA: sha,
		ZEROCOST_FLEET: "operations-v1",
		ZEROCOST_FLEET_ORIGIN: origin,
		ZEROCOST_FLEET_TOKEN: token,
		ZEROCOST_FLEET_SHA: sha,
	};
	process.env = { ...config };
	t.after(() => {
		process.env = saved;
	});
	const local = globalThis.fetch;
	const calls: { url: string; options: RequestInit }[] = [];
	const ids = new Set<string>();
	let code = 503,
		echo = true,
		approved = false;
	t.mock.method(
		globalThis,
		"fetch",
		async (url: string, options: RequestInit) => {
			calls.push({ url, options });
			const headers = new Headers(options.headers);
			return new Response(null, {
				status: code === 429 && url.endsWith("/export") ? 204 : code,
				headers: {
					"x-release-sha": sha,
					"x-reservation-id": echo
						? (headers.get("x-reservation-id") ?? "")
						: "stale",
					...(approved && headers.has("x-reserve-export")
						? { "x-export-granted": "1" }
						: {}),
				},
			});
		},
	);
	const events: unknown[] = [];
	const tasks: Promise<void>[] = [];
	await using server = createServer((req, res) =>
		withReservedMetrics(
			(...args) => events.push(args),
			() => hosted(req, res),
			(task) => tasks.push(task),
		),
	);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const address = server.address();
	assert.ok(address && typeof address !== "string");
	const host = `127.0.0.1:${address.port}`;
	process.env.VERCEL_URL = host;
	async function send(
		path: string,
		status: number,
		kind: string | null,
		body?: unknown,
		expectExport = false,
	) {
		const response = await local(`http://${host}${path}`, {
			method: body === undefined ? "GET" : "POST",
			headers: {
				accept: "application/json, text/event-stream",
				"content-type": "application/json",
				"x-private": "CANARY",
			},
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(5000),
			redirect: "error",
		});
		const result = await response.text();
		await Promise.all(tasks.splice(0));
		assert.equal(
			response.status,
			status,
			`${path} ${kind} ${result.slice(0, 100)}`,
		);
		assert.ok(!result.includes(token) && !result.includes("CANARY"));
		if (status >= 400)
			assert.doesNotMatch(result, /structuredContent|catalog_sha256/);
		if (status === 429)
			assert.ok(Number(response.headers.get("retry-after")) > 0);
		const standalone = expectExport && status === 429;
		assert.equal(
			calls.length,
			standalone ? 2 : kind ? 1 : 0,
			`${kind} reservations`,
		);
		if (standalone) {
			const second = calls.pop();
			assert.equal(second?.url, `${origin}/operations/reserve/export`);
			assert.equal(
				new Headers(second?.options.headers).has("x-reserve-export"),
				false,
			);
		}
		if (!kind) return;
		const call = calls.shift();
		assert.ok(call);
		assert.equal(call.url, `${origin}/operations/reserve/${kind}`);
		assert.equal(call.options.method, "POST");
		assert.equal(call.options.body, undefined);
		assert.equal(call.options.redirect, "error");
		const headers = new Headers(call.options.headers);
		const id = headers.get("x-reservation-id");
		assert.ok(id && /^[0-9a-f]{32}$/.test(id) && !ids.has(id));
		ids.add(id);
		assert.deepEqual(Object.fromEntries(headers), {
			authorization: `Bearer ${token}`,
			"x-release-sha": sha,
			"x-reservation-id": id,
			...(expectExport ? { "x-reserve-export": "1" } : {}),
		});
	}
	const status = "/v1/catalog/status";
	const operation = "get_catalog_status";
	const routes = Object.entries(spec.paths).filter(([path]) =>
		path.startsWith("/v1/"),
	);
	assert.equal(routes.length, 18);
	for (const [path, methods] of routes) {
		const name = Object.values(methods)[0].operationId;
		await send(
			path.replace("{id}", "fixture"),
			503,
			name,
			"post" in methods ? { private: "CANARY" } : undefined,
		);
		await send("/mcp", 503, name, rpc(name));
	}
	await send("/mcp", 503, "control", {
		jsonrpc: "2.0",
		id: 1,
		method: "tools/list",
		params: {},
	});
	for (const path of ["/healthz", "/readyz"]) {
		await send(path, 503, "health");
		code = 204;
		await send(path, 200, "health");
		code = 503;
	}
	code = 429;
	await send(status, 429, operation);
	code = 204;
	echo = false;
	await send(status, 503, operation);
	echo = true;
	for (const override of [
		{ ZEROCOST_FLEET_ORIGIN: "https://zerocost-fleet.other.workers.dev" },
		{ ZEROCOST_FLEET_SHA: "c".repeat(40) },
		{ ZEROCOST_FLEET_SHA: "" },
	]) {
		Object.assign(process.env, override);
		await send(status, 503, null);
		Object.assign(process.env, config);
	}
	await send("/mcp", 400, null, [rpc(operation)]);
	for (const name of ["CANARY", "export", "control", "health"])
		await send("/mcp", 400, null, rpc(name));
	process.env.ZEROCOST_METRICS = "all-calls-v1";
	await send(status, 200, operation, undefined, true);
	assert.deepEqual(events, []);
	approved = true;
	await send(status, 200, operation, undefined, true);
	await send("/mcp", 200, operation, rpc(operation), true);
	assert.deepEqual(
		events,
		["rest", "mcp"].map((protocol) => [
			"zerocost.calls",
			1,
			{ protocol, tool: operation, outcome: "success" },
		]),
	);
	await send("/missing", 404, "export");
	assert.equal(events.length, 3);
	code = 503;
	await send(status, 503, operation, undefined, true);
	await send("/missing", 404, "export");
	assert.equal(events.length, 3);
	code = 429;
	await send(status, 429, operation, undefined, true);
	assert.equal(events.length, 4);
	assert.deepEqual(events[3], [
		"zerocost.calls",
		1,
		{ protocol: "rest", tool: "transport", outcome: "limited" },
	]);
});
