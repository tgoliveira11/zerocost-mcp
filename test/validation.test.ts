import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCatalog } from "../src/catalog.ts";
import { evaluate, workload } from "../src/validation.ts";

const asOf = "2026-12-17";
const catalog = loadCatalog("0.1.0");
function role(
	id: string,
	base: string,
	override: Record<string, string | undefined> = {},
) {
	return {
		id,
		planId: "synthetic-api",
		capabilities: ["api"],
		usage: [
			{
				metric: "requests",
				unit: "count",
				window: "day",
				pool: "shared",
				base,
				existing: "0",
				perUser: "2",
				...override,
			},
		],
	};
}
function check(
	roles: ReturnType<typeof role>[],
	users = "0",
	source = catalog,
	needs?: Record<string, boolean | string>,
) {
	return evaluate(source, workload.parse({ roles, users, needs }), asOf);
}
function fixture() {
	const source = structuredClone(catalog);
	const plan = source.plans.find((p) => p.id === "synthetic-api");
	assert.ok(plan);
	return { source, plan, rule: plan.rules[0] };
}

test("AT-VAL-01 reject ambiguous role identities and malformed amounts", () => {
	const api = role("api", "10");
	assert.throws(() => check([api, api]), /INVALID_INPUT/);
	for (const base of ["-1", "1e3", " 4", "NaN", "Infinity", 1.2, null]) {
		assert.throws(() =>
			workload.parse({
				roles: [{ ...api, usage: [{ ...api.usage[0], base }] }],
				users: "0",
			}),
		);
	}
});

test("AT-VAL-02 decimals and zero caps use exact inclusive comparisons", () => {
	const { source, rule } = fixture();
	rule.limit = "0.3";
	const boundary = check([role("a", "0.1"), role("b", "0.2")], "0", source);
	assert.equal(boundary.proofs[0].usage, "0.3");
	assert.equal(boundary.proofs[0].slack, "0");
	assert.notEqual(boundary.status, "EXCEEDS_LIMIT");
	rule.limit = "0";
	assert.equal(check([role("a", "0")], "0", source).proofs[0].slack, "0");
	assert.equal(check([role("a", "1")], "0", source).status, "EXCEEDS_LIMIT");
});

test("AT-VAL-03 aggregate one shared pool and count its prior usage once", () => {
	const shared = check([role("a", "60"), role("b", "50")]);
	assert.equal(shared.proofs.length, 1);
	assert.equal(shared.proofs[0].usage, "110");
	assert.equal(shared.proofs[0].slack, "-10");
	assert.equal(shared.status, "EXCEEDS_LIMIT");
	const prior = check([
		role("a", "30", { existing: "10" }),
		role("b", "60", { existing: "10" }),
	]);
	assert.equal(prior.proofs[0].usage, "100");
	const separate = check([
		role("a", "60"),
		role("b", "50", { pool: "separate" }),
	]);
	assert.equal(separate.proofs.length, 2);
	assert.notEqual(separate.status, "EXCEEDS_LIMIT");
});

test("AT-VAL-04 incompatible eligibility dominates a numeric violation", () => {
	const { source, plan } = fixture();
	plan.trial = "yes";
	const trial = check([role("api", "101")], "0", source, { recurring: true });
	assert.equal(trial.status, "INCOMPATIBLE");
	assert.ok(trial.incompatible.length);
	plan.trial = "no";
	plan.commercial = "no";
	assert.equal(
		check([role("api", "1")], "0", source, { commercial: true }).status,
		"INCOMPATIBLE",
	);
});

test("AT-VAL-05 missing pool history, missing daily measurements and stale evidence stay unresolved", () => {
	for (const override of [{ existing: undefined }, { window: "month" }]) {
		const unresolved = check([role("a", "5", override)]);
		assert.ok(unresolved.unknown.length);
		assert.notEqual(unresolved.status, "VERIFIED_WITHIN_LIMITS");
	}
	const mixed = check([
		role("a", "101"),
		role("b", "1", { existing: undefined, pool: "other" }),
	]);
	assert.equal(mixed.status, "EXCEEDS_LIMIT");
	assert.ok(mixed.unknown.length);
	const { source, plan } = fixture();
	plan.source.reviewDue = asOf;
	const stale = check([role("api", "5")], "0", source);
	assert.ok(stale.unknown.length);
	assert.notEqual(stale.status, "VERIFIED_WITHIN_LIMITS");
});

