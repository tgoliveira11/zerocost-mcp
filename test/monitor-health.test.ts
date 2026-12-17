import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { coverage, monitorStatus } from "../scripts/coverage.ts";
import { parseReferenceCatalog } from "../src/release.ts";

const accepted = parseReferenceCatalog(readFileSync("data/references.json"));
const day = "2026-12-17";
const n = new Set(accepted.plans.map((p) => p.provider)).size;
const run = {
	durationMs: 9,
	failures: 0,
	termFailures: 0,
	failed: false,
	discovered: 2,
};
const op = {
	inspected: n,
	updated: 1,
	unchanged: n - 1,
	unsupported: 0,
	failed: 0,
	quarantined: 0,
	proposal: "none",
};
function report(patch = {}) {
	return coverage(accepted, accepted, day, {
		...run,
		operations: { ...op, ...patch },
	}).monitor;
}
test("ZC-159 complete observation, stale and skipped reports", () => {
	const m = report();
	assert.equal(m.health, "healthy");
	assert.equal(m.lastSuccessfulExecution, day);
	assert.equal(m.discovered, 2);
	assert.equal(monitorStatus(m, "2026-12-18"), "stale");
	assert.throws(() => monitorStatus(m, "2026-12-16"));
	for (const record of [undefined, run]) {
		const absent = coverage(accepted, accepted, day, record).monitor;
		assert.equal(absent.health, "unobserved");
		assert.equal(absent.inspected, null);
		assert.equal(absent.lastSuccessfulExecution, null);
	}
});
test("ZC-159 reconcile counters and degrade partial or failed proposals", () => {
	const before = JSON.stringify(accepted);
	for (const patch of [
		{ failed: 1, unchanged: n - 2 },
		{ unsupported: 1, unchanged: n - 2 },
		{ quarantined: 1, unchanged: n - 2 },
		{ proposal: "failed" },
		{ proposal: "blocked" },
	]) {
		const m = report(patch);
		assert.equal(m.health, "degraded");
		assert.equal(m.lastSuccessfulObservation, day);
		assert.equal(m.lastSuccessfulExecution, null);
	}
	assert.equal(
		report({ failed: n, unchanged: 0, updated: 0 }).health,
		"failed",
	);
	assert.throws(() => report({ failed: 1 }));
	assert.throws(() => report({ inspected: n + 1, updated: 2 }));
	assert.equal(JSON.stringify(accepted), before);
});
