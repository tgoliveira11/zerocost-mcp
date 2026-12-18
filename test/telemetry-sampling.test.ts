import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import { withMetrics } from "../src/hosted-metrics.ts";
import {
	configureLocalTelemetry,
	observe,
	telemetryCoverage,
} from "../src/telemetry.ts";

function fixture() {
	const writes: number[] = [];
	let call = 0;
	const record = () => {
		writes.push(call);
	};
	const sink = {
		calls: { add: record },
		durationMs: { record },
		responseBytes: { record },
	};
	return { writes, sink, run: () => observe("cli", "get_plan", () => ++call) };
}
test("ZC-243 one sampling decision before all instruments", async (t) => {
	t.after(() => configureLocalTelemetry(null));
	const { writes, sink, run } = fixture();
	configureLocalTelemetry(sink, 10);
	for (let i = 1; i <= 100; i++) {
		assert.equal(run(), i);
		await tick();
	}
	assert.deepEqual(
		writes,
		Array.from({ length: 10 }, (_, i) => Array(3).fill((i + 1) * 10)).flat(),
	);
	assert.deepEqual(telemetryCoverage(), {
		every: 10,
		eligible: 100,
		selected: 10,
		dropped: 0,
		completed: 10,
		pending: 0,
		selectionRate: 0.1,
		billingExact: false,
	});
});
test("ZC-243 absent, zero or invalid configuration is disabled", async () => {
	for (const every of [undefined, 0, -1, 10001, NaN, Infinity, 1.1]) {
		const { writes, sink, run } = fixture();
		configureLocalTelemetry(sink, every);
		assert.equal(run(), 1);
		await tick();
		assert.deepEqual(writes, []);
		assert.equal(telemetryCoverage(), null);
	}
});
test("ZC-243 busy and failed delivery count separately from selection", async (t) => {
	t.after(() => configureLocalTelemetry(null));
	const { writes, sink, run } = fixture();
	configureLocalTelemetry(
		{
			...sink,
			event() {
				throw Error("synthetic");
			},
		},
		2,
	);
	for (let i = 0; i < 4; i++) run();
	assert.equal(telemetryCoverage()?.pending, 1);
	await tick();
	assert.equal(writes.length, 3);
	assert.deepEqual(telemetryCoverage(), {
		every: 2,
		eligible: 4,
		selected: 2,
		dropped: 2,
		completed: 0,
		pending: 0,
		selectionRate: 0.5,
		billingExact: false,
	});
});

test("ZC-243 ZC-254 local sampling never thins hosted counters or serializes responses", async (t) => {
	const saved = process.env;
	t.after(() => {
		configureLocalTelemetry(null);
		process.env = saved;
	});
	const { sink, writes } = fixture();
	configureLocalTelemetry(sink, 10);
	assert.equal(telemetryCoverage()?.every, 10);
	process.env = {
		VERCEL: "1",
		VERCEL_ENV: "production",
		VERCEL_GIT_COMMIT_REF: "vercel-production",
		VERCEL_GIT_COMMIT_SHA: "b".repeat(40),
		ZEROCOST_METRICS: "all-calls-v1",
	};
	let serialized = 0;
	const response = {
		toJSON() {
			serialized++;
			return "CANARY";
		},
	};
	const events: unknown[] = [];
	for (let i = 0; i < 20; i++) {
		withMetrics(
			(...args) => events.push(args),
			() => {
				for (let j = 0; j < 2; j++)
					assert.equal(
						observe("mcp", "get_plan", () => response),
						response,
					);
			},
		);
	}
	await tick();
	assert.equal(serialized, 0);
	assert.deepEqual(writes, []);
	assert.equal(telemetryCoverage()?.eligible, 0);
	assert.deepEqual(
		events,
		Array.from({ length: 20 }, () => [
			"zerocost.calls",
			1,
			{ protocol: "mcp", tool: "get_plan", outcome: "success" },
		]),
	);
});
