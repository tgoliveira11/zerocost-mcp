import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { coverage } from "../scripts/coverage.ts";
import { loadCatalog } from "../src/catalog.ts";
import { catalogCoverage, coverageInput } from "../src/coverage.ts";
import { parseReferenceCatalog } from "../src/release.ts";

const c = parseReferenceCatalog(readFileSync("data/references.json"));
const as_of = "2026-12-17";
test("ZC-164 pinned definitions and aggregate-only baseline", () => {
	const r = catalogCoverage(c, { as_of, snapshot: c.digest });
	assert.deepEqual(r, catalogCoverage(c, { as_of }));
	assert.equal(r.status, "UNKNOWN");
	assert.equal("rows" in r, false);
	assert.equal("monitor" in r, false);
	const script = coverage(c, c, as_of);
	assert.equal(script.catalogOnly, r.catalogOnly);
	assert.equal(script.projectable, r.historical.projectable);
	if (
		c.digest ===
		"c2e038e70c369cdcd2334ebeb69ac8769dbb047c01bf1b3055847898506e9672"
	) {
		assert.deepEqual(
			[
				r.provider_count,
				r.plan_count,
				r.rule_count,
				r.catalogOnly,
				r.currentUnresolved,
				r.customerPeriod,
				r.dashboardOnly,
				r.referenceOnly,
			],
			[56, 56, 58, 19, 39, 6, 33, 0],
		);
		assert.deepEqual(r.historical, { projectable: 20, unresolved: 38 });
	}
});
test("ZC-164 expired evidence preserves provider population with limitations", () => {
	const older = catalogCoverage(c, { as_of });
	const stale = catalogCoverage(c, { as_of: "2099-12-31" });
	assert.equal(stale.referenceOnly, stale.rule_count);
	assert.equal(stale.indicators.expired, stale.rule_count);
	assert.equal(stale.provider_count, older.provider_count);
	assert.equal(stale.catalogOnly, 0);
});
test("ZC-164 category partition, empty inventory and strict inputs", () => {
	for (const input of [c, loadCatalog(), { ...c, plans: [] }]) {
		const r = catalogCoverage(input, { as_of });
		assert.equal(r.status, "UNKNOWN");
		assert.equal(
			r.catalogOnly + r.customerPeriod + r.dashboardOnly + r.referenceOnly,
			r.rule_count,
		);
		assert.equal(r.currentUnresolved + r.catalogOnly, r.rule_count);
	}
	assert.throws(
		() => catalogCoverage(c, { snapshot: "0".repeat(64) }),
		/SNAPSHOT_NOT_FOUND/,
	);
	for (const bad of [
		{ as_of: "2026-02-29" },
		{ snapshot: "bad" },
		{ ids: ["private"] },
	])
		assert.equal(coverageInput.safeParse(bad).success, false);
});
