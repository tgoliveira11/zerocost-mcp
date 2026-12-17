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
	assert.ok("queue_sha256" in report.result);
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
		assert.match(r.notice, /overage charges/);
	}
	assert.equal(rows.filter((r) => r.mode === "reference_only").length, 10);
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

test("a reference provider never inherits reviewed status from a similarly named record", () => {
	const p = loadCatalog().plans[0];
	const record = {
		...p,
		provider: "Netlify",
		rules: [
			{
				...p.rules[0],
				metric: sample.metric,
				window: "day" as const,
				scope: "account" as const,
				unit: "count" as const,
			},
		],
	};
	const { result } = callTool(
		{ ...catalog, plans: [record] },
		"estimate_quota",
		{
			scenarios: [
				{ ...sample, limit: undefined, plan_id: p.id, rule_id: p.rules[0].id },
			],
		},
	);
	assert.ok("queue_sha256" in result);
	const row = result.providers.find((r) => r.provider === "Netlify");
	assert.equal(row?.basis, "UNKNOWN");
	assert.equal(row?.remaining, null);
});

test("G1-D13 positive balances keep financial and lifecycle warnings", () => {
	const rows = estimate(queue.map((q) => ({ ...sample, provider: q.name })));
	for (const name of ["AWS", "Fastly", "Microsoft Azure", "Cockroach Labs"])
		assert.match(
			rows.find((r) => r.provider === name)?.notice ?? "",
			/automatic billing/,
		);
	assert.match(
		rows.find((r) => r.provider === "Fly.io")?.notice ?? "",
		/entire billing period/,
	);
	assert.match(
		rows.find((r) => r.provider === "Deno")?.notice ?? "",
		/retirement/,
	);
});

test("AT-CAT-07 pooled transfer uses caller-supplied team totals and retains the warning", () => {
	const rows = estimate([
		{
			...sample,
			provider: "DigitalOcean",
			metric: "outbound-transfer",
			scope: "team",
			unit: "GiB",
			window: "month",
			limit: "2",
			usage: "1.75",
		},
	]);
	const row = rows.find((r) => r.provider === "DigitalOcean");
	assert.equal(row?.remaining, "0.25");
	assert.equal(row?.basis, "REFERENCE_ONLY");
	assert.match(row?.notice ?? "", /combined team allowances/);
});
