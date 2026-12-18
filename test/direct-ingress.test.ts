import { strict as assert } from "node:assert";
import { once } from "node:events";
import { createServer, request } from "node:http";
import test from "node:test";
import { platformPeerKey } from "../src/admission.ts";
import { withReservedMetrics } from "../src/hosted-metrics.ts";
import { createHostedHandler } from "../src/http.ts";

test("ZC-151 refuse duplicate or inconsistent platform identity and canonicalize equivalents", () => {
	const hash = (first: string[], mirror = first) =>
		platformPeerKey(
			{
				headersDistinct: {
					"x-forwarded-for": first,
					"x-vercel-forwarded-for": mirror,
				},
			},
			Buffer.alloc(32),
		);
	for (const bad of [
		[],
		["192.0.2.1", "192.0.2.1"],
		["2001:db8::1%zone"],
		["192.0.2.1:80"],
		["192.0.2.1, 192.0.2.2"],
	])
		assert.equal(hash(bad), null);
	assert.equal(hash(["192.0.2.1"], ["192.0.2.1", "192.0.2.1"]), null);
	assert.match(hash(["192.0.2.1"]) ?? "", /^[a-f0-9]{64}$/);
	assert.equal(hash(["192.0.2.1"]), hash(["::ffff:c000:201"]));
	assert.equal(hash(["2001:db8::1"]), hash(["2001:0db8:0:0:0:0:0:1"]));
});

test("ZC-151 simulated direct platform peers have distinct quotas behind one socket peer", async (t) => {
	const saved = { ...process.env };
	t.after(() => {
		process.env = saved;
	});
	process.env = { VERCEL: "1" };
	process.env.VERCEL_ENV = "preview";
	process.env.VERCEL_GIT_COMMIT_REF = "vercel-production";
	assert.throws(
		() => createHostedHandler({ directVercel: true }),
		/UNVERIFIED_INGRESS/,
	);
	process.env.VERCEL_ENV = "production";
	assert.throws(
		() => createHostedHandler({ directVercel: true }),
		/UNVERIFIED_INGRESS/,
	);
	process.env.VERCEL_GIT_COMMIT_SHA = "a".repeat(40);
	assert.throws(
		() => createHostedHandler({ directVercel: "true" as unknown as boolean }),
		/UNVERIFIED_INGRESS/,
	);
	assert.throws(
		() => createHostedHandler({ guard: null as never }),
		/INVALID_GUARD/,
	);
	const handler = createHostedHandler({
		directVercel: true,
		limits: { read: 1 },
	});
	const s = createServer(handler.serve);
	s.listen(0, "127.0.0.1");
	await once(s, "listening");
	t.after(async () => {
		s.closeAllConnections();
		s.close();
		await handler.close();
	});
	const addr = s.address();
	assert(addr && typeof addr === "object");
	process.env.VERCEL_URL = `127.0.0.1:${addr.port}`;
	const get = async (value: string, mirror = value) => {
		const r = await fetch(`http://127.0.0.1:${addr.port}/v1/catalog/status`, {
			headers: {
				"x-forwarded-for": value,
				"x-vercel-forwarded-for": mirror,
				"x-disable-rate-limit": "true",
				"x-real-ip": "192.0.2.99",
			},
			redirect: "error",
		});
		assert(!(await r.text()).includes("192.0.2."));
		return r;
	};
	assert.equal((await get("192.0.2.1")).status, 200);
	const denied = await get("::ffff:192.0.2.1");
	assert.equal(denied.status, 429);
	assert.match(
		denied.headers.get("retry-after") ?? "",
		/^(?:[1-9]|[1-5][0-9]|60)$/,
	);
	assert.equal((await get("192.0.2.2")).status, 200);
	assert.equal((await get("192.0.2.3", "192.0.2.2")).status, 403);
	assert.equal((await get("")).status, 403);
	assert.equal((await get("192.0.2.1, 192.0.2.3")).status, 403);
	process.env.VERCEL_ENV = "preview";
	assert.equal((await get("192.0.2.4")).status, 503);
});

test("ZC-155 malformed asynchronous permission never grants hosted access", async (t) => {
	const handler = createHostedHandler({
		guard: { allows: () => Promise.resolve(false) as unknown as boolean },
	});
	const s = createServer(handler.serve);
	const saved = process.env.VERCEL_URL;
	t.after(async () => {
		if (saved === undefined) delete process.env.VERCEL_URL;
		else process.env.VERCEL_URL = saved;
		s.closeAllConnections();
		s.close();
		await handler.close();
	});
	s.listen(0, "127.0.0.1");
	await once(s, "listening");
	const addr = s.address();
	assert(addr && typeof addr === "object");
	process.env.VERCEL_URL = `127.0.0.1:${addr.port}`;
	const r = await fetch(`http://127.0.0.1:${addr.port}/v1/catalog/status`, {
		redirect: "error",
	});
	assert.equal(r.status, 503);
	assert.deepEqual(await r.json(), { error: "RESOURCE_LIMIT_USE_OFFLINE_CLI" });
});

