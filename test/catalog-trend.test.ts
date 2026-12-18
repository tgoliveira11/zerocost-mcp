import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
	catalogTrend,
	compareCoverage,
	replayBaseline,
} from "../scripts/catalog-trend.ts";

const date = "2026-12-17";
const snapshot = readFileSync("data/references.json");
const previous = readFileSync("data/references-previous.json");
const batch = { date, snapshot };
test("ZC-249 dated public classifier and separate historical definition", () => {
	const c = catalogTrend(date, date, [batch])[0].coverage;
	assert.ok(c);
	assert.equal(c.methodology, "account-anchor-v1");
	if (
		c.snapshot ===
		"c2e038e70c369cdcd2334ebeb69ac8769dbb047c01bf1b3055847898506e9672"
	) {
		assert.deepEqual(
			[c.provider_count, c.rule_count, c.catalogOnly, c.currentUnresolved],
			[56, 58, 19, 39],
		);
		assert.deepEqual(c.historical, { projectable: 20, unresolved: 38 });
	}
	assert.equal(
		c.rule_count,
		c.catalogOnly + c.referenceOnly + c.customerPeriod + c.dashboardOnly,
	);
	assert.equal(
		compareCoverage(c, { ...c, methodology: "future" } as unknown as typeof c)
			.alerts,
		null,
	);
});
test("ZC-249 repeated snapshot expiry and independent snapshot changes", () => {
	const days = Array.from({ length: 15 }, (_, i) => ({
		date: `2026-12-${17 + i}`,
		snapshot,
	}));
	const result = catalogTrend("2026-12-16", "2026-12-31", [
		{ date: "2026-12-16", snapshot: previous },
		...days,
	]);
	assert.equal(result[1].comparison?.snapshotChanged, true);
	if (
		result[1].coverage?.snapshot ===
		"c2e038e70c369cdcd2334ebeb69ac8769dbb047c01bf1b3055847898506e9672"
	) {
		for (const alert of [
			"expired-increased",
			"reference-only-increased",
			"catalog-only-decreased",
		])
			assert.ok(result.some((r) => r.comparison?.alerts?.includes(alert)));
	}
});
test("ZC-249 unknown gaps invalidate adjacent comparisons and conflicts fail closed", () => {
	const end = "2026-12-19";
	const last = { date: end, snapshot };
	const once = catalogTrend(date, end, [batch, last]);
	assert.deepEqual(catalogTrend(date, end, [last, batch, batch]), once);
	assert.equal(once[1].coverage, null);
	assert.equal(once[2].comparison, null);
	assert.throws(
		() => catalogTrend(date, date, [batch, { date, snapshot: previous }]),
		/CONFLICT/,
	);
	assert.throws(() => catalogTrend(date, "2029-01-01", []));
});

test("ZC-249 never substitute a wall-clock date for a missing observation date", () => {
	for (const invalid of [
		undefined,
		null,
		"2026-12-17T01:00:00Z",
		"2026-02-30",
	]) {
		assert.throws(
			() => catalogTrend(date, date, [{ date: invalid as string, snapshot }]),
			/INVALID_BATCH/,
		);
	}
});

test("ZC-249 replay rejects a different digest rather than relabeling a new catalog", () => {
	const digest = catalogTrend(date, date, [batch])[0].coverage?.snapshot;
	if (
		digest !==
		"c2e038e70c369cdcd2334ebeb69ac8769dbb047c01bf1b3055847898506e9672"
	) {
		assert.throws(() => replayBaseline(snapshot), /UNEXPECTED_BASELINE/);
		return;
	}
	const rows = replayBaseline(snapshot);
	assert.equal(rows.length, 15);
	assert.equal(rows[0].coverage?.indicators.expired, 0);
	assert.equal(rows[14].coverage?.indicators.expired, 58);
	assert.equal(rows[14].coverage?.referenceOnly, 58);
	assert.deepEqual(
		rows.filter((r) => r.comparison?.alerts?.length).map((r) => r.date),
		["2026-12-23", "2026-12-24"],
	);
	assert.throws(() => replayBaseline(previous), /UNEXPECTED_BASELINE/);
});
