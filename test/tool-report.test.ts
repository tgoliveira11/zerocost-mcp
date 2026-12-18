import assert from "node:assert/strict";
import test from "node:test";
import { toolReport } from "../scripts/tool-report.ts";
import { inputs } from "../src/discovery.ts";

const full = (n: number) => ({
	eligible: n,
	every: 1,
	selected: n,
	completed: n,
	pending: 0,
	dropped: 0,
});
test("ZC-246 counts all registered calls once and separates transport", () => {
	const names = Object.keys(inputs);
	assert.equal(names.length, 18);
	const events = names.flatMap((tool) =>
		["rest", "mcp"].flatMap((protocol) =>
			["success", "success", "unknown"].map((outcome) => ({
				tool,
				protocol,
				outcome,
				durationMs: 2,
				responseBytes: 12,
			})),
		),
	);
	const batch = [
		...events,
		{ protocol: "mcp", tool: "transport", outcome: "limited", status: 429 },
	];
	const r = toolReport(batch, full(109));
	assert.ok(r);
	assert.equal(r.observed, 109);
	assert.equal(r.tools.length, 72);
	for (const row of r.tools)
		assert.equal(row.count, row.outcome === "success" ? 2 : 1);
	assert.deepEqual(r.transport, [
		{ protocol: "mcp", outcome: "limited", count: 1 },
	]);
	assert.deepEqual(toolReport(batch.reverse(), full(109)), r);
});
test("ZC-246 unavailable and partial populations never imply zero demand", () => {
	const event = { tool: "get_plan", protocol: "rest", outcome: "success" };
	const c = {
		eligible: 6,
		every: 2,
		selected: 3,
		completed: 1,
		dropped: 1,
		pending: 1,
	};
	const r = toolReport([event], c);
	assert.deepEqual(r?.coverage, { ...c, partial: true });
	assert.equal(r?.tools.length, 1);
	assert.equal(toolReport([], full(0)), null);
	assert.equal(toolReport([event, event], c), null);
	assert.equal(toolReport([event], { ...c, dropped: 0 }), null);
	for (const patch of [
		{ tool: "unregistered" },
		{ protocol: "cli" },
		{ outcome: "limited" },
		{ ip: "CANARY" },
	])
		assert.equal(toolReport([{ ...event, ...patch }], c), null);
});

test("ZC-246 reject inconsistent transport status and success dimensions", () => {
	const row = {
		protocol: "rest",
		tool: "transport",
		status: 429,
		outcome: "success",
	};
	for (const patch of [
		{},
		{ outcome: "invalid", status: 200 },
		{ outcome: "limited", durationMs: 1 },
		{ tool: "get_plan" },
	])
		assert.equal(toolReport([{ ...row, ...patch }], full(1)), null);
	assert.equal(
		toolReport([{ ...row, outcome: "timeout", status: 504 }], full(1))
			?.transport[0].count,
		1,
	);
});