test("AT-VAL-06 AT-QA-02 stable proofs under permutation and repetition", () => {
	const a = role("alpha", "30", { existing: "5", perUser: "3" });
	const b = role("beta", "40", { existing: "5", perUser: "2" });
	const c = role("gamma", "20", { pool: "other", perUser: "7" });
	const first = check([a, b, c], "4");
	assert.deepEqual(first.proofs.map((p) => p.usage).sort(), ["48", "95"]);
	assert.deepEqual(first, check([a, b, c], "4"));
	assert.deepEqual(first, check([c, b, a], "4"));
});

test("AT-VAL-07 AT-QA-02 headroom decreases monotonically through the first violating user", () => {
	const api = role("api", "0");
	for (let n = 0; n <= 55; n++) {
		const result = check([api], String(n));
		assert.equal(result.proofs[0].slack, String(100 - 2 * n));
		assert.equal(result.status === "EXCEEDS_LIMIT", n > 50);
	}
	assert.equal(check([api]).proofs[0].capacity, "50");
	const fractional = role("api", "1", { existing: "2", perUser: "3" });
	assert.equal(check([fractional]).proofs[0].capacity, "32");
	assert.equal(check([fractional], "33").proofs[0].slack, "-2");
});

test("AT-VAL-02 distinguish binary storage and incomparable time units", () => {
	const { source, rule } = fixture();
	rule.unit = "GB";
	rule.limit = "1";
	const binary = check([role("a", "1", { unit: "GiB" })], "0", source);
	assert.equal(binary.proofs[0].usage, "1.073741824");
	assert.equal(binary.proofs[0].slack, "-0.073741824");
	assert.equal(binary.status, "EXCEEDS_LIMIT");
	rule.unit = "ms";
	assert.throws(
		() => check([role("a", "1", { unit: "cpu-ms" })], "0", source),
		/INCOMPATIBLE_UNITS/,
	);
});

test("AT-VAL-03 inconsistent shared usage and duplicate measurements fail closed", () => {
	assert.throws(
		() => check([role("a", "1"), role("b", "2", { existing: "1" })]),
		/CONFLICTING_EXISTING/,
	);
	const a = role("a", "1");
	a.usage.push({ ...a.usage[0] });
	assert.throws(() => check([a]), /AMBIGUOUS_USAGE/);
});

test("AT-VAL-05 AT-VAL-07 unresolved formula or clock cannot establish capacity", () => {
	for (const change of [{ aggregation: "pending" }, { resetZone: "unknown" }]) {
		const { source, rule } = fixture();
		Object.assign(rule, change);
		const result = check([role("a", "1")], "0", source);
		assert.equal(result.proofs[0].capacity, null);
		assert.equal(result.proofs[0].slack, null);
		assert.equal(result.capacity, null);
		assert.ok(
			result.unknown.some((reason) => reason.includes("unresolved-rule")),
		);
	}
});

test("AT-VAL-08 no invoice inferred from trial expiry or crossing a cap", () => {
	const { source, plan } = fixture();
	plan.trial = "yes";
	plan.overage = "no";
	const expired = check([role("a", "0")], "0", source, {
		recurring: false,
		trialEnds: asOf,
	});
	assert.equal(expired.status, "INCOMPATIBLE");
	assert.ok(
		expired.incompatible.some((reason) => reason.includes("trial_expired")),
	);
	assert.equal(expired.proofs[0].price, null);
	plan.trial = "no";
	const cap = check([role("a", "0")], "51", source);
	assert.equal(cap.proofs[0].firstExcess, "51");
	assert.equal(cap.proofs[0].consequence, "NO_OVERAGE");
	assert.equal(cap.proofs[0].price, null);
	plan.overage = "yes";
	const metered = check([role("a", "0")], "51", source, { allowOverage: true });
	assert.equal(metered.proofs[0].consequence, "POSSIBLE_CHARGE");
	assert.equal(metered.proofs[0].price, null);
});
test("AT-QA-02 unaligned peaks cannot establish a shared violation", () => {
	const { source, rule } = fixture();
	rule.aggregation = "peak";
	const result = check([role("a", "60"), role("b", "50")], "0", source);
	assert.equal(result.status, "UNKNOWN");
	assert.equal(result.proofs[0].slack, null);
});
