import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import queue from "../data/source-queue.json" with { type: "json" };
import workload from "../examples/workload.json" with { type: "json" };
import { loadCatalog } from "../src/catalog.ts";
import { callTool } from "../src/discovery.ts";
import { estimates } from "../src/estimates.ts";
import { loadActiveCatalog, parseLocalCatalog } from "../src/release.ts";
import { evaluate } from "../src/validation.ts";

const base = loadCatalog().plans.find((x) => x.id === "synthetic-api");
if (!base) throw new Error();
const plans = queue.map(({ name }, i) => ({
	...base,
	id: "fixture-" + i,
	provider: name,
	source: {
		...base.source,
		url: "https://example.org",
		rights: "pending",
		checkedAt: "2026-01-01",
		reviewDue: "2099-01-01",
	},
	rules: [
		{
			...base.rules[0],
			id: "quota-" + i,
			window: "day",
			aggregation: "sum",
			resetZone: i ? "unknown" : "UTC",
		},
	],
}));
const encode = (rows: unknown) =>
	Buffer.from(JSON.stringify({ version: "2026.1.1", plans: rows }));
const digest = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const bytes = encode(plans);
const local = parseLocalCatalog(bytes, digest(bytes));
test("private admission requires full coverage, pending rights and an exact digest", () => {
	assert.throws(() => parseLocalCatalog(bytes, "0".repeat(64)));
	for (const bad of [
		plans.slice(1),
		plans.map((p) => ({ ...p, provider: plans[0].provider })),
		plans.map((p) => ({ ...p, source: base.source })),
	]) {
		const b = encode(bad);
		assert.throws(() => parseLocalCatalog(b, digest(b)));
	}
	assert.ok(loadActiveCatalog().synthetic);
	const report = callTool(local, "get_catalog_status", {});
	assert.equal(report.synthetic, false);
	assert.match(report.warnings.join(" "), /Confirm/);
	assert.deepEqual(report.result, {
		plan_count: queue.length,
		provider_count: queue.length,
	});
});
test("all local plans provide automatic reference arithmetic without verified promotion", () => {
	const scenarios = plans.map((p) => ({
		provider: p.provider,
		metric: p.rules[0].metric,
		window: "day",
		scope: p.rules[0].scope,
		unit: p.rules[0].unit,
		usage: "1",
	}));
	const { providers } = estimates(local, { scenarios });
	assert.equal(providers.length, queue.length);
	for (const [i, row] of providers.entries()) {
		assert.equal(row.limit_origin, "catalog");
		assert.equal(row.basis, "REFERENCE_ONLY");
		assert.equal(
			row.reference_difference,
			String(Number(plans[i].rules[0].limit) - 1),
		);
		assert.equal(row.remaining, i ? null : row.reference_difference);
		assert.ok(row.validation_required);
	}
	const bad = estimates(local, {
		scenarios: [{ ...scenarios[0], unit: "wrong" }],
	});
	assert.equal(bad.providers[0].limit, null);
	const report = evaluate(
		local,
		{
			...workload,
			roles: workload.roles.map((r) => ({ ...r, planId: plans[0].id })),
		},
		"2026-12-17",
	);
	assert.equal(report.status, "UNKNOWN");
	assert.equal(report.proofs[0].status, "UNKNOWN");
	assert.ok(report.proofs[0].slack !== null);
});
