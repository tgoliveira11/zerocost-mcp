import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { coverage } from "../scripts/coverage.ts";
import { monitorTrend, scheduledTrend } from "../scripts/monitor-trend.ts";
import { parseReferenceCatalog } from "../src/release.ts";

const date = "2026-12-17",
	end = "2026-12-18",
	asOf = "2026-12-19T03:17:00Z";
const catalog = parseReferenceCatalog(readFileSync("data/references.json"));
const n = new Set(catalog.plans.map((p) => p.provider)).size;
function report(day: string, failed = 0, proposal = "candidate") {
	return coverage(catalog, catalog, day, {
		durationMs: 9,
		failed: false,
		failures: 0,
		termFailures: 0,
		discovered: 1,
		operations: {
			inspected: n,
			updated: 1,
			unchanged: n - 1 - failed,
			failed,
			unsupported: 0,
			quarantined: 0,
			proposal,
		},
	}).monitor;
}

test("ZC-250 daily deadline distinguishes pending, missed and unobserved", () => {
	assert.equal(
		monitorTrend(date, date, "2026-12-18T03:16:59Z", []).counts.pending,
		1,
	);
	const missing = monitorTrend(date, end, "2026-12-18T03:17:00Z", []);
	assert.equal(missing.counts.missing, 1);
	assert.equal(missing.points[0].summary, null);
	assert.equal(missing.points[1].health, "pending");
	const none = coverage(catalog, catalog, date).monitor;
	assert.equal(monitorTrend(date, date, asOf, [none]).counts.missing, 1);
});

test("ZC-250 partial collections and failed proposals stay distinct and replay safely", () => {
	const a = report(date, 1),
		b = report(end, 0, "failed");
	const result = monitorTrend(date, end, asOf, [a, b]);
	assert.deepEqual(result, monitorTrend(date, end, asOf, [b, a, b]));
	assert.deepEqual(result.counts, {
		healthy: 0,
		degraded: 2,
		failed: 0,
		missing: 0,
		pending: 0,
		proposalFailures: 1,
		blockedProposals: 0,
	});
	assert.equal(result.points[0].summary?.proposal, "candidate");
	assert.equal(result.points[1].summary?.lastSuccessfulExecution, null);
	assert.equal(
		monitorTrend(date, date, asOf, [report(date)]).counts.healthy,
		1,
	);
});
test("ZC-250 reject raw data, conflicting runs, fabricated health and future observations", () => {
	const a = report(date);
	for (const invalid of [
		[a, report(date, 1)],
		[{ ...a, raw: "private" }],
		[{ ...a, proposal: "failed" }],
		[{ ...a, inspected: n + 1 }],
		[{ ...a, lastSuccessfulExecution: null }],
	]) {
		assert.throws(() => monitorTrend(date, end, asOf, invalid));
	}
	assert.throws(() => monitorTrend(date, date, "2026-12-17T03:16:59Z", [a]));
});

test("ZC-250 cron agreement, slot and completion checks, and duplicate run identity", () => {
	const workflow = readFileSync(
		".github/workflows/catalog-monitor.yml",
		"utf8",
	);
	assert.deepEqual(workflow.match(/- cron:.+/g), ["- cron: '17 3 * * *'"]);
	const run = {
		event: "schedule",
		runId: "1234567890123",
		completedAt: "2026-12-17T03:20:00.000Z",
		summary: report(date, 1),
	};
	const observed = scheduledTrend(date, end, asOf, [run]);
	assert.deepEqual(observed, scheduledTrend(date, end, asOf, [run, run]));
	assert.ok(!JSON.stringify(observed).includes(run.runId));
	assert.equal(observed.counts.degraded, 1);
	assert.equal(observed.counts.missing, 1);
	for (const bad of [
		{ event: "workflow_dispatch" },
		{ completedAt: "2026-12-17T03:16:00.000Z" },
		{ completedAt: "2026-12-19T03:17:00.001Z" },
		{ runId: "3" },
		{ raw: "private" },
		{ summary: report(end) },
	]) {
		assert.throws(() =>
			scheduledTrend(date, end, asOf, [run, { ...run, ...bad }]),
		);
	}
	const late = scheduledTrend(date, end, asOf, [
		{ ...run, completedAt: "2026-12-18T03:17:00.000Z" },
	]);
	assert.deepEqual(late.lateDays, [date]);
	assert.equal(late.counts.missing, 2);
});

test("ZC-250 executable scheduled fixture distinguishes health, failed proposals and absent days", () => {
	const fixture = JSON.parse(
		readFileSync("examples/monitor-trend.json", "utf8"),
	);
	const result = scheduledTrend(
		"2026-12-15",
		"2026-12-18",
		"2026-12-18T03:17:00Z",
		fixture,
	);
	assert.deepEqual(
		result.points.map((p) => p.health),
		["degraded", "degraded", "missing", "pending"],
	);
	assert.equal(result.counts.proposalFailures, 1);
	assert.equal(result.points[0].summary?.failed, 1);
	assert.equal(result.points[1].summary?.proposal, "failed");
});
