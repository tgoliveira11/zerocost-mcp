import assert from "node:assert/strict";
import test from "node:test";
import { startHttp } from "../src/http.ts";
import { matches, validator } from "../src/validators.ts";

test("ZC-165 validator identity and strict weak comparison", () => {
	const tag = (q = "", v: unknown = {}) =>
		validator("/v1/plans", new URLSearchParams(q), v);
	const a = tag("limit=2&capabilities=b&capabilities=a");
	assert.equal(a, tag("capabilities=a&capabilities=b&limit=2"));
	assert.notEqual(a, tag("limit=2&capabilities=b"));
	for (const change of [
		{ warnings: ["stale"] },
		{ catalog_sha256: "changed" },
		{ as_of: "2026-12-17" },
	])
		assert.notEqual(tag(), tag("", change));
	assert.ok(matches('"other,opaque", ' + a.slice(2), a));
	assert.ok(matches("*", a));
	for (const bad of [
		"bogus",
		a + ",",
		a + " junk",
		"*, " + a,
		" ".repeat(4097) + a,
	])
		assert.ok(!matches(bad, a));
});
test("ZC-165 revalidate successful public shapes only", async (t) => {
	const s = await startHttp();
	t.after(() => {
		s.closeAllConnections();
		s.close();
	});
	const a = s.address();
	assert.ok(a && typeof a !== "string");
	const root = `http://127.0.0.1:${a.port}`;
	for (const path of [
		"/v1/catalog/status",
		"/v1/catalog/coverage",
		"/v1/plans?limit=1",
		"/v1/providers",
		"/v1/providers/synthetic-api",
		"/v1/providers/synthetic-api/plans",
	]) {
		const first = await fetch(root + path);
		assert.equal(first.status, 200);
		const tag = first.headers.get("etag");
		assert.ok(tag);
		await first.text();
		const again = await fetch(root + path, {
			headers: { "if-none-match": tag },
		});
		assert.equal(again.status, 304);
		assert.equal(await again.text(), "");
		assert.equal(again.headers.get("etag"), tag);
		const changed = await fetch(root + "/v1/plans?limit=2", {
			headers: { "if-none-match": tag },
		});
		assert.equal(changed.status, 200);
		await changed.text();
	}
	for (const path of [
		"/healthz",
		"/readyz",
		"/v1/providers/no-such-provider",
		"/v1/plans?cursor=bad",
		"/v1/quota",
	]) {
		const r = await fetch(root + path, {
			headers: { "if-none-match": "*", "content-type": "application/json" },
			...(path.endsWith("quota") ? { method: "POST", body: "{}" } : {}),
		});
		assert.notEqual(r.status, 304);
		assert.ok(!r.headers.has("etag"));
		assert.equal(r.headers.get("cache-control"), "no-store");
		await r.text();
	}
});
