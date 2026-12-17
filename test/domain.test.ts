import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { test } from "node:test";
import {
	Client,
	StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { callTool } from "../src/discovery.ts";
import { hosted } from "../src/http.ts";
import { publicCatalog } from "../src/release.ts";

const domain = "zerocost.tgoliveira11.tech";
const fallback = "zerocost-mcp.vercel.app";
const tool = "get_catalog_coverage";
const rpc = JSON.stringify({
	jsonrpc: "2.0",
	id: 1,
	method: "tools/call",
	params: { name: tool, arguments: {} },
});

test("ZC-236 Production REST and MCP accept both public hosts with strict HTTPS origin isolation", async (t) => {
	const env = {
		VERCEL: "1",
		VERCEL_ENV: "production",
		VERCEL_GIT_COMMIT_REF: "vercel-production",
		VERCEL_GIT_COMMIT_SHA: "a".repeat(40),
		VERCEL_URL: "deployment.invalid",
		VERCEL_PROJECT_PRODUCTION_URL: fallback,
	};
	for (const [key, value] of Object.entries(env)) {
		const saved = process.env[key];
		t.after(() => {
			if (saved === undefined) delete process.env[key];
			else process.env[key] = saved;
		});
		process.env[key] = value;
	}
	const server = createServer(hosted);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	t.after(async () => {
		server.closeAllConnections();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});
	const address = server.address();
	assert.ok(address && typeof address !== "string");
	const { port } = address;
	const expected = callTool(publicCatalog(), tool, {});

	function send(
		host: string,
		mcp: boolean,
		extra: Record<string, string | string[]> = {},
		payload = rpc,
	) {
		return new Promise<{
			status: number | undefined;
			body: string;
			headers: import("node:http").IncomingHttpHeaders;
		}>((resolve, reject) => {
			const req = request(
				{
					hostname: "127.0.0.1",
					port,
					path: mcp ? "/mcp" : "/v1/catalog/coverage",
					method: mcp ? "POST" : "GET",
					headers: {
						host,
						...(mcp
							? {
									"content-type": "application/json",
									accept: "application/json, text/event-stream",
								}
							: {}),
						...extra,
					},
					signal: AbortSignal.timeout(4000),
				},
				(res) => {
					let body = "";
					res.setEncoding("utf8");
					res.on("data", (chunk) => {
						body += chunk;
					});
					res.on("error", reject);
					res.on("end", () =>
						resolve({ status: res.statusCode, headers: res.headers, body }),
					);
				},
			);
			req.on("error", reject);
			req.end(mcp ? payload : undefined);
		});
	}
	for (const mcp of [false, true]) {
		for (const host of [domain, fallback]) {
			// Vercel can select either alias as the primary project URL.
			process.env.VERCEL_PROJECT_PRODUCTION_URL =
				host === domain ? fallback : domain;
			const origin = `https://${host}`;
			for (const headers of [{}, { origin }] as Record<string, string>[]) {
				const result = await send(host, mcp, headers);
				assert.equal(result.status, 200, `${host} ${result.body.slice(0, 80)}`);
				if (!mcp)
					assert.match(
						result.headers["content-type"] ?? "",
						/^application\/json/,
					);
				const data = JSON.parse(
					result.body.match(/^data: (.+)$/m)?.[1] ?? result.body,
				);
				assert.deepEqual(mcp ? data.result.structuredContent : data, expected);
			}
			for (const headers of [
				{ origin: `https://${host === domain ? fallback : domain}` },
				{ origin: `http://${host}` },
				{ origin: "null" },
				{ origin: [origin, origin] },
				{ cookie: "CANARY=private" },
				{ authorization: "Bearer CANARY" },
				{ "proxy-authorization": "Bearer CANARY" },
			] as Record<string, string | string[]>[]) {
				const result = await send(host, mcp, headers);
				assert.equal(result.status, 403, JSON.stringify(headers));
				assert.doesNotMatch(result.body, /CANARY|catalog_sha256/);
			}
		}
		for (const host of [
			`${domain}.invalid`,
			"other.tgoliveira11.tech",
			`${domain}:443`,
			`${fallback}.invalid`,
		]) {
			const result = await send(host, mcp, { "x-forwarded-host": domain });
			assert.equal(result.status, 403, host);
		}
	}

	let inventory: unknown;
	const pin = "2026-07-28";
	for (const host of [domain, fallback]) {
		process.env.VERCEL_PROJECT_PRODUCTION_URL =
			host === domain ? fallback : domain;
		for (const mode of ["legacy", { pin }] as const) {
			const client = new Client(
				{ name: "review", version: "1" },
				{ versionNegotiation: { mode } },
			);
			const methods: string[] = [];
			const transport = new StreamableHTTPClientTransport(
				new URL(`https://${host}/mcp`),
				{
					fetch: async (input, init) => {
						assert.equal(String(input), `https://${host}/mcp`);
						assert.equal(init?.method, "POST");
						const payload = String(init?.body);
						const method = JSON.parse(payload).method;
						methods.push(method);
						const headers = Object.fromEntries(new Headers(init?.headers));
						if (method !== "initialize")
							assert.equal(
								headers["mcp-protocol-version"],
								mode === "legacy" ? "2025-11-25" : pin,
							);
						const result = await send(host, true, headers, payload);
						assert.equal(
							result.status,
							method === "notifications/initialized" ? 202 : 200,
							result.body.slice(0, 120),
						);
						if (method === "initialize") {
							const resultBody = JSON.parse(
								result.body.match(/^data: (.+)$/m)?.[1] ?? result.body,
							);
							assert.equal(resultBody.result.serverInfo.name, "zerocost-mcp");
							assert.equal(resultBody.result.protocolVersion, "2025-11-25");
						}
						if (method === "notifications/initialized")
							assert.equal(result.body, "");
						return new Response(result.body, {
							status: result.status,
							headers: {
								"content-type":
									result.headers["content-type"] ?? "application/json",
							},
						});
					},
				},
			);
			try {
				await client.connect(transport);
				const list = await client.listTools();
				assert.equal(list.nextCursor, undefined);
				assert.equal(list.tools.length, 18);
				inventory ??= list.tools;
				assert.deepEqual(list.tools, inventory);
				const result = await client.callTool({
					name: "get_catalog_coverage",
					arguments: {},
				});
				assert.deepEqual(result.structuredContent, expected);
				if (mode === "legacy")
					assert.deepEqual(methods.slice(0, 2), [
						"initialize",
						"notifications/initialized",
					]);
			} finally {
				await client.close();
			}
		}
	}
});
