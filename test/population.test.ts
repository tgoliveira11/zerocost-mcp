import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCatalog, PlanSchema } from "../src/catalog.ts";
import { distinct, evaluate, population, workload } from "../src/validation.ts";

const x = {
	kind: "retained",
	boundary: "application",
	counts: ["100", "80"],
	overlap: "30",
};
function run(value: unknown, extra = {}, twice = false) {
	const catalog = structuredClone(loadCatalog("0.1.0"));
	const p = catalog.plans.find((p) => p.id === "synthetic-api");
	assert.ok(p);
	const r = p.rules[0];
	r.metric = "retained-users";
	r.aggregation = "current";
	r.scope = "application";
	r.population = { kind: "retained", boundary: "application" };
	r.limit = "150";
	PlanSchema.parse(p);
	const role = {
		id: "a",
		capabilities: ["api"],
		planId: p.id,
		usage: [
			{
				metric: r.metric,
				scope: r.scope,
				window: r.window,
				pool: "group",
				base: "0",
				existing: "0",
				unit: "count",
				population: value,
				...extra,
			},
		],
	};
	return evaluate(
		catalog,
		workload.parse({
			roles: twice ? [role, { ...role, id: "b" }] : [role],
			users: "0",
		}),
		"2026-12-17",
	);
}
test("ZC-142 union, full overlap, disjoint and inclusive counts", () => {
	assert.equal(run(x).proofs[0].usage, "150");
	assert.equal(run(x).proofs[0].status, "CONDITIONAL");
	assert.equal(run({ ...x, overlap: "0" }).status, "EXCEEDS_LIMIT");
	assert.equal(run({ ...x, overlap: "80" }).proofs[0].usage, "100");
	assert.equal(
		run({ ...x, counts: ["150"], overlap: undefined }).proofs[0].usage,
		"150",
	);
	assert.equal(
		distinct(population.parse({ ...x, counts: ["9007199254740993", "80"] })),
		"9007199254741043",
	);
});
test("ZC-142 missing overlap and qualification mismatch preserve uncertainty", () => {
	for (const input of [
		{ ...x, overlap: undefined },
		{ ...x, kind: "registered" },
		{ ...x, boundary: "tenant" },
		undefined,
	]) {
		const r = run(input);
		assert.equal(r.status, "UNKNOWN");
		assert.equal(r.proofs[0].usage, null);
	}
	assert.equal(run(x, { base: "1" }).status, "UNKNOWN");
	assert.equal(run(x, {}, true).status, "UNKNOWN");
});
test("ZC-142 reject unsafe or overdetermined summaries", () => {
	for (const data of [
		{ overlap: "81" },
		{ counts: ["1"] },
		{ counts: ["1", "2", "3"] },
		{ counts: ["-1"] },
		{ counts: ["1.5"] },
		{ accountId: "excluded" },
	])
		assert.throws(() => run({ ...x, ...data }));
});
