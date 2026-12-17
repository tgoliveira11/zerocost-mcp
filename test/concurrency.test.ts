import assert from "node:assert/strict";
import { once } from "node:events";
import { request } from "node:http";
import test from "node:test";
import { concurrency } from "../src/concurrency.ts";
import { startHttp } from "../src/http.ts";

test("ZC-152 release once, enforce peer and aggregate bounds", () => {
	const take = concurrency(5, 6);
	const release = Array.from({ length: 5 }, () => {
		const r = take("a");
		assert.ok(r);
		return r;
	});
	assert.equal(take("a"), null);
	const b = take("b");
	assert.ok(b);
	assert.equal(take("c"), null);
	release[1]();
	release[1]();
	assert.ok(take("a"));
	assert.equal(take("a"), null);
	b();
	assert.ok(take("b"));
	assert.throws(() => concurrency(1, Infinity));
});
test("ZC-152 held uploads, rejection, cancellation and malformed request recovery", {
	timeout: 6000,
}, async (t) => {
	const server = await startHttp();
	const address = server.address();
	assert.ok(address && typeof address !== "string");
	const base = `http://127.0.0.1:${address.port}`;
	const sockets = [];
	const ended: Promise<void>[] = [];
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	for (let i = 0; i < 5; i++) {
		const started = once(server, "request");
		const req = request(`${base}/v1/quota`, {
			method: "POST",
			headers: { "content-type": "application/json", "content-length": "100" },
		});
		req.on("error", () => {});
		req.write("{");
		sockets.push(req);
		const [incoming] = await started;
		ended.push(new Promise<void>((resolve) => incoming.once("close", resolve)));
	}
	const r = await fetch(`${base}/v1/catalog/status`);
	assert.equal(r.status, 429);
	assert.equal(r.headers.get("retry-after"), "1");
	await r.text();
	for (const req of sockets) req.destroy();
	await Promise.all(ended);
	const res = await fetch(`${base}/v1/quota`, {
		method: "POST",
		headers: { "content-type": "application/json", connection: "close" },
		body: "{",
	});
	assert.equal(res.status, 400);
	await res.text();
	const ok = await fetch(`${base}/v1/catalog/status`);
	assert.equal(ok.status, 200);
	await ok.text();
});
