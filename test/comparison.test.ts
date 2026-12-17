import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSnapshot, loadCatalog } from "../src/catalog.ts";
import { compareDesigns, comparisonInput } from "../src/comparison.ts";

const seed = loadCatalog("0.1.0").plans.find((p) => p.id === "synthetic-api");
assert.ok(seed);
const catalog = buildSnapshot(
	[100, 120].map((daily) => ({
		...seed,
		id: `api-${daily}`,
		provider: `Fixture ${daily}`,
		card: "no",
		trial: "no",
		overage: "no",
		commercial: "yes",
		rules: ["day", "month"].map((window) => ({
			...seed.rules[0],
			id: `requests-${daily}-${window}`,
			window,
			limit: window === "day" ? String(daily) : "1000",
			resetZone: "UTC",
			aggregation: "sum",
		})),
	})),
	"0.1.0",
);
function workload(daily: string | undefined, monthly = "600") {
	const usage = [{ window: "month", base: monthly }];
	if (daily !== undefined) usage.push({ window: "day", base: daily });
	return [
		{
			id: "backend",
			capabilities: ["api"],
			usage: usage.map((m) => ({
				...m,
				metric: "requests",
				unit: "count",
				pool: "shared",
				existing: "0",
				perUser: "1",
			})),
		},
	];
}
const designs = ["small", "large"].map((id, i) => ({
	id,
	assignments: [{ role: "backend", planId: i === 0 ? "api-100" : "api-120" }],
	snapshot: catalog.digest,
}));
const base = { users: "0", roles: workload("100"), designs };
function run(input: unknown) {
	return compareDesigns(catalog, comparisonInput.parse(input));
}

test("AT-CMP-01 each alternative must use the same snapshot and cover exactly the supplied roles", () => {
	const [small, large] = designs;
	for (const invalid of [
		{ ...large, snapshot: "0".repeat(64) },
		{ ...large, assignments: [] },
		{ ...large, assignments: [...large.assignments, ...large.assignments] },
		{ ...large, assignments: [{ role: "other", planId: "api-120" }] },
		{ ...large, id: small.id },
	]) {
		assert.throws(() => run({ ...base, designs: [small, invalid] }));
	}
});

test("AT-CMP-01 ranking uses exact headroom and is invariant under reordering", () => {
	const first = run(base);
	assert.equal(first.snapshot, catalog.digest);
	assert.deepEqual(
		first.ranked.map((r) => r.id),
		["large", "small"],
	);
	assert.deepEqual(
		first.ranked.map((r) => r.baseline.capacity),
		["20", "0"],
	);
	assert.deepEqual(first, run({ ...base, designs: [...designs].reverse() }));
	for (const row of first.ranked) {
		assert.ok(row.baseline.conditional.includes("synthetic-only"));
		assert.notEqual(row.baseline.status, "VERIFIED_WITHIN_LIMITS");
	}
});

test("AT-CMP-02 one changed daily peak leaves the monthly constraint unchanged", () => {
	const report = run({
		...base,
		variants: [{ name: "peak", users: "0", roles: workload("101") }],
	});
	assert.equal(report.ranked.length, 2);
	for (const row of report.ranked) {
		const peak = row.variants.find((v) => v.name === "peak")?.proof;
		assert.ok(peak);
		const daily = peak.proofs.find((p) => p.window === "day");
		assert.ok(daily);
		assert.deepEqual(row.variants[0].changed, [daily.key]);
		assert.equal(daily.usage, "101");
		assert.equal(daily.slack, row.id === "small" ? "-1" : "19");
		assert.equal(peak.status === "EXCEEDS_LIMIT", row.id === "small");
		const month = peak.proofs.find((p) => p.window === "month");
		assert.ok(month);
		assert.equal(month.slack, "400");
		assert.deepEqual(
			month,
			row.baseline.proofs.find((p) => p.window === "month"),
		);
	}
});

test("AT-CMP-02 a monthly total cannot stand in for a missing daily peak", () => {
	const report = run({ ...base, roles: workload(undefined) });
	assert.equal(report.ranked.length, 2);
	for (const row of report.ranked) {
		assert.equal(row.baseline.status, "UNKNOWN");
		assert.equal(row.baseline.capacity, null);
		assert.ok(
			row.baseline.unknown.some((reason) => reason.includes("missing-day")),
		);
		assert.equal(
			row.baseline.proofs.find((p) => p.window === "month")?.usage,
			"600",
		);
	}
});

test("AT-QA-04 growth reuses the same assignments and rejects ambiguous scenario identities", () => {
	const growth = { name: "growth", users: "21" };
	const report = run({ ...base, variants: [growth] });
	for (const row of report.ranked) {
		const forecast = row.variants[0].proof;
		assert.equal(forecast.status, "EXCEEDS_LIMIT");
		assert.equal(forecast.proofs.find((p) => p.window === "day")?.usage, "121");
		assert.equal(
			forecast.proofs.find((p) => p.window === "month")?.usage,
			"621",
		);
		assert.notEqual(row.baseline.status, "EXCEEDS_LIMIT");
	}
	assert.throws(() => run({ ...base, variants: [growth, growth] }));
	assert.throws(() =>
		run({
			...base,
			variants: [{ ...growth, roles: [{ ...base.roles[0], id: "new-role" }] }],
		}),
	);
});

test("AT-CMP-01 explicit priority can break ties but cannot override a failed quota", () => {
	const request = {
		...base,
		criteria: ["portability", "headroom"],
		designs: designs.map((d, i) => ({ ...d, portability: i === 0 ? 90 : 10 })),
	};
	assert.equal(run(request).ranked[0].id, "small");
	assert.equal(
		run({ ...request, criteria: ["headroom", "portability"] }).ranked[0].id,
		"large",
	);
	const stressed = run({
		...request,
		variants: [{ name: "peak", users: "1" }],
	});
	assert.equal(stressed.ranked[0].id, "large");
	assert.equal(stressed.ranked[1].score.status, "EXCEEDS_LIMIT");
	assert.throws(() => run({ ...request, criteria: ["headroom", "headroom"] }));
});

test("AT-CMP-02 scenario identity includes capability requirements and removed measurements", () => {
	const changed = { ...base.roles[0], capabilities: ["storage"] };
	assert.throws(() =>
		run({
			...base,
			variants: [{ name: "different", users: "0", roles: [changed] }],
		}),
	);
	const incomplete = run({
		...base,
		variants: [{ name: "partial", users: "0", roles: workload(undefined) }],
	});
	for (const row of incomplete.ranked) {
		const daily = row.baseline.proofs.find((p) => p.window === "day");
		assert.ok(daily);
		assert.deepEqual(row.variants[0].changed, [daily.key]);
		assert.equal(row.variants[0].proof.status, "UNKNOWN");
		assert.equal(row.score.status, "UNKNOWN");
	}
});
