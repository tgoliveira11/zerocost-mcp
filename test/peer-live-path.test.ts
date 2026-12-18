import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { createServer, request } from "node:http";
import test from "node:test";
import { hosted } from "../src/http.ts";
import { examples } from "./examples.ts";

test("ZC-151 hosted direct policy and signed witness isolate two simulated egresses across aliases", async (t) => {
	const saved = process.env;
	t.after(() => {
		process.env = saved;
	});
	let now = 1800000000000;
	t.mock.method(Date, "now", () => now);
	const sha = "a".repeat(40),
		key = "b".repeat(64),
		at = now + 20000;
	const signed = (action: "ready" | "open" | "close", release = sha) =>
		`${at}:${action}:${createHmac("sha256", key)
			.update(`${action}|${at}|${release}`)
			.digest("hex")}`;
	process.env = {
		VERCEL: "1",
		VERCEL_ENV: "production",
		VERCEL_GIT_COMMIT_REF: "vercel-production",
		VERCEL_GIT_COMMIT_SHA: sha,
		ZEROCOST_PEER_WITNESS: `${now + 60000}:${key}`,
	};
	await using server = createServer(hosted);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const address = server.address();
	assert(address && typeof address === "object");
	const { port } = address;
	const first = "192.0.2.1",
		second = "192.0.2.2";
	async function call(
		peer: string,
		mcp: boolean,
		status: number,
		marker?: string,
		observed = false,
		mirror = peer,
	) {
		const host = mcp ? "zerocost-mcp.vercel.app" : "zerocost.tgoliveira11.tech";
		const input = examples.design_zero_cost_stack;
		const req = request({
			hostname: "127.0.0.1",
			port,
			path: mcp ? "/mcp" : "/v1/design",
			method: "POST",
			signal: AbortSignal.timeout(5000),
			headers: {
				host,
				origin: `https://${host}`,
				"content-type": "application/json",
				accept: "application/json, text/event-stream",
				"x-forwarded-for": peer,
				"x-vercel-forwarded-for": mirror,
				...(marker ? { "x-zc-check": marker } : {}),
			},
		});
		const response = once(req, "response");
		req.end(
			JSON.stringify(
				mcp
					? {
							jsonrpc: "2.0",
							id: 1,
							method: "tools/call",
							params: { name: "design_zero_cost_stack", arguments: input },
						}
					: input,
			),
		);
		const [res] = await response;
		let body = "";
		for await (const chunk of res) body += chunk;
		assert.equal(res.statusCode, status, body.slice(0, 200));
		assert.equal(res.headers["x-zc-observed"], observed ? "yes" : undefined);
		assert.doesNotMatch(body, /192\.0\.2\./);
		assert(!body.includes(key));
		if (status === 429) assert.match(res.headers["retry-after"], /^[1-9]\d?$/);
		if (status === 200 && mcp) assert.match(body, /"structuredContent"/);
	}
	for (const invalid of ["", "false", "direct-vercel-v2"]) {
		process.env.ZEROCOST_PEER_POLICY = invalid;
		await call(first, false, 503);
	}
	process.env.ZEROCOST_PEER_POLICY = "direct-vercel-v1";
	process.env.VERCEL_ENV = "preview";
	await call(first, false, 503);
	process.env.VERCEL_ENV = "production";
	await call(first, false, 403, undefined, false, second);
	await call(first, false, 200, signed("ready"), true);
	for (let i = 1; i < 10; i++) await call(first, false, 200);
	await call(first, true, 429, signed("open", "c".repeat(40)));
	await call(first, true, 429, signed("open"), true);
	now = at;
	await call(second, true, 200, `${at}:check`, true);
	await call(first, false, 429, signed("close"), true);
	await call(first, false, 429, signed("close"));
	delete process.env.ZEROCOST_PEER_POLICY;
	await call(second, false, 503);
});
