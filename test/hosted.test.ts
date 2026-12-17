import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { type TestContext, test } from "node:test";
import {
	Client,
	StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import queue from "../data/source-queue.json" with { type: "json" };
import { loadCatalog } from "../src/catalog.ts";
import { callTool } from "../src/discovery.ts";
import { hosted } from "../src/http.ts";
import { publicCatalog, useLocalCatalog } from "../src/release.ts";

const catalog = publicCatalog();
const expected = callTool(catalog, "get_catalog_status", {});
async function fixture(t: TestContext) {
	const saved = process.env.VERCEL_URL;
	const server = createServer(hosted);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	t.after(async () => {
		if (saved === undefined) delete process.env.VERCEL_URL;
		else process.env.VERCEL_URL = saved;
		server.closeAllConnections();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});
	const address = server.address();
	assert.ok(address && typeof address !== "string");
	const authority = `127.0.0.1:${address.port}`;
	process.env.VERCEL_URL = authority;
	const root = `http://${authority}`;
	function get(
		headers: Record<string, string> = {},
		path = "/v1/catalog/status",
	) {
		return new Promise<{ status: number | undefined; body: string }>(
			(resolve, reject) => {
				const req = request(
					root + path,
					{ headers, signal: AbortSignal.timeout(4000) },
					(res) => {
						let body = "";
						res.setEncoding("utf8");
						res.on("data", (chunk) => {
							body += chunk;
						});
						res.on("end", () => resolve({ status: res.statusCode, body }));
						res.on("error", reject);
					},
				);
				req.on("error", reject);
				req.end();
			},
		);
	}
	return { authority, root, get };
}

test("AT-REL-04 hosted REST accepts only the configured authority and HTTPS origin", async (t) => {
	const { authority, get, root } = await fixture(t);
	for (const result of [
		await get(),
		await get({ origin: `https://${authority}` }),
	]) {
		assert.equal(result.status, 200);
		assert.deepEqual(JSON.parse(result.body), expected);
	}
	const plans = await get({}, "/v1/plans");
	assert.equal(plans.status, 200);
	assert.deepEqual(
		JSON.parse(plans.body),
		callTool(catalog, "find_free_services", {}),
	);
	for (const headers of [
		{ host: "other.invalid" },
		{ host: "other.invalid", "x-forwarded-host": authority },
		{ origin: root },
		{ origin: "https://other.invalid" },
		{ origin: "null" },
		{ cookie: "HOSTED_TEST_CANARY" },
		{ authorization: "Bearer HOSTED_TEST_CANARY" },
		{ "proxy-authorization": "Bearer HOSTED_TEST_CANARY" },
	] as Record<string, string>[]) {
		const denied = await get(headers);
		assert.equal(denied.status, 403);
		assert.doesNotMatch(denied.body, /HOSTED_TEST_CANARY|catalog_sha256/);
	}
	delete process.env.VERCEL_URL;
	const missing = await get();
	assert.ok(missing.status === 403 || missing.status === 503);
});

test("AT-REL-03 hosted Streamable HTTP returns only the public reference status", {
	timeout: 10000,
}, async (t) => {
	const { root } = await fixture(t);
	const client = new Client(
		{ name: "hosted-loopback-test", version: "1.0.0" },
		{ versionNegotiation: { mode: { pin: "2026-07-28" } } },
	);
	try {
		await client.connect(
			new StreamableHTTPClientTransport(new URL("/mcp", root), {
				requestInit: { redirect: "error" },
			}),
		);
		const { tools } = await client.listTools();
		assert.ok(tools.some((x) => x.name === "get_catalog_status"));
		const result = await client.callTool({
			name: "get_catalog_status",
			arguments: {},
		});
		assert.ok(!result.isError);
		assert.deepEqual(result.structuredContent, expected);
	} finally {
		await client.close();
	}
});

// Last test in the isolated test process. Never read the private working copy.
test("AT-REL-06 hosted operations cannot return an injected local reference packet", async (t) => {
	const { root, get } = await fixture(t);
	const seed = loadCatalog().plans[0];
	const plans = queue.map(({ name }, i) => ({
		...seed,
		id: `mock-${i}`,
		provider: name,
		source: { ...seed.source, rights: "pending", url: "https://example.org" },
		rules: [{ ...seed.rules[0], id: `mock-rule-${i}` }],
	}));
	const data = Buffer.from(JSON.stringify({ version: "2026.1.1", plans }));
	const digest = createHash("sha256").update(data).digest("hex");
	useLocalCatalog(data, digest);
	const rest = await get();
	assert.ok(!rest.body.includes(digest));
	assert.equal(rest.status, 200);
	assert.deepEqual(JSON.parse(rest.body), expected);
	const rpc = await fetch(`${root}/mcp`, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "tools/call",
			params: { name: "get_catalog_status", arguments: {} },
		}),
		redirect: "error",
		signal: AbortSignal.timeout(4000),
	});
	const body = await rpc.text();
	assert.ok(!body.includes(digest));
	assert.equal(rpc.status, 200);
	assert.deepEqual(
		JSON.parse(
			body.startsWith("event:") ? body.split("data: ")[1].split("\n")[0] : body,
		).result.structuredContent,
		expected,
	);
});

test("ZC-62 hosted adapter accepts only production release branch on Vercel", async (t) => {
	const { get } = await fixture(t);
	const saved = { ...process.env };
	t.after(() => {
		for (const k of ["VERCEL", "VERCEL_ENV", "VERCEL_GIT_COMMIT_REF"]) {
			if (saved[k] === undefined) delete process.env[k];
			else process.env[k] = saved[k];
		}
	});
	process.env.VERCEL = "1";
	for (const [stage, ref, status] of [
		["preview", "vercel-production", 503],
		["production", "main", 503],
		["production", "", 503],
		["production", "vercel-production", 200],
	] as const) {
		process.env.VERCEL_ENV = stage;
		process.env.VERCEL_GIT_COMMIT_REF = ref;
		assert.equal((await get()).status, status);
	}
});
