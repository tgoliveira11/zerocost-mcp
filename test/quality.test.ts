import assert from "node:assert/strict";
import test from "node:test";
import { loadCatalog } from "../src/catalog.ts";
import { estimates } from "../src/estimates.ts";
import { calculationQuality } from "../src/quality.ts";

const scenario = {
	provider: "Render",
	metric: "requests",
	unit: "count",
	scope: "account",
	window: "day",
	usage: "1",
	limit: "1",
};
test("ZC-158 count actual requested scenarios, exclude unrequested catalog entries", () => {
	const page = estimates(loadCatalog(), {
		scenarios: [scenario, { ...scenario, provider: "Cloudflare", usage: "2" }],
	});
	assert.ok(page.providers.length > 2);
	const report = calculationQuality([page]);
	assert.equal(report.eligible, 2);
	assert.equal(report.sources.caller_limit, 2);
	assert.equal(report.determinate.ratio, 1);
	assert.ok(!JSON.stringify(report).includes("Render"));
});

test("ZC-158 separate overlapping gaps, meter results, execution failures and catalog ratios", () => {
	const unknown = {
		scenario,
		remaining: null,
		balance_source: null,
		reference_difference: "999",
	};
	const q = calculationQuality(
		[
			{
				providers: [
					{
						...unknown,
						missing: ["aggregation", "expired_evidence", "reset_zone"],
					},
					{ ...unknown, missing: ["billing_cycle"] },
					{ ...unknown, missing: ["matched_rule"] },
					{
						scenario,
						missing: ["aggregation"],
						remaining: "0",
						balance_source: "provider_meter_input",
					},
					{
						scenario,
						missing: [],
						remaining: "-8",
						balance_source: "catalog_estimate",
					},
				],
			},
			"technical_failure",
			"invalid",
			"unsupported",
			"truncated",
		],
		{ catalogOnly: 19, total: 58 },
	);
	assert.deepEqual(q.executions, {
		attempted: 5,
		technical_failure: 1,
		invalid: 1,
		unsupported: 1,
		truncated: 1,
	});
	assert.deepEqual(q.technicalFailure, {
		numerator: 1,
		denominator: 5,
		ratio: 0.2,
	});
	assert.deepEqual(q.determinate, { numerator: 2, denominator: 5, ratio: 0.4 });
	assert.deepEqual(q.unknown, { numerator: 3, denominator: 5, ratio: 0.6 });
	assert.deepEqual(q.evidenceGap, { numerator: 2, denominator: 5, ratio: 0.4 });
	assert.equal(q.expired, 1);
	assert.equal(q.temporal, 2);
	assert.equal(q.unmatched, 1);
	assert.equal(q.sources.provider_meter_input, 1);
	assert.equal(q.catalogOnly?.ratio, 19 / 58);
});

test("ZC-158 no population yields null, malformed coverage rejected", () => {
	const q = calculationQuality([], { catalogOnly: 0, total: 0 });
	for (const k of [
		q.technicalFailure,
		q.determinate,
		q.unknown,
		q.evidenceGap,
		q.catalogOnly,
	])
		assert.equal(k?.ratio, null);
	assert.equal(calculationQuality(["technical_failure"]).unknown.ratio, null);
	assert.throws(
		() => calculationQuality([], { catalogOnly: 2, total: 1 }),
		/INVALID_COVERAGE/,
	);
});
