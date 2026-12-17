// Offline only. Isolated child with a synthetic platform and no live IPC.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { syncBuiltinESMExports } from "node:module";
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
const random = crypto.randomInt;
crypto.randomInt = (...args) =>
	args.length === 1 && args[0] === 100 ? 0 : random(...args);
syncBuiltinESMExports();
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
	process.env.ZEROCOST_METRICS_PILOT = "";
	await status();
	assert.deepEqual(events, []);
	delete process.env.ZEROCOST_METRICS_PILOT;
	await status();
	await client.connect(
		new StreamableHTTPClientTransport(new URL("/mcp", root), {
			requestInit: { redirect: "error" },
		}),
	);
	const result = await client.callTool({
		name: "get_catalog_status",
		arguments: {},
	});
	assert.ok(!result.isError);
	delete process.env.ZEROCOST_METRICS;
	await status();
	assert.deepEqual(
		events,
		["rest", "mcp"].map((protocol) => [
			"zerocost.sampled_calls",
			1,
			{ protocol, tool: "get_catalog_status", outcome: "success" },
		]),
	);
	console.log("PASS staged hosted metrics REST + MCP via mocked Vercel IPC");
} finally {
	await client.close();
	server.close();
	server.closeAllConnections();
}
