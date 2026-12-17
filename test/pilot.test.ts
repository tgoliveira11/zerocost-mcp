import assert from "node:assert/strict";
import test from "node:test";
import { countSample, withPilot } from "../src/pilot.ts";
import { observe, observeRejection } from "../src/telemetry.ts";

test("ZC-254 exact deployment and absolute expiry, fail closed across concurrent requests", async (t) => {
	const start = 1800000000000;
	const sha = "b".repeat(40);
	const token = `${sha}:${start}`;
	const env = {
		VERCEL: "1",
		VERCEL_ENV: "production",
		VERCEL_GIT_COMMIT_REF: "vercel-production",
		VERCEL_GIT_COMMIT_SHA: sha,
		ZEROCOST_METRICS_PILOT: token,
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
	const run = () => withPilot(emit, call, () => 0);
	for (const [name, wrong] of Object.entries({
		...env,
		VERCEL: "0",
		VERCEL_ENV: "preview",
		VERCEL_GIT_COMMIT_REF: "main",
		VERCEL_GIT_COMMIT_SHA: "a".repeat(40),
		ZEROCOST_METRICS_PILOT: `${token}x`,
	})) {
		process.env[name] = wrong;
		run();
		Object.assign(process.env, env);
		delete process.env[name];
		run();
		Object.assign(process.env, env);
	}
	clock.mock.mockImplementation(() => start - 1);
	run();
	clock.mock.mockImplementation(() => start);
	withPilot(
		emit,
		() =>
			countSample({
				protocol: "rest",
				tool: "get_plan",
				outcome: "success",
				ip: "secret",
			}),
		() => 0,
	);
	withPilot(
		emit,
		() => observeRejection("cli", 429),
		() => 0,
	);
	withPilot(emit, call, () => {
		throw Error();
	});
	assert.equal(events.length, 0);
	await Promise.all(
		Array.from({ length: 100 }, (_, i) =>
			withPilot(
				emit,
				async () => {
					await Promise.resolve();
					call();
					observeRejection("mcp", 429);
				},
				() => i,
			),
		),
	);
	assert.deepEqual(events, [
		[
			"zerocost.sampled_calls",
			1,
			{ protocol: "rest", tool: "get_catalog_status", outcome: "unknown" },
		],
	]);
	withPilot(
		() => {
			throw Error("offline");
		},
		call,
		() => 0,
	);
	withPilot(
		emit,
		() => {
			delete process.env.ZEROCOST_METRICS_PILOT;
			call();
		},
		() => 0,
	);
	Object.assign(process.env, env);
	withPilot(
		emit,
		() => {
			clock.mock.mockImplementation(() => start + 86400000);
			call();
		},
		() => 0,
	);
	run();
	assert.equal(events.length, 1);
	clock.mock.mockImplementation(() => start + 86399999);
	withPilot(
		emit,
		() => observeRejection("mcp", 429),
		() => 0,
	);
	assert.deepEqual(events[1], [
		"zerocost.sampled_calls",
		1,
		{ protocol: "mcp", tool: "transport", outcome: "limited" },
	]);
});
