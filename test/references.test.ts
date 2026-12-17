import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import queue from "../data/source-queue.json" with { type: "json" };
import { callTool } from "../src/discovery.ts";
import { estimates } from "../src/estimates.ts";
import { parseReferenceCatalog } from "../src/release.ts";

const bytes = readFileSync("data/references.json");
const catalog = parseReferenceCatalog(bytes);
test("merged references cover the full seed and add providers without a fixed count", () => {
	for (const q of queue)
		assert.ok(catalog.plans.some((p) => p.provider === q.name));
	const report = callTool(catalog, "get_catalog_status", {});
	assert.equal(report.synthetic, false);
	assert.match(report.warnings.join(" "), /licenses/);
	for (const p of catalog.plans) {
		assert.equal(p.source.rights, "pending");
		assert.equal(p.source.reviewer, null);
		const url = new URL(p.source.url);
		assert.equal(url.protocol, "https:");
		assert.ok(!url.hash && !url.username && !url.password);
	}
});
test("automatic references paginate all rows and match new providers without an allowlist", () => {
	const template = catalog.plans[0];
	const plans = Array.from({ length: 1100 }, (_, i) => ({
		...template,
		id: "generated-" + i,
		provider: "Generated " + i,
		rules: [{ ...template.rules[0], id: "rule-" + i }],
	}));
	const c = parseReferenceCatalog(
		Buffer.from(JSON.stringify({ version: "2026.1.1", plans })),
	);
	const r = plans[0].rules[0];
	const scenarios = [
		{
			provider: "Generated 1099",
			metric: r.metric,
			unit: r.unit,
			window: r.window,
			scope: r.scope,
			usage: "0",
		},
	];
	const first = estimates(c, { scenarios });
	assert.equal(first.providers[0].basis, "REFERENCE_ONLY");
	assert.equal(first.providers[0].reference_difference, r.limit);
	assert.ok(first.next_cursor);
	assert.throws(() => estimates(c, { cursor: first.next_cursor ?? undefined }));
	const seen = new Set<string>();
	let cursor: string | undefined;
	do {
		const result = callTool(c, "estimate_quota", { scenarios, cursor }).result;
		assert.ok("queue_sha256" in result);
		for (const row of result.providers) {
			assert.ok(!seen.has(row.provider));
			seen.add(row.provider);
		}
		cursor = result.next_cursor ?? undefined;
	} while (cursor);
	assert.equal(seen.size, plans.length);
});

test("a current dashboard meter supports each fresh rule without inventing a reset or forecast", () => {
	const today = new Date().toISOString().slice(0, 10);
	for (const plan of catalog.plans)
		for (const r of plan.rules) {
			const scenario = {
				provider: plan.provider,
				plan_id: plan.id,
				rule_id: r.id,
				metric: r.metric,
				unit: r.unit,
				window: r.window,
				scope: r.scope,
				usage: "0",
			};
			const meter = {
				as_of: today,
				limit: r.limit,
				current_period_total: true as const,
			};
			const run = (input: unknown) => {
				const report = callTool(catalog, "estimate_quota", {
					scenarios: [input],
					page_size: 1,
				});
				assert.ok("queue_sha256" in report.result);
				return report.result.providers[0];
			};
			const projection = run(scenario);
			const reading = run({ ...scenario, meter });
			if (projection.missing.includes("expired_evidence")) {
				assert.equal(reading.remaining, null);
				continue;
			}
			if (projection.missing.length) assert.equal(projection.remaining, null);
			assert.equal(reading.remaining, reading.reference_difference);
			assert.equal(reading.balance_source, "provider_meter_input");
			assert.equal(reading.validation_required, true);
			assert.deepEqual(reading.missing, projection.missing);
			for (const change of [
				{ limit: r.limit === "0" ? "1" : "0" },
				{ as_of: "2000-01-01" },
				{ current_period_total: false },
			]) {
				assert.throws(() =>
					run({ ...scenario, meter: { ...meter, ...change } }),
				);
			}
			assert.throws(() =>
				run({ ...scenario, rule_id: "not-this-rule", meter }),
			);
			assert.throws(() =>
				run({ ...scenario, plan_id: undefined, rule_id: undefined, meter }),
			);
		}
});
test("expired term evidence blocks a projected or metered balance independently of the price", () => {
	const p = structuredClone(catalog.plans[0]);
	const r = p.rules[0];
	r.termEvidence = {
		fields: ["aggregation"],
		urls: [p.source.url],
		checkedAt: "2000-01-01",
		reviewDue: "2000-01-08",
	};
	const scenario = {
		provider: p.provider,
		plan_id: p.id,
		rule_id: r.id,
		metric: r.metric,
		unit: r.unit,
		window: r.window,
		scope: r.scope,
		usage: "0",
	};
	for (const meter of [
		undefined,
		{
			limit: r.limit,
			as_of: new Date().toISOString().slice(0, 10),
			current_period_total: true as const,
		},
	]) {
		const row = estimates(
			{ ...catalog, plans: [p] },
			{ scenarios: [{ ...scenario, meter }] },
		).providers[0];
		assert.equal(row.remaining, null);
		assert.ok(row.missing.includes("expired_evidence"));
	}
});
