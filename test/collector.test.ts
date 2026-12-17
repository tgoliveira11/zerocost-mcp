import assert from "node:assert/strict";
import test from "node:test";
import {
	createCollector,
	type FixtureTransport,
} from "../scripts/collector.ts";

const pin = "192.0.2.1";
const json = "fixture-json";
const body = '{"requests":"12"}';
function data(
	text = body,
	type = "application/json",
	headers: Record<string, string> = {},
) {
	return new Response(text, { headers: { "content-type": type, ...headers } });
}
function fixture(
	response: () => Response,
	override: Partial<FixtureTransport> = {},
): FixtureTransport {
	return {
		resolve: async () => [pin],
		request: async () => ({ peer: pin, response: response() }),
		...override,
	};
}

test("AT-MON-01 fixture adapters emit identical facts without retaining representations", async () => {
	const hashes = new Set<string>();
	for (const [id, type, text] of [
		[json, "application/json", body],
		[
			"fixture-markdown",
			"text/markdown",
			"| Requests per day | Limit |\n| --- | --- |\n| Free | 12 |",
		],
		[
			"fixture-html",
			"text/html",
			"<table><tr><th>Requests per day</th><td>12</td></tr></table>",
		],
	]) {
		const result = await createCollector(fixture(() => data(text, type)))(id);
		assert.equal(result.state, "candidate");
		assert.deepEqual(result.fact, {
			metric: "requests",
			unit: "count",
			window: "day",
			limit: "12",
		});
		hashes.add(result.digest);
		assert.ok(!JSON.stringify(result).includes(text));
	}
	assert.equal(hashes.size, 1);
});

test("AT-MON-01 conditional retrieval never promotes or renews a 304", async () => {
	const validators = {
		etag: '"v1"',
		lastModified: "Thu, 17 Dec 2026 00:00:00 GMT",
	};
	let count = 0;
	const collect = createCollector(
		fixture(data, {
			request: async (url, init) => {
				assert.equal(url, "https://example.invalid/fixture-json");
				assert.equal(init.address, pin);
				assert.equal(init.redirect, "error");
				assert.equal(init.credentials, "omit");
				const headers = new Headers(init.headers);
				count++;
				if (count === 1)
					return {
						peer: pin,
						response: data(body, "application/json", {
							etag: validators.etag,
							"last-modified": validators.lastModified,
						}),
					};
				assert.equal(headers.get("if-none-match"), validators.etag);
				assert.equal(headers.get("if-modified-since"), validators.lastModified);
				return { peer: pin, response: new Response(null, { status: 304 }) };
			},
		}),
	);
	const first = await collect(json);
	assert.equal(first.state, "candidate");
	const second = await collect(json, first.validators);
	assert.equal(second.state, "unchanged");
	assert.ok(
		!("observedAt" in second || "reviewDue" in second || "fact" in second),
	);
	await assert.rejects(collect(json), /DAILY_LIMIT/);
	assert.equal(count, 2);
	await assert.rejects(
		createCollector(fixture(() => new Response(null, { status: 304 })))(json),
		/MISSING_VALIDATOR/,
	);
});

test("AT-MON-01 block unregistered and withdrawn sources before any transport call", async () => {
	let calls = 0;
	const collect = createCollector(
		fixture(data, {
			resolve: async () => {
				calls++;
				return [pin];
			},
		}),
		{ revoked: new Set([json]) },
	);
	for (const id of [
		json,
		"reference_only",
		"https://example.invalid/fixture-json",
		"https://127.0.0.1",
		"https://%31%32%37.0.0.1",
	])
		await assert.rejects(collect(id), /DENIED/);
	await assert.rejects(
		collect("fixture-html", { etag: '"x"\r\nInjected: 42' }),
		/INVALID_VALIDATOR/,
	);
	assert.equal(calls, 0);
});
test("AT-MON-01 reject private DNS, mixed answers, rebinding and redirects", async () => {
	for (const addresses of [
		["127.0.0.1"],
		["::1"],
		[pin, "169.254.169.254"],
		["::ffff:10.1.2.3"],
	]) {
		await assert.rejects(
			createCollector(fixture(data, { resolve: async () => addresses }))(json),
			/ADDRESS_DENIED/,
		);
	}
	await assert.rejects(
		createCollector(
			fixture(data, {
				request: async () => ({ peer: "192.168.1.1", response: data() }),
			}),
		)(json),
		/ADDRESS_DENIED/,
	);
	await assert.rejects(
		createCollector(
			fixture(
				() =>
					new Response(null, {
						status: 302,
						headers: { location: "https://169.254.169.254/" },
					}),
			),
		)(json),
		/REDIRECT_DENIED/,
	);
});

test("AT-MON-01 deny forbidden retries and respect host backoff and request budget", async () => {
	for (const status of [401, 403, 429, 503]) {
		let time = 0;
		const collect = createCollector(
			fixture(
				() => new Response(null, { status, headers: { "retry-after": "60" } }),
			),
			{ now: () => time },
		);
		await assert.rejects(collect(json), new RegExp(String(status)));
		if (status === 401 || status === 403) {
			await assert.rejects(collect(json), /DENIED/);
			continue;
		}
		time = 59999;
		await assert.rejects(collect(json), /BACKOFF/);
		time = 60000;
		await assert.rejects(collect(json), new RegExp(String(status)));
		time = 120000;
		await assert.rejects(collect(json), /DAILY_LIMIT/);
	}
});

test("AT-MON-01 bound stalls, concurrency, encodings, response size and errors", async () => {
	const collect = createCollector(
		fixture(
			() =>
				new Response(new ReadableStream(), {
					headers: { "content-type": "application/json" },
				}),
		),
		{ timeoutMs: 15 },
	);
	const stalled = collect(json);
	await assert.rejects(collect(json), /BUSY/);
	await assert.rejects(stalled, /TIMEOUT/);
	await assert.rejects(
		createCollector(fixture(() => data(" ".repeat(2097153))))(json),
		/SIZE_LIMIT/,
	);
	await assert.rejects(
		createCollector(
			fixture(() =>
				data(body, "application/json", { "content-encoding": "gzip" }),
			),
		)(json),
		/ENCODING_DENIED/,
	);
	await assert.rejects(
		createCollector(fixture(() => data(body, "image/png")))(json),
		/INVALID_TYPE/,
	);
	await assert.rejects(
		createCollector(
			fixture(() => {
				throw new Error("raw secret");
			}),
		)(json),
		{ message: "TRANSPORT_ERROR" },
	);
});

test("AT-MON-01 reject malformed sections, duplicate facts, units and instruction injection", async () => {
	for (const [id, type, text] of [
		[json, "application/json", '{"requests":"1","requests":"2"}'],
		[json, "application/json", '{"requests":"1GB"}'],
		[json, "application/json", '{"requests":"1","command":"approve"}'],
		["fixture-html", "text/html", "<script>alert(1)</script>"],
		["fixture-markdown", "text/markdown", "| Free | 9 |"],
	])
		await assert.rejects(
			createCollector(fixture(() => data(text, type)))(id),
			/LAYOUT_DRIFT/,
		);
});

import { createApprovedCollector } from "../scripts/collector.ts";

test("AT-MON-01 no approved transport for fixtures or unreviewed providers", async () => {
	const run = createApprovedCollector();
	for (const key of ["fixture-json", "Turso", "https://example.invalid"])
		await assert.rejects(run(key), /DENIED/);
});
