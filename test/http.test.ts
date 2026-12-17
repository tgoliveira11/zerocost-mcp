import assert from "node:assert/strict";
import { request } from "node:http";
import test, { type TestContext } from "node:test";
import { startHttp } from "../src/http.ts";

async function endpoint(t: TestContext) {
	const server = await startHttp();
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	const addr = server.address();
	assert.ok(addr && typeof addr === "object");
	assert.equal(addr.address, "127.0.0.1");
	return `http://127.0.0.1:${addr.port}`;
}
test("AT-REL-06 reject foreign authority, credentials and ambiguous HTTP routing", async (t) => {
	const base = await endpoint(t);
	function raw(
		path: string,
		headers: Record<string, string | undefined> = {},
		method = "GET",
		chunks: string[] = [],
	) {
		return new Promise<number | undefined>((resolve, reject) => {
			const r = request(base, { path, method, headers }, (res) => {
				res.resume();
				resolve(res.statusCode);
			});
			r.on("error", reject);
			for (const chunk of chunks) r.write(chunk);
			r.end();
		});
	}
	for (const h of [
		{ Host: "example.invalid" },
		{ Host: "127.0.0.1" },
		{ Origin: "null" },
		{ Origin: `${base}.invalid` },
		{ Cookie: "demo" },
		{ Authorization: "Bearer demo" },
	]) {
		assert.equal(await raw("/healthz", h), 403);
	}
	for (const path of [
		"//example.invalid",
		"/v1/../healthz",
		"/v1/plans/%2E%2E",
		"http://example.invalid/healthz",
		"/readyz?query=1",
	]) {
		assert.equal(await raw(path), 400);
	}
	for (const path of [
		"/v1/plans?limit=1&limit=2",
		"/v1/plans?commercial=maybe",
		"/v1/plans/synthetic-api?plan_id=a",
		"/v1/plans?__proto__=a",
	]) {
		assert.equal(await raw(path), 422);
	}
	const type = { "Content-Type": "application/json" };
	assert.equal(
		await raw("/v1/quota", { ...type, "Content-Encoding": "gzip" }, "POST", [
			"{}",
		]),
		415,
	);
	assert.equal(
		await raw("/v1/quota", type, "POST", ["a".repeat(64000), "b".repeat(2000)]),
		413,
	);
	assert.equal(await raw("/healthz", { Origin: base }), 200);
});
test("AT-REL-03 SDK rejects unsupported protocol revisions and enforces Accept", async (t) => {
	const base = await endpoint(t);
	const post = (headers: Record<string, string | undefined>) =>
		fetch(`${base}/mcp`, {
			method: "POST",
			headers: { "content-type": "application/json", ...headers },
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
		});
	const bad = await post({
		accept: "application/json, text/event-stream",
		"mcp-protocol-version": "unsupported",
	});
	assert.equal(bad.status, 400);
	assert.ok((await bad.json()).error);
	const unacceptable = await post({ accept: "text/plain" });
	assert.equal(unacceptable.status, 406);
	assert.equal(unacceptable.headers.get("cache-control"), "no-store");
	assert.equal(unacceptable.headers.get("access-control-allow-origin"), null);
});
