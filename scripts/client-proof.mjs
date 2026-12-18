// ZC-209. No remote endpoints, client credentials, catalog overrides or retries.
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
	Client,
	StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import api from "../contracts/openapi-v1.json" with { type: "json" };
import { startHttp } from "../src/http.ts";

const expected = Object.entries(api.paths)
	.filter(([path]) => path.startsWith("/v1/"))
	.map(([, route]) => Object.values(route)[0].operationId)
	.sort();
const args = {
	scenarios: [
		{
			provider: "Render",
			metric: "requests",
			scope: "account",
			unit: "count",
			window: "day",
			usage: "37",
			limit: "100",
		},
	],
};
const pin = "2026-07-28";

async function roundTrip(transport, mode) {
	const client = new Client(
		{ name: "zerocost-local-proof", version: "1.0.0" },
		{ versionNegotiation: { mode } },
	);
	try {
		await client.connect(transport);
		const protocol = client.getNegotiatedProtocolVersion();
		assert.equal(protocol, mode === "legacy" ? "2025-11-25" : pin);
		const server = client.getServerVersion();
		assert.equal(server?.name, "zerocost-mcp");
		assert.equal(server.version, api.info.version);
		const { tools } = await client.listTools();
		assert.equal(new Set(expected).size, 18);
		assert.deepEqual(tools.map((t) => t.name).sort(), expected);
		const reply = await client.callTool({
			name: "estimate_quota",
			arguments: args,
		});
		assert.ok(!reply.isError);
		const data = reply.structuredContent;
		assert.equal(data.synthetic, true);
		assert.equal(data.status, "UNKNOWN");
		assert.equal(data.engine_version, server.version);
		const row = data.result.providers.find((r) => r.provider === "Render");
		assert.equal(row.limit_origin, "caller");
		assert.equal(row.remaining, "63");
		assert.equal(row.basis, "REFERENCE_ONLY");
		assert.equal(row.validation_required, true);
		const missing = data.result.providers.find((r) => r.provider === "Upstash");
		assert.equal(missing.remaining, null);
		assert.equal(missing.basis, "UNKNOWN");
		return {
			protocol,
			version: server.version,
			tools: tools.length,
			status: data.status,
			remaining: row.remaining,
			basis: row.basis,
			validationRequired: row.validation_required,
			unsupplied: missing.remaining,
		};
	} finally {
		await client.close();
	}
}

async function post(endpoint, body, headers = {}) {
	return fetch(endpoint, {
		method: "POST",
		redirect: "error",
		signal: AbortSignal.timeout(5000),
		headers: {
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
			...headers,
		},
		body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...body }),
	});
}

export async function proof() {
	if (
		process.env.NODE_USE_ENV_PROXY === "1" ||
		process.env.NODE_OPTIONS?.includes("--use-env-proxy") ||
		process.execArgv.includes("--use-env-proxy")
	)
		throw Error("Disable proxy mode for loopback verification");
	if (process.env.ZEROCOST_CATALOG !== undefined)
		throw Error("Use the synthetic default");
	const matrix = [];
	for (const mode of ["legacy", { pin }]) {
		const server = await startHttp(0, { quota: 1 });
		try {
			const address = server.address();
			assert.equal(address.address, "127.0.0.1");
			const endpoint = new URL(`http://127.0.0.1:${address.port}/mcp`);
			const result = await roundTrip(
				new StreamableHTTPClientTransport(endpoint, {
					requestInit: { redirect: "error" },
				}),
				mode,
			);
			const denied = await post(endpoint, {
				method: "tools/call",
				params: { name: "estimate_quota", arguments: args },
			});
			assert.equal(denied.status, 429);
			assert.equal((await denied.json()).error, "RATE_LIMITED");
			assert.match(
				denied.headers.get("retry-after"),
				/^(?:[1-9]|[1-5][0-9]|60)$/,
			);
			const bad = await post(
				endpoint,
				{ method: "tools/list" },
				{ "mcp-protocol-version": "unsupported" },
			);
			assert.equal(bad.status, 400);
			assert.ok((await bad.json()).error);
			const unacceptable = await post(
				endpoint,
				{ method: "tools/list" },
				{ accept: "text/plain" },
			);
			assert.equal(unacceptable.status, 406);
			await unacceptable.arrayBuffer();
			matrix.push({
				transport: "Streamable HTTP",
				...result,
				throttled: denied.status,
				retryAfterValid: true,
				unsupported: bad.status,
				acceptFailure: unacceptable.status,
			});
		} finally {
			server.closeAllConnections();
			await new Promise((resolve) => server.close(resolve));
		}
		const stdio = new StdioClientTransport({
			command: process.execPath,
			args: [fileURLToPath(new URL("../src/mcp.ts", import.meta.url))],
			env: {},
			stderr: "ignore",
		});
		matrix.push({ transport: "stdio", ...(await roundTrip(stdio, mode)) });
	}
	return matrix;
}
if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	try {
		if (process.argv.length !== 2) throw Error();
		console.log(JSON.stringify(await proof(), null, 2));
	} catch {
		console.error(
			"Local SDK proof failed. Use a clean checkout, the locked dependencies and no arguments.",
		);
		process.exitCode = 1;
	}
}
