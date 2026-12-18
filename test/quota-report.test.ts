import assert from "node:assert/strict";
import test from "node:test";
import { dashboard } from "../scripts/dashboard.ts";
import { quotaReport } from "../scripts/quota-report.ts";
import { loadCatalog } from "../src/catalog.ts";
import { estimates } from "../src/estimates.ts";

const catalog = loadCatalog();
const scenario = {
	metric: "requests",
	unit: "count",
	window: "day",
	scope: "account",
	usage: "97430128",
};
const page = estimates(catalog, {
	scenarios: [
		{ ...scenario, provider: "Cloudflare", limit: "97430128" },
		{ ...scenario, provider: "Render" },
		{ ...scenario, provider: "Netlify", limit: "1" },
	],
});

test("ZC-247 requested scenarios match an independent count oracle and dashboard", () => {
	const report = quotaReport([page]);
	assert.deepEqual(report.quality, {
		eligible: 3,
		determinate: 2,
		unknown: 1,
		evidenceGap: 1,
	});
	assert.deepEqual(report.rates, {
		determinate: 2 / 3,
		unknown: 1 / 3,
		evidenceGap: 1 / 3,
	});
	assert.equal(report.reason, null);
	assert.match(
		dashboard("2026-12-17", {
			date: "2026-12-17",
			estimated: false,
			quality: report.quality,
		}),
		/Determinate \| 2\/3/,
	);
	assert.doesNotMatch(
		JSON.stringify(report),
		/97430128|Render|Netlify|Cloudflare|scenario":|usage/,
	);
});

test("ZC-247 arithmetic differences do not count as balances", () => {
	const fixture = structuredClone(page);
	const row = fixture.providers.find((p) => p.provider === "Render");
	assert.ok(row);
	row.reference_difference = "999";
	assert.equal(row.remaining, null);
	assert.equal(quotaReport([fixture]).quality?.determinate, 2);
});

test("ZC-247 unavailable rates explain empty, sampled and malformed populations", () => {
	for (const result of [
		quotaReport([]),
		quotaReport([estimates(catalog, {})]),
	]) {
		assert.equal(result.reason, "no-eligible-scenarios");
		assert.equal(result.rates, null);
		assert.equal(result.quality, null);
	}
	const sampled = quotaReport(
		[{ status: 200, tool: "estimate_quota", value: "private" }],
		"sampled",
	);
	assert.equal(sampled.reason, "untrusted-or-sampled");
	assert.equal(sampled.rates, null);
	assert.equal(sampled.quality, null);
	assert.doesNotMatch(JSON.stringify(sampled), /private/);
	assert.equal(quotaReport([page, { status: 200 }]).reason, "invalid-batch");
	assert.equal(quotaReport(Array(257).fill(page)).reason, "invalid-batch");
});
