import assert from "node:assert/strict";
import test from "node:test";
import { countCall, withMetrics } from "../src/hosted-metrics.ts";
import { observe, observeRejection } from "../src/telemetry.ts";

test("ZC-254 hosted metrics require explicit consent and isolate concurrent requests", async (t) => {
	const start = 1800000000000;
	const sha = "b".repeat(40);
	const token = "all-calls-v1";
	const env = {
		VERCEL: "1",
		VERCEL_ENV: "production",
		VERCEL_GIT_COMMIT_REF: "vercel-production",
		VERCEL_GIT_COMMIT_SHA: sha,
		ZEROCOST_METRICS: token,
	};
	const prior = process.env;
	process.env = { ...env };
	t.after(() => {
		process.env = prior;
	});
	const clock = t.mock.method(Date, "now", () => start);
	const events: unknown[] = [];
	const emit = (...args: unknown[]) => {
		events.push(args);
	};
	const call = () =>
		observe("rest", "get_catalog_status", () => ({
			secret: "never",
			result: { status: "UNKNOWN" },
		}));
	const run = () => withMetrics(emit, call);
	for (const [name, wrong] of Object.entries({
		...env,
		VERCEL: "0",
		VERCEL_ENV: "preview",
		VERCEL_GIT_COMMIT_REF: "main",
		VERCEL_GIT_COMMIT_SHA: "A".repeat(40),
		ZEROCOST_METRICS: `${token}x`,
	})) {
		process.env[name] = wrong;
		run();
		Object.assign(process.env, env);
		delete process.env[name];
		run();
		Object.assign(process.env, env);
	}
	for (const invalid of [
		"",
		sha.slice(1),
		`${sha}0`,
		"g".repeat(40),
		`${sha}\n`,
	]) {
		process.env.VERCEL_GIT_COMMIT_SHA = invalid;
		run();
	}
	Object.assign(process.env, env);
	for (const invalid of [
		"sampled-calls-v1",
		"",
		"1",
		"true",
		`${token} `,
		token.toUpperCase(),
	]) {
		process.env.ZEROCOST_METRICS = invalid;
		run();
	}
	Object.assign(process.env, env);
	for (const stale of ["", `${sha}:${start}`]) {
		process.env.ZEROCOST_METRICS_PILOT = stale;
		run();
	}
	delete process.env.ZEROCOST_METRICS_PILOT;
	withMetrics(emit, () =>
		countCall({
			protocol: "rest",
			tool: "get_plan",
			outcome: "success",
			ip: "secret",
		}),
	);
	withMetrics(emit, () => observeRejection("cli", 429));
	assert.equal(events.length, 0);
	const calls = Array.from({ length: 100 }, () => [] as unknown[]);
	await Promise.all(
		calls.map((bucket) =>
			withMetrics(
				(...args) => {
					bucket.push(args);
				},
				async () => {
					await Promise.resolve();
					call();
					observeRejection("mcp", 429);
				},
			),
		),
	);
	for (const bucket of calls)
		assert.deepEqual(bucket, [
			[
				"zerocost.calls",
				1,
				{ protocol: "rest", tool: "get_catalog_status", outcome: "unknown" },
			],
		]);
	withMetrics(() => {
		throw Error("offline");
	}, call);
	withMetrics(emit, () => {
		delete process.env.ZEROCOST_METRICS;
		call();
	});
	Object.assign(process.env, env);
	withMetrics(emit, () => {
		process.env.VERCEL_GIT_COMMIT_SHA = "a".repeat(40);
		call();
	});
	withMetrics(emit, () => {
		process.env.ZEROCOST_METRICS_PILOT = "";
		call();
	});
	delete process.env.ZEROCOST_METRICS_PILOT;
	assert.equal(events.length, 0);
	clock.mock.mockImplementation(() => start + 365 * 86400000);
	withMetrics(emit, () => observeRejection("mcp", 429));
	assert.deepEqual(events[0], [
		"zerocost.calls",
		1,
		{ protocol: "mcp", tool: "transport", outcome: "limited" },
	]);
});
