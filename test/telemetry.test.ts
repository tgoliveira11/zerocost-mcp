import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import {
	configureLocalTelemetry,
	type LocalCollector,
	observe,
	observeRejection,
} from "../src/telemetry.ts";

const noop = { record: () => {} };
const mock: LocalCollector = {
	calls: { add: () => {} },
	responseBytes: noop,
	durationMs: noop,
};

test("ZC-157 no-op, safe labels, immutable sampled span events and failure canaries", async (t) => {
	t.after(() => configureLocalTelemetry(null));
	const answer = { result: { status: "UNKNOWN", secret: "canary" } };
	assert.equal(
		observe("cli", "get_plan", () => answer),
		answer,
	);
	const calls: unknown[] = [];
	const events: unknown[] = [];
	const sizes: number[] = [];
	configureLocalTelemetry(
		{
			...mock,
			calls: { add: (n, l) => calls.push([n, l]) },
			responseBytes: { record: (n) => sizes.push(n) },
			span: { addEvent: (_, v) => events.push(v) },
		},
		1,
	);
	assert.equal(
		observe("rest", "get_plan", () => answer),
		answer,
	);
	await tick();
	assert.deepEqual(sizes, [Buffer.byteLength(JSON.stringify(answer))]);
	assert.deepEqual(calls, [
		[1, { protocol: "rest", tool: "get_plan", outcome: "unknown" }],
	]);
	assert.equal(events.length, 1);
	const failure = new Error("canary");
	assert.throws(
		() =>
			observe("mcp", "get_plan", () => {
				throw failure;
			}),
		(e) => e === failure,
	);
	await tick();
	assert.equal(events.length, 2);
	assert.ok(Object.isFrozen(events[0]));
	assert.ok(!JSON.stringify([calls, events]).includes("canary"));
	observe("stdio", "untrusted", () => answer);
	await tick();
	assert.equal(calls.length, 2);
	observeRejection("rest", 429);
	await tick();
	assert.deepEqual(calls[2], [
		1,
		{ tool: "transport", protocol: "rest", outcome: "limited" },
	]);
});

test("ZC-157 bounded loss under stalled sinks and immediate withdrawal", async (t) => {
	t.after(() => configureLocalTelemetry(null));
	let count = 0;
	let release = () => {};
	const gate = new Promise<void>((done) => {
		release = done;
	});
	configureLocalTelemetry(
		{
			...mock,
			event: () => {
				count++;
				return gate;
			},
		},
		1,
	);
	observeRejection("mcp", 413);
	await tick();
	for (let i = 0; i < 10000; i++)
		assert.equal(
			observe("cli", "get_plan", () => i),
			i,
		);
	await tick();
	assert.equal(count, 1);
	release();
	await tick();
	observeRejection("mcp", 429);
	configureLocalTelemetry(null);
	await tick();
	assert.equal(count, 1);
	for (const event of [
		() => {
			throw new Error("secret");
		},
		() => Promise.reject(new Error("secret")),
	]) {
		configureLocalTelemetry({ ...mock, event }, 1);
		assert.equal(
			observe("cli", "get_plan", () => 42),
			42,
		);
		await tick();
	}
});

test("ZC-157 active local instrumentation preserves SDK stdio", {
	timeout: 10000,
}, async () => {
	const client = new Client(
		{ name: "offline", version: "1.0.0" },
		{ versionNegotiation: { mode: "legacy" } },
	);
	try {
		await client.connect(
			new StdioClientTransport({
				command: process.execPath,
				args: [
					"--input-type=module",
					"-e",
					`
 import {configureLocalTelemetry} from "./src/telemetry.ts";
 import {startStdio} from "./src/mcp.ts";
 const histogram={record(){}};
 configureLocalTelemetry({calls:{add(){}},durationMs:histogram,responseBytes:histogram,event(){throw Error("canary")}},1);
 startStdio();
 `,
				],
			}),
		);
		for (let i = 0; i < 2; i++) {
			const result = await client.callTool({
				name: "get_catalog_status",
				arguments: {},
			});
			assert.ok(result.structuredContent);
			assert.ok(!JSON.stringify(result).includes("canary"));
		}
	} finally {
		await client.close();
	}
});
