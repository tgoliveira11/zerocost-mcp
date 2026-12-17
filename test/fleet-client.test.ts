// ZC-155 / ZC-244. Real hosted dispatch on loopback. The coordinator never leaves this process.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { reserve, serviceKind } from "../src/fleet.ts";
import { withReservedMetrics } from "../src/hosted-metrics.ts";
import { hosted } from "../src/http.ts";

const origin = "https://zerocost-fleet.fixture.workers.dev";
const token = "b".repeat(64);
const fleet = {
	ZEROCOST_FLEET: "enforce-v1",
	ZEROCOST_FLEET_ORIGIN: origin,
	ZEROCOST_FLEET_TOKEN: token,
};
const production = {
	VERCEL: "1",
	VERCEL_ENV: "production",
	VERCEL_GIT_COMMIT_REF: "vercel-production",
	VERCEL_GIT_COMMIT_SHA: "a".repeat(40),
	ZEROCOST_METRICS: "all-calls-v1",
};
function grant(id: string) {
	return new Response(null, {
		status: 204,
		headers: { "x-reservation-id": id },
	});
}

test("ZC-155 ZC-244 hosted service admission precedes independent export and never forwards caller data", async (t) => {
	const original = process.env;
	process.env = { ...production };
	t.after(() => {
		process.env = original;
	});
	const events: unknown[] = [];
	const steps: string[] = [];
	const tasks: Promise<void>[] = [];
	const calls: { url: string; options?: RequestInit }[] = [];
	const ids = new Set<string>();
	let mode: "normal" | "restricted" | "expired" | "offline" | "withdraw" =
		"normal";
	const local = globalThis.fetch;
	t.mock.method(
		globalThis,
		"fetch",
		async (url: string, options?: RequestInit) => {
			calls.push({ url, options });
			const kind = url.split("/").at(-1) ?? "";
			steps.push(kind);
			const id = new Headers(options?.headers).get("x-reservation-id") ?? "";
			if (mode === "offline") throw Error("private");
			if (mode === "expired" || (mode === "restricted" && kind !== "read"))
				return new Response(null, { status: 503 });
			if (mode === "withdraw" && kind === "export")
				delete process.env.ZEROCOST_METRICS;
			return grant(id);
		},
	);
	await using server = createServer((req, res) =>
		withReservedMetrics(
			(...args) => {
				steps.push("emit");
				events.push(args);
			},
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
	async function check(
		path: string,
		status: number,
		expected: string[],
		body?: unknown,
		extra: Record<string, string> = {},
	) {
		steps.length = 0;
		const response = await local(`http://${host}${path}`, {
			method: body ? "POST" : "GET",
			headers: {
				accept: "application/json, text/event-stream",
				"content-type": "application/json",
				"x-private": "CANARY",
				...extra,
			},
			body: body ? JSON.stringify(body) : undefined,
			redirect: "error",
			signal: AbortSignal.timeout(4000),
		});
		const text = await response.text();
		assert.equal(response.status, status, text.slice(0, 80));
		assert.ok(!text.includes(token) && !text.includes("CANARY"));
		if (status === 503) assert.match(text, /RESOURCE_LIMIT_USE_OFFLINE_CLI/);
		await Promise.all(tasks.splice(0));
		assert.deepEqual(steps, expected);
	}
	const status = "/v1/catalog/status";
	await check(status, 200, ["emit"]);
	Object.assign(process.env, fleet);
	await check("/healthz", 200, []);
	await check("/readyz", 200, []);
	await check(status, 200, ["read", "export", "emit"]);
	const rpc = {
		jsonrpc: "2.0",
		method: "tools/call",
		id: 1,
		params: { name: "get_catalog_status", arguments: {} },
	};
	await check("/mcp", 200, ["read", "export", "emit"], rpc);
	await check(status, 403, ["export", "emit"], undefined, {
		authorization: "Bearer CANARY",
	});
	assert.deepEqual(
		events,
		["rest", "rest", "mcp", "rest"].map((protocol, i) => [
			"zerocost.calls",
			1,
			{
				protocol,
				tool: i === 3 ? "transport" : "get_catalog_status",
				outcome: i === 3 ? "invalid" : "success",
			},
		]),
	);
	mode = "restricted";
	await check(status, 200, ["read", "export"]);
	await check("/v1/quota", 503, ["other", "export"], { private: "CANARY" });
	await check("/mcp", 503, ["other", "export"], {
		...rpc,
		params: { name: "estimate_quota", arguments: { private: "CANARY" } },
	});
	mode = "expired";
	await check(status, 503, ["read", "export"]);
	mode = "offline";
	await check(status, 503, ["read", "export"]);
	mode = "withdraw";
	await check(status, 200, ["read", "export"]);
	mode = "normal";
	await check(status, 200, ["read"]);
	process.env.ZEROCOST_METRICS = production.ZEROCOST_METRICS;
	delete process.env.ZEROCOST_FLEET_TOKEN;
	await check(status, 503, []);
	assert.equal(events.length, 4);
	for (const { url, options } of calls) {
		assert.equal(url, `${origin}/reserve/${url.split("/").at(-1)}`);
		assert.equal(options?.method, "POST");
		assert.equal(options.body, undefined);
		assert.equal(options.credentials, "omit");
		assert.equal(options.redirect, "error");
		assert.equal(options.cache, "no-store");
		assert.ok(options.signal instanceof AbortSignal);
		const headers = new Headers(options.headers);
		const id = headers.get("x-reservation-id");
		assert.ok(id && /^[a-f0-9]{32}$/.test(id));
		assert.ok(!ids.has(id));
		ids.add(id);
		assert.deepEqual(Object.fromEntries(headers), {
			authorization: `Bearer ${token}`,
			"x-reservation-id": id,
		});
	}
});

test("ZC-155 invalid configuration and missing, stale or redirected reservation grants fail closed", async (t) => {
	const original = process.env;
	process.env = { ...production, ...fleet };
	t.after(() => {
		process.env = original;
	});
	assert.equal(serviceKind("unknown"), "other");
	const mock = t.mock.method(globalThis, "fetch", async () => grant("bad"));
	for (const [key, value] of Object.entries({
		...fleet,
		ZEROCOST_FLEET: "",
		ZEROCOST_FLEET_ORIGIN: `${origin}.invalid`,
		ZEROCOST_FLEET_TOKEN: "A".repeat(64),
		VERCEL_ENV: "preview",
		VERCEL_GIT_COMMIT_REF: "main",
		VERCEL_GIT_COMMIT_SHA: "bad",
	})) {
		process.env[key] = value;
		assert.equal(await reserve("read"), false);
		Object.assign(process.env, production, fleet);
	}
	assert.equal(mock.mock.callCount(), 0);
	assert.equal(await reserve("read"), false);
	mock.mock.mockImplementation(async () => new Response(null, { status: 204 }));
	assert.equal(await reserve("read"), false);
	let previous = "";
	mock.mock.mockImplementation(async (_url, options) => {
		const id = new Headers(options?.headers).get("x-reservation-id") ?? "";
		const response = grant(previous || id);
		previous = id;
		return response;
	});
	assert.equal(await reserve("read"), true);
	assert.equal(await reserve("read"), false);
	mock.mock.mockImplementation(async (_url, options) => {
		const response = grant(
			new Headers(options?.headers).get("x-reservation-id") ?? "",
		);
		return Object.defineProperty(response, "redirected", { value: true });
	});
	assert.equal(await reserve("export"), false);
	let clock = 0;
	t.mock.method(performance, "now", () => clock);
	mock.mock.mockImplementation(async (_url, options) => {
		clock += 1200;
		return grant(new Headers(options?.headers).get("x-reservation-id") ?? "");
	});
	assert.equal(await reserve("other"), false);
	assert.equal(mock.mock.callCount(), 6);
});