test("ZC-151 ZC-155 aliases share per-peer limits while independent operation and export gates remain active", async (t) => {
	const saved = process.env;
	const sha = "a".repeat(40);
	process.env = {
		VERCEL: "1",
		VERCEL_ENV: "production",
		VERCEL_GIT_COMMIT_REF: "vercel-production",
		VERCEL_GIT_COMMIT_SHA: sha,
		ZEROCOST_FLEET: "operations-v1",
		ZEROCOST_PEER_KEY: "d".repeat(64),
		ZEROCOST_PEER_POLICY: "direct-vercel-v1",
		ZEROCOST_FLEET_SHA: sha,
		ZEROCOST_FLEET_TOKEN: "b".repeat(64),
		ZEROCOST_FLEET_ORIGIN: "https://zerocost-fleet.tgoliveira11.workers.dev",
		ZEROCOST_METRICS: "all-calls-v1",
	};
	t.after(() => {
		process.env = saved;
	});
	const calls: string[] = [];
	const events: unknown[] = [];
	const pending: Promise<void>[] = [];
	const guards: string[] = [];
	let allow = true;
	t.mock.method(
		globalThis,
		"fetch",
		async (url: string, options: RequestInit) => {
			const headers = new Headers(options.headers);
			calls.push(url);
			assert.ok(!JSON.stringify(options).includes("192.0.2."));
			return new Response(null, {
				status: 204,
				headers: {
					"x-reservation-id": headers.get("x-reservation-id") ?? "",
					"x-export-granted": "1",
					...(headers.has("x-peer-window")
						? { "x-peer-policy": "shared-v1" }
						: {}),
				},
			});
		},
	);
	const handler = createHostedHandler({
		directVercel: true,
		limits: { read: 1 },
		guard: {
			allows(name) {
				guards.push(name);
				return allow;
			},
		},
	});
	t.after(() => handler.close());
	await using server = createServer((req, res) =>
		withReservedMetrics(
			(...args) => events.push(args),
			() => handler.serve(req, res),
			(task) => pending.push(task),
		),
	);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const address = server.address();
	assert.ok(address && typeof address !== "string");
	const { port } = address;
	const canonical = "zerocost.tgoliveira11.tech",
		legacy = "zerocost-mcp.vercel.app";
	async function invoke(host: string, peer: string, mcp: boolean) {
		const status = await new Promise<number | undefined>((resolve, reject) => {
			const req = request(
				{
					hostname: "127.0.0.1",
					port,
					path: mcp ? "/mcp" : "/v1/catalog/status",
					method: mcp ? "POST" : "GET",
					headers: {
						host,
						origin: `https://${host}`,
						"x-forwarded-for": peer,
						"x-vercel-forwarded-for": peer,
						"content-type": "application/json",
						accept: "application/json, text/event-stream",
					},
					signal: AbortSignal.timeout(4000),
				},
				(res) => {
					res.on("error", reject);
					res.on("end", () => resolve(res.statusCode));
					res.resume();
				},
			);
			req.on("error", reject);
			req.end(
				mcp
					? JSON.stringify({
							jsonrpc: "2.0",
							id: 1,
							method: "tools/call",
							params: { name: "get_catalog_status", arguments: {} },
						})
					: undefined,
			);
		});
		await Promise.all(pending.splice(0));
		return status;
	}
	assert.equal(await invoke(canonical, "192.0.2.1", false), 200);
	assert.equal(await invoke(legacy, "192.0.2.1", true), 429);
	assert.equal(await invoke(legacy, "192.0.2.2", true), 200);
	allow = false;
	assert.equal(await invoke(canonical, "192.0.2.3", true), 503);
	assert.equal(await invoke(legacy, "192.0.2.3", false), 503);
	assert.deepEqual(guards, Array(5).fill("get_catalog_status"));
	assert.deepEqual(
		calls.map((url) => url.split("/").at(-1)),
		["get_catalog_status", "export", "get_catalog_status", "export", "export"],
	);
	assert.equal(events.length, 5);
	assert.doesNotMatch(JSON.stringify({ events, calls }), /192\.0\.2\./);
});
