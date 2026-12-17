import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { coverage, markdown } from "../scripts/coverage.ts";
import { parseReferenceCatalog } from "../src/release.ts";

const load = (s = "") =>
	parseReferenceCatalog(readFileSync("data/references" + s + ".json"));
const a = load(),
	b = load("-previous"),
	day = "2026-12-17";
const run = {
	durationMs: 25,
	failed: false,
	failures: 0,
	termFailures: 0,
	discovered: 0,
};
test("ZC-147 baseline and previous digest reconcile without double counting", () => {
	const r = coverage(a, b, day);
	if (
		a.digest ===
		"c2e038e70c369cdcd2334ebeb69ac8769dbb047c01bf1b3055847898506e9672"
	) {
		assert.deepEqual(
			[
				r.providers,
				r.total,
				r.projectable,
				r.unresolved,
				r.indicators.missingAggregation,
				r.indicators.missingReset,
			],
			[56, 58, 20, 38, 17, 38],
		);
	}
	assert.equal(
		r.catalogOnly + r.customerPeriod + r.dashboardOnly + r.referenceOnly,
		r.total,
	);
	assert.equal(r.previous, b.digest);
	assert.deepEqual(r, coverage(a, b, day));
	assert.ok(markdown(r).includes(r.snapshot));
});
test("ZC-147 customer periods remain conditional", () => {
	const sample = structuredClone(a);
	const r = sample.plans[0].rules[0];
	Object.assign(sample.plans[0].source, {
		checkedAt: day,
		reviewDue: "2027-01-01",
	});
	Object.assign(r, {
		window: "month",
		resetBasis: "billing-cycle",
		aggregation: "sum",
		resetZone: "unknown",
		termEvidence: undefined,
		fieldEvidence: undefined,
		effectiveFrom: undefined,
		effectiveTo: undefined,
	});
	const x = coverage(sample, b, day, { ...run, temporalInputs: [r.id] });
	assert.equal(x.customerPeriod, 1);
	for (const patch of [{ window: "day" }, { aggregation: "peak" }]) {
		const other = structuredClone(sample);
		Object.assign(other.plans[0].rules[0], patch);
		assert.equal(
			coverage(other, b, day, { ...run, temporalInputs: [r.id] })
				.customerPeriod,
			0,
		);
	}
	assert.equal(x.projectable, coverage(sample, b, day).projectable);
	assert.throws(() =>
		coverage(a, b, day, { ...run, temporalInputs: ["nonexistent-id"] }),
	);
});
test("ZC-147 failed collection cannot renew old evidence", () => {
	const before = JSON.stringify(a);
	const r = coverage(a, b, "2099-12-31", { ...run, failed: true, failures: 1 });
	assert.equal(r.health, "failed");
	assert.equal(r.projectable, 0);
	assert.equal(r.indicators.expired, r.total);
	assert.equal(JSON.stringify(a), before);
	assert.equal(
		coverage(a, b, day, { ...run, termFailures: 1 }).health,
		"degraded",
	);
});
test("ZC-147 empty universe, corrected, added and removed rules", () => {
	const empty = { ...b, plans: [] };
	assert.equal(coverage(empty, b, day).ratio, null);
	assert.equal(
		coverage(empty, b, day).delta.removed.length,
		coverage(b, empty, day).delta.added.length,
	);
	const c = structuredClone(a);
	const rule = c.plans[0].rules[0];
	rule.limit = rule.limit === "42" ? "43" : "42";
	assert.deepEqual(coverage(c, a, day).delta.corrected, [rule.id]);
});
test("ZC-147 account requirements and eligibility-only edits remain visible", () => {
	const c = structuredClone(a);
	const p = c.plans[0];
	p.commercial = p.commercial === "yes" ? "no" : "yes";
	const r = coverage(c, a, day);
	assert.deepEqual(r.delta.corrected, p.rules.map((x) => x.id).sort());
	assert.equal(
		r.indicators.accountAnchorRequired,
		c.plans
			.flatMap((x) => x.rules)
			.filter((x) => x.resetBasis === "billing-cycle").length,
	);
});
test("ZC-147 historical estimates and account-aware results reconcile separately", () => {
	const r = coverage(a, b, day);
	const accounts = r.rows
		.filter((row) => row.accountAnchorRequired)
		.map((row) => row.id);
	const withInputs = coverage(a, b, day, { ...run, temporalInputs: accounts });
	assert.equal(withInputs.catalogOnly, r.catalogOnly);
	if (
		a.digest ===
		"c2e038e70c369cdcd2334ebeb69ac8769dbb047c01bf1b3055847898506e9672"
	) {
		assert.deepEqual(
			[
				r.projectable,
				r.catalogOnly,
				r.currentUnresolved,
				withInputs.customerPeriod,
			],
			[20, 19, 39, 6],
		);
	}
});
