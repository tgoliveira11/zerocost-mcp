// Offline only. Isolated child with a synthetic platform and no live IPC.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import {
	Client,
	StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";

const ipc = Symbol.for("@vercel/rusty-runtime-ipc");
assert.equal(globalThis[ipc], undefined);
assert.equal(process.env.VERCEL_CUSTOM_METRICS_PATH, undefined);
assert.equal(process.env.ZEROCOST_METRICS, undefined);
assert.equal(process.env.ZEROCOST_METRICS_PILOT, undefined);
const events = [];
globalThis[ipc] = { sendMetric: (...args) => events.push(args) };
const sha = "a".repeat(40);
Object.assign(process.env, {
	VERCEL: "1",
	VERCEL_ENV: "production",
	VERCEL_GIT_COMMIT_REF: "vercel-production",
	VERCEL_GIT_COMMIT_SHA: sha,
});
const { default: handler } = await import(pathToFileURL(process.argv[2]));
const server = createServer(handler);
server.listen(0, "127.0.0.1");
await once(server, "listening");
process.env.VERCEL_URL = `127.0.0.1:${server.address().port}`;
const root = `http://${process.env.VERCEL_URL}`;
const client = new Client(
	{ name: "private-canary", version: "1.0.0" },
	{ versionNegotiation: { mode: { pin: "2026-07-28" } } },
);
try {
	const status = async () => {
		const res = await fetch(`${root}/v1/catalog/status`, {
			redirect: "error",
			headers: { "x-private": "secret" },
		});
		assert.equal(res.status, 200);
		await res.text();
	};
	await status();
	assert.deepEqual(events, []);
	process.env.ZEROCOST_METRICS = "sampled-calls-v1";
	await status();
	assert.deepEqual(events, []);
	process.env.ZEROCOST_METRICS = "all-calls-v1";
	process.env.ZEROCOST_METRICS_PILOT = "";
	await status();
	assert.deepEqual(events, []);
	delete process.env.ZEROCOST_METRICS_PILOT;
	for (const path of ["/healthz", "/readyz"]) {
		const response = await fetch(root + path, { redirect: "error" });
		assert.equal(response.status, 200);
		await response.text();
	}
	assert.deepEqual(events, []);
	// Exercise legacy negotiation without the SDK's optional GET event stream.
	for (const message of [
		{
			id: 1,
			method: "initialize",
			params: {
				protocolVersion: "2025-11-25",
				capabilities: {},
				clientInfo: { name: "private-canary", version: "1.0.0" },
			},
		},
		{ method: "notifications/initialized" },
	]) {
		const response = await fetch(`${root}/mcp`, {
			redirect: "error",
			method: "POST",
			headers: {
				accept: "application/json, text/event-stream",
				"content-type": "application/json",
				"mcp-protocol-version": "2025-11-25",
			},
			body: JSON.stringify({ jsonrpc: "2.0", ...message }),
		});
		assert.equal(response.status, message.id ? 200 : 202);
		const body = await response.text();
		if (message.id)
			assert.equal(
				JSON.parse(body.match(/^data: (.+)$/m)?.[1] ?? body).result
					.protocolVersion,
				"2025-11-25",
			);
		else assert.equal(body, "");
		assert.deepEqual(events, []);
	}
	await client.connect(
		new StreamableHTTPClientTransport(new URL("/mcp", root), {
			requestInit: { redirect: "error" },
		}),
	);
	await client.listTools();
	assert.deepEqual(events, []);
	const expected = [];
	for (const protocol of ["rest", "mcp"]) {
		for (let i = 0; i < 5; i++) {
			if (protocol === "rest") await status();
			else {
				const result = await client.callTool({
					name: "get_catalog_status",
					arguments: {},
				});
				assert.ok(!result.isError);
			}
			expected.push([
				"zerocost.calls",
				1,
				{ protocol, tool: "get_catalog_status", outcome: "success" },
			]);
			assert.deepEqual(events, expected);
		}
		const rejected = await fetch(
			root +
				(protocol === "rest" ? "/v1/catalog/status" : "/mcp?private=canary"),
			{
				redirect: "error",
				headers: { authorization: "Bearer private-canary" },
			},
		);
		assert.equal(rejected.status, 403);
		await rejected.text();
		expected.push([
			"zerocost.calls",
			1,
			{ protocol, tool: "transport", outcome: "invalid" },
		]);
		assert.deepEqual(events, expected);
	}
	delete process.env.ZEROCOST_METRICS;
	await status();
	assert.deepEqual(events, expected);
	console.log("PASS staged hosted metrics REST + MCP via mocked Vercel IPC");
} finally {
	await client.close();
	server.close();
	server.closeAllConnections();
}
