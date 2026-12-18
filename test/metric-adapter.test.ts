import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as flush } from "node:timers/promises";
import { configureMetricMock } from "../scripts/metric-adapter.ts";
import {
	configureLocalTelemetry,
	observe,
	telemetryCoverage,
} from "../src/telemetry.ts";

const ledger = { reserve: () => true };
const run = () => observe("mcp", "get_plan", () => 42);
test("ZC-245 map sampled remote events to a reserved batch with bounded labels", async (t) => {
	t.after(() => configureLocalTelemetry(null));
	const points: unknown[] = [];
	const mock = {
		automaticFields: [],
		metric: (...args: unknown[]) => {
			points.push(args);
		},
	};
	configureMetricMock(mock, 1, { reserve: () => false }, () => true);
	assert.equal(run(), 42);
	await flush();
	assert.equal(points.length, 0);
	configureMetricMock(mock, 1, ledger, () => true);
	for (const p of ["cli", "stdio"] as const) {
		observe(p, "get_plan", () => 42);
		await flush();
	}
	assert.equal(points.length, 0);
	run();
	await flush();
	const labels = { tool: "get_plan", protocol: "mcp", outcome: "success" };
	const elapsed = (points[1] as unknown[])[1];
	assert.equal(typeof elapsed, "number");
	assert.deepEqual(points, [
		["zerocost.calls", 1, labels],
		["zerocost.duration_ms", elapsed, labels],
		["zerocost.response_bytes", 2, labels],
	]);
	configureMetricMock(
		{ ...mock, automaticFields: ["requestId"] },
		1,
		ledger,
		() => true,
	);
	run();
	await flush();
	assert.equal(points.length, 3);
});
test("ZC-245 failed, timed out and stalled writers never block tools or retry", async (t) => {
	t.after(() => configureLocalTelemetry(null));
	for (const fail of [
		() => {
			throw Error("canary");
		},
		() => Promise.reject(new Error("timeout")),
	]) {
		let n = 0;
		configureMetricMock(
			{
				automaticFields: [],
				metric: () => {
					n++;
					return fail();
				},
			},
			1,
			ledger,
			() => true,
		);
		assert.equal(run(), 42);
		await flush();
		assert.equal(n, 1);
		assert.equal(telemetryCoverage()?.dropped, 1);
	}
	const pending = Promise.withResolvers<void>();
	let open = true,
		n = 0;
	configureMetricMock(
		{
			automaticFields: [],
			metric: () => {
				n++;
				return pending.promise;
			},
		},
		1,
		ledger,
		() => open,
	);
	assert.equal(run(), 42);
	await flush();
	assert.equal(run(), 42);
	assert.equal(telemetryCoverage()?.dropped, 1);
	open = false;
	pending.resolve();
	await flush();
	assert.equal(n, 1);
});

test("ZC-245 removing the local collector mid-batch suppresses remaining points", async () => {
	const pending = Promise.withResolvers<void>();
	let n = 0;
	configureMetricMock(
		{
			automaticFields: [],
			metric: () => {
				n++;
				return pending.promise;
			},
		},
		1,
		ledger,
		() => true,
	);
	run();
	await flush();
	configureLocalTelemetry(null);
	pending.resolve();
	await flush();
	assert.equal(n, 1);
});
