import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import {
	configureLocalTelemetry,
	type LocalCollector,
	observe,
} from "../src/telemetry.ts";

function recorder(automaticFields: string[] = []) {
	const writes: unknown[] = [];
	const record = (...fields: unknown[]) => {
		writes.push(fields);
	};
	const sink: LocalCollector = {
		automaticFields,
		calls: { add: record },
		durationMs: { record },
		responseBytes: { record },
		span: { addEvent: record },
		event: record,
	};
	return { sink, writes };
}
const attempt = (tool = "get_plan") =>
	observe("rest", tool, () => ({ prompt: "private", optIn: true }));
test("ZC-242 no automatic opt-in, platform activation or unreviewed enrichment", async (t) => {
	t.after(() => configureLocalTelemetry(null));
	const { sink, writes } = recorder();
	attempt();
	for (const gate of [
		() => false,
		() => {
			throw Error("private");
		},
	]) {
		configureLocalTelemetry(sink, 1, gate);
		attempt();
		await tick();
	}
	for (const field of [
		"deploymentId",
		"pathType",
		"requestId",
		"region",
		"other",
	]) {
		configureLocalTelemetry({ ...sink, automaticFields: [field] }, 1);
		attempt();
		await tick();
	}
	const original = process.env.VERCEL;
	try {
		process.env.VERCEL = "0";
		configureLocalTelemetry(sink, 1);
		attempt();
		await tick();
	} finally {
		if (original === undefined) delete process.env.VERCEL;
		else process.env.VERCEL = original;
	}
	assert.deepEqual(writes, []);
});
test("ZC-242 drop malformed events, discard queued work and stop between writes", async (t) => {
	t.after(() => configureLocalTelemetry(null));
	const { sink, writes } = recorder();
	let allowed = true;
	configureLocalTelemetry(sink, 1, () => allowed);
	for (const tool of [
		"secret",
		"192.0.2.1",
		"https://example.invalid",
		"private prompt",
	]) {
		attempt(tool);
		await tick();
	}
	attempt();
	allowed = false;
	await tick();
	assert.deepEqual(writes, []);
	configureLocalTelemetry(
		{
			...sink,
			calls: {
				add() {
					configureLocalTelemetry(null);
				},
			},
		},
		1,
	);
	attempt();
	await tick();
	assert.deepEqual(writes, []);
});
