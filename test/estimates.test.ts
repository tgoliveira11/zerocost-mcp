import assert from "node:assert/strict";
import { test } from "node:test";
import queue from "../data/source-queue.json" with { type: "json" };
import { loadCatalog } from "../src/catalog.ts";
import { callTool } from "../src/discovery.ts";

const catalog = loadCatalog();
const sample = {
	provider: "Netlify",
	metric: "requests",
	unit: "count",
	scope: "account",
	window: "day",
	usage: "0.3",
	limit: "1.1",
};
function estimate(scenarios: unknown[]) {
	const report = callTool(catalog, "estimate_quota", { scenarios });
	assert.equal(report.status, "UNKNOWN");
	assert.ok("providers" in report.result);
	return report.result.providers;
}
test("AT-CAT-07 all providers including link-only entries participate with explicit provenance", () => {
	const rows = estimate(queue.map((q) => ({ ...sample, provider: q.name })));
	assert.equal(rows.length, queue.length);
	for (const r of rows) {
		assert.equal(r.remaining, "0.8");
		assert.equal(r.basis, "REFERENCE_ONLY");
		assert.equal(r.validation_required, true);
		assert.match(r.notice, /Validate/);
	}
	assert.equal(rows.filter((r) => r.mode === "reference_only").length, 4);
});
test("AT-CAT-07 absence is unknown, zero and negative headroom stay exact", () => {
	const rows = estimate([
		{ ...sample, usage: "9007199254740993.5", limit: "9007199254740993" },
		{ ...sample, provider: "Render", limit: "0", usage: "0" },
	]);
	assert.equal(rows.find((r) => r.provider === "Netlify")?.remaining, "-0.5");
	assert.equal(rows.find((r) => r.provider === "Render")?.remaining, "0");
	assert.equal(rows.find((r) => r.provider === "Upstash")?.remaining, null);
	assert.equal(rows.find((r) => r.provider === "Upstash")?.basis, "UNKNOWN");
	for (const bad of [
		[sample, sample],
		[{ ...sample, limit: "-1" }],
		[{ ...sample, provider: "other" }],
		[{ ...sample, verified: true }],
		[{ ...sample, rule_id: "id", plan_id: "plan" }],
	])
		assert.throws(() => estimate(bad), /INVALID_INPUT/);
});
