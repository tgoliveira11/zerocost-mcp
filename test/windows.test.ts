import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCatalog } from "../src/catalog.ts";
import { evaluate, workload } from "../src/validation.ts";
import { distribution, windowBounds } from "../src/windows.ts";

const catalog = structuredClone(loadCatalog("0.1.0"));
const plan = catalog.plans.find((p) => p.id === "synthetic-api");
assert.ok(plan);
const rule = plan.rules[0];
Object.assign(rule, { limit: "10", aggregation: "sum", resetZone: "UTC" });
const day = 86400000;
const start = Date.parse("2026-12-17");
const iso = (offset: number) => new Date(start + offset).toISOString();
const scheme = {
	version: 1,
	planId: plan.id,
	ruleId: rule.id,
	pool: "shared",
	completeFrom: iso(-day),
	throughExclusive: iso(day * 2),
	policy: { kind: "rolling" },
};
const bucket = (offset: number, base = "6", perUser = "0") => ({
	at: iso(offset),
	base,
	perUser,
});
function check(extra: object, base = "12", existing = "0", perUser = "0") {
	const w = workload.parse({
		users: "1",
		horizonDays: 2,
		roles: [
			{
				id: "app",
				planId: scheme.planId,
				capabilities: ["api"],
				usage: [
					{
						metric: rule.metric,
						unit: rule.unit,
						pool: "shared",
						window: "day",
						base,
						existing,
						perUser,
					},
				],
			},
		],
		distributions: [{ ...scheme, ...extra }],
	});
	return evaluate(catalog, w, "2026-12-17");
}
test("ZC-139 calendar and fixed UTC boundaries distinguish equal totals and different distributions", () => {
	for (const policy of [
		{ kind: "calendar", zone: "UTC" },
		{ kind: "fixed", anchor: iso(0) },
	]) {
		const burst = check({ policy, buckets: [bucket(0), bucket(day - 1)] });
		assert.equal(burst.status, "EXCEEDS_LIMIT");
		const spread = check({ policy, buckets: [bucket(day), bucket(0)] });
		assert.equal(spread.proofs[0].usage, "6");
		assert.equal(spread.proofs[0].status, "CONDITIONAL");
		assert.equal(spread.proofs[0].windowPeak?.at, iso(0));
	}
});
test("ZC-139 rolling 24 hours drop left boundary and demand history", () => {
	const buckets = [bucket(-1), bucket(day - 1)];
	assert.equal(check({ buckets }, "6", "6").proofs[0].usage, "6");
	assert.equal(
		check({ buckets: [bucket(-1), bucket(day - 2)] }, "6", "6").proofs[0].usage,
		"12",
	);
	for (const change of [
		{ completeFrom: iso(0) },
		{ throughExclusive: iso(day) },
	]) {
		const x = check({ buckets, ...change }, "6", "6");
		assert.equal(x.status, "UNKNOWN");
		assert.equal(x.proofs[0].usage, null);
		assert.ok(x.unknown.some((u) => u.endsWith("insufficient-distribution")));
	}
});
test("ZC-139 capacity minimizes all windows independently of current peak", () => {
	const x = check(
		{ buckets: [bucket(0, "9", "0.1"), bucket(day, "0", "5")] },
		"9",
		"0",
		"5.1",
	);
	assert.equal(x.proofs[0].usage, "9.1");
	assert.equal(x.proofs[0].capacity, "2");
	assert.equal(x.proofs[0].firstExcess, "3");
	assert.equal(x.bottlenecks[0], x.proofs[0].key);
	assert.throws(() => check({ buckets: [bucket(0)] }));
	assert.throws(() => check({ buckets: [bucket(day * 2)] }));
	assert.throws(() =>
		check({
			policy: { kind: "calendar", zone: "America/New_York" },
			buckets: [],
		}),
	);
});
test("ZC-139 daylight saving local day spans 23 hours", () => {
	const s = Date.parse("2026-03-08T05:00Z");
	const d = distribution.parse({
		...scheme,
		policy: { kind: "calendar", zone: "America/New_York" },
		completeFrom: new Date(s).toISOString(),
		throughExclusive: new Date(s + day).toISOString(),
		buckets: [s, s + 23 * 3600000].map((t) => ({
			at: new Date(t).toISOString(),
			base: "6",
		})),
	});
	const bounds = windowBounds(
		{ ...rule, resetZone: "America/New_York" },
		d,
		{ fixed: "12", existing: "0", slope: "0" },
		"1",
		s,
		s + day,
	);
	assert.equal(bounds?.peak, "6");
});
test("ZC-139 independent quadratic oracle checks maximum bucket count, overlaps and ordering", () => {
	const times = Array.from(
		{ length: 128 },
		(_, i) => (i * 1701331) % (day * 2),
	);
	const buckets = times.map((t) => bucket(t, "1"));
	const max = Math.max(
		...times.map((t) => times.filter((u) => u <= t && t - u < day).length),
	);
	assert.equal(check({ buckets }, "128").proofs[0].usage, String(max));
	assert.deepEqual(
		check({ buckets }, "128"),
		check({ buckets: [...buckets].reverse() }, "128"),
	);
	assert.throws(() => check({ buckets: [...buckets, bucket(0)] }));
});
