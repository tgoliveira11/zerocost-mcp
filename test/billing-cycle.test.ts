import assert from "node:assert/strict";
import { test } from "node:test";
import { billingCycle, periodFor } from "../src/billing-cycle.ts";
import { callTool } from "../src/discovery.ts";
import { publicCatalog } from "../src/release.ts";
import { evaluate, workload } from "../src/validation.ts";

const cycle = billingCycle.parse({
	anchor: "2024-01-10",
	zone: "UTC",
	reset: "00:00",
	duration: "month",
});
const sample = publicCatalog().plans.find((p) => p.id === "netlify-free");
assert.ok(sample);
const rule = sample.rules[0];

test("ZC-138 short months and leap boundaries require explicit adjustment", () => {
	for (const date of ["2024-02-10", "2025-02-20"])
		assert.equal(
			periodFor(rule, { ...cycle, anchor: "2024-01-31" }, Date.parse(date)),
			undefined,
		);
	const leap = { ...cycle, anchor: "2024-02-29" };
	assert.equal(periodFor(rule, leap, Date.parse("2025-02-28")), undefined);
	assert.equal(
		periodFor(rule, leap, Date.parse("2024-02-29"))?.end,
		"2024-03-29T00:00:00.000Z",
	);
	for (const change of [
		{ zone: "foo/bar" },
		{ zone: "+01:00" },
		{ reset: "24:00" },
		{ anchor: "2025-02-29" },
		{ duration: "year" },
	])
		assert.throws(() => billingCycle.parse({ ...cycle, ...change }));
	assert.throws(() => periodFor(rule, cycle, Date.parse("2023-12-10")));
	assert.throws(() =>
		periodFor(
			{ ...rule, resetZone: "Asia/Tokyo" },
			cycle,
			Date.parse("2025-12-10"),
		),
	);
});

test("ZC-138 DST gaps and folds rejected, valid local reset follows changing offsets", () => {
	const zoned = { ...cycle, zone: "America/New_York" };
	for (const [anchor, reset, day] of [
		["2024-01-08", "02:30", "2026-03-12"],
		["2024-01-01", "01:30", "2026-11-03"],
	])
		assert.throws(() =>
			periodFor(rule, { ...zoned, anchor, reset }, Date.parse(day)),
		);
	assert.deepEqual(periodFor(rule, zoned, Date.parse("2026-03-01")), {
		source: "caller",
		start: "2026-02-10T05:00:00.000Z",
		end: "2026-03-10T04:00:00.000Z",
	});
});

test("ZC-138 workload identifies caller period and blocks crossing or missing anchors", () => {
	assert.ok(sample);
	const planId = sample.id;
	const { metric, unit, window } = rule;
	const pool = "shared";
	const input = {
		roles: [
			{
				id: "a",
				planId,
				capabilities: sample.capabilities,
				usage: [
					{
						metric,
						unit,
						window,
						pool,
						existing: "0",
						base: "0",
						perUser: "1",
					},
				],
			},
		],
		users: "1",
	};
	const c = {
		cycle: { ...cycle, anchor: "2024-01-18" },
		pool,
		planId,
		ruleId: rule.id,
	};
	const run = (values: unknown) =>
		evaluate(publicCatalog(), workload.parse(values), "2026-12-17");
	const result = run({ ...input, cycles: [c] });
	assert.equal(result.proofs[0].status, "CONDITIONAL");
	assert.equal(result.proofs[0].period?.end, "2026-12-18T00:00:00.000Z");
	assert.ok(result.assumptions.some((a) => a.includes("|caller|")));
	for (const values of [input, { ...input, cycles: [c], horizonDays: 2 }]) {
		const check = run(values);
		assert.equal(check.proofs[0].capacity, null);
		assert.equal(check.proofs[0].status, "UNKNOWN");
	}
	assert.throws(() => run({ ...input, cycles: [c, c] }));
});

test("ZC-138 all five account rules use caller assumptions separately from meter mode", (t) => {
	t.mock.timers.enable({
		apis: ["Date"],
		now: Date.parse("2026-12-17T12:00Z"),
	});
	for (const id of [
		"cockroach-labs-sample",
		"fastly-sample",
		"netlify-free",
		"resend-sample",
		"index-fairvalid-com",
	]) {
		const p = publicCatalog().plans.find((p) => p.id === id);
		const r = p?.rules.find((r) => r.resetBasis === "billing-cycle");
		assert.ok(p && r);
		const { metric, unit, scope, window } = r;
		const scenario = {
			provider: p.provider,
			plan_id: id,
			rule_id: r.id,
			metric,
			unit,
			scope,
			window,
			usage: "0",
		};
		const run = (extra: object) => {
			const report = callTool(publicCatalog(), "estimate_quota", {
				page_size: 1,
				scenarios: [{ ...scenario, ...extra }],
			});
			assert.ok("queue_sha256" in report.result);
			return report.result.providers[0];
		};
		const row = run({ cycle });
		assert.equal(row.period?.source, "caller");
		assert.equal(row.remaining, r.limit);
		assert.match(row.notice, /caller-supplied/);
		assert.equal(run({}).remaining, null);
		const meter = {
			as_of: "2026-12-17",
			limit: r.limit,
			current_period_total: true,
		};
		assert.equal(run({ meter }).balance_source, "provider_meter_input");
		assert.throws(() => run({ meter, cycle }));
	}
});
