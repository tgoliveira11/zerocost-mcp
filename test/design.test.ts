import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSnapshot, loadCatalog } from "../src/catalog.ts";
import { design, designInput } from "../src/design.ts";

function catalog(limits: number[]) {
	const api = loadCatalog("0.1.0").plans.find((p) => p.id === "synthetic-api");
	assert.ok(api);
	return buildSnapshot(
		limits.map((limit, i) => ({
			...api,
			id: `api-${i}`,
			provider: `Fixture ${i}`,
			card: "no",
			trial: "no",
			commercial: "yes",
			overage: "no",
			rules: [
				{
					...api.rules[0],
					id: `requests-${i}`,
					limit: String(limit),
					aggregation: "sum",
					resetZone: "UTC",
				},
			],
		})),
		"0.1.0",
	);
}
function role(id: string, base: number) {
	return {
		id,
		capabilities: ["api"],
		usage: [
			{
				metric: "requests",
				unit: "count",
				window: "day",
				pool: "shared",
				base: String(base),
				existing: "0",
				perUser: "1",
			},
		],
	};
}
const roles = [role("alpha", 58), role("beta", 48)];
const input = { roles, users: "2" };
const source = catalog([100, 120]);

test("AT-DES-01 required roles cannot disappear and invalid graph references fail", () => {
	const absent = { ...role("absent", 1), capabilities: ["unavailable"] };
	const result = design(
		source,
		designInput.parse({ ...input, roles: [...roles, absent] }),
	);
	assert.equal(result.candidates.length, 0);
	assert.notEqual(result.status, "VERIFIED_WITHIN_LIMITS");
	for (const edge of [
		{ from: "alpha", to: "missing", protocol: "http" },
		{ from: "alpha", to: "beta", protocol: "unsupported" },
	]) {
		assert.throws(() =>
			design(source, designInput.parse({ ...input, edges: [edge] })),
		);
	}
	assert.throws(() =>
		design(
			source,
			designInput.parse({ ...input, roles: [roles[0], roles[0]] }),
		),
	);
});

test("AT-DES-02 independent enumeration preserves shared pool constraints", () => {
	// At two users the roles consume 60 and 50. A shared plan must allow both.
	const expected: string[] = [];
	const limits = [100, 120];
	for (const a of [0, 1])
		for (const b of [0, 1]) {
			const loads = [0, 0];
			loads[a] += 60;
			loads[b] += 50;
			if (loads.every((v, i) => v <= limits[i]))
				expected.push([`api-${a}`, `api-${b}`].join("/"));
		}
	const result = design(source, designInput.parse(input));
	assert.equal(result.complete, true);
	assert.equal(result.truncated, false);
	const actual = result.candidates.map(({ assignments }) => {
		assert.deepEqual(assignments.map((a) => a.role).sort(), ["alpha", "beta"]);
		return roles
			.map((r) => assignments.find((a) => a.role === r.id)?.planId)
			.join("/");
	});
	assert.deepEqual(actual.sort(), expected.sort());
});

test("AT-DES-03 scores and order are reproducible across input permutations", () => {
	const first = design(source, designInput.parse(input));
	assert.ok(first.candidates.length > 1);
	for (const c of first.candidates) assert.ok(Object.keys(c.score).length > 0);
	assert.deepEqual(first, design(source, designInput.parse(input)));
	assert.deepEqual(
		first.candidates,
		design(source, designInput.parse({ ...input, roles: [...roles].reverse() }))
			.candidates,
	);
});

test("AT-DES-04 growth removes options only when a measured cap is crossed", () => {
	const single = catalog([100]);
	for (const users of [0, 50, 51]) {
		const report = design(
			single,
			designInput.parse({ roles: [role("api", 50)], users: String(users) }),
		);
		assert.equal(report.complete, true);
		assert.equal(report.candidates.length, users === 51 ? 0 : 1);
	}
});

test("AT-QA-03 bounded fanout never claims a complete or infeasible search", () => {
	const wide = catalog(Array.from({ length: 7 }, () => 200));
	for (const maxNodes of [1, 2, 5, 8]) {
		const parsed = designInput.parse({
			...input,
			roles: [...roles, role("gamma", 10)],
			maxNodes,
		});
		const report = design(wide, parsed);
		assert.ok(report.explored <= maxNodes);
		assert.equal(report.complete, false);
		assert.equal(report.truncated, true);
		assert.equal(report.status, "TRUNCATED");
		assert.deepEqual(report, design(wide, parsed));
		for (const c of report.candidates) assert.equal(c.assignments.length, 3);
	}
	for (const maxNodes of [-1, 0, 1.5, "2", Number.MAX_SAFE_INTEGER])
		assert.throws(() => designInput.parse({ ...input, maxNodes }));
});

test("AT-DES-01 an unproven SQL connection cannot produce a capacity claim", () => {
	const request = designInput.parse({
		...input,
		edges: [{ from: "alpha", to: "beta", protocol: "sql" }],
	});
	const result = design(source, request);
	assert.equal(result.status, "UNKNOWN");
	assert.ok(result.candidates.length);
	for (const c of result.candidates) {
		assert.deepEqual(c.missingEdges, ["alpha:sql:beta"]);
		assert.equal(c.proof.capacity, null);
		assert.equal(c.score.headroom, null);
		assert.ok(c.proof.unknown.includes("integration-unverified"));
	}
});

test("AT-DES-04 peak and growth variants can independently rule out a plan", () => {
	const request = designInput.parse({
		roles: [role("api", 50)],
		users: "0",
		variants: [
			{ name: "peak", users: "50" },
			{ name: "growth", users: "51" },
		],
	});
	const result = design(source, request);
	assert.equal(result.candidates.length, 1);
	const c = result.candidates[0];
	assert.equal(c.assignments[0].planId, "api-1");
	assert.ok(c.proof.assumptions.length);
	assert.deepEqual(c.variants.map((v) => v.name).sort(), ["growth", "peak"]);
	assert.ok(
		result.rejected.some(
			(r) => r.includes("growth") && r.includes("EXCEEDS_LIMIT"),
		),
	);
});

test("AT-QA-03 provider fanout truncation differs from limiting ranked results", () => {
	const query = designInput.parse({
		roles: [role("single", 20)],
		users: "0",
		maxNodes: 100,
		limit: 1,
	});
	const limited = design(source, query);
	assert.equal(limited.complete, true);
	assert.equal(limited.matched, 2);
	assert.equal(limited.candidates.length, 1);
	const broad = design(catalog(Array(11).fill(100)), query);
	assert.equal(broad.status, "TRUNCATED");
	assert.equal(broad.complete, false);
	assert.equal(broad.truncated, true);
});
test("Validate labels and integer quantities before pruning", () => {
	for (const extra of [
		{ users: "1.5" },
		{ variants: [{ name: "baseline", users: "1" }] },
		{ portability: Array(2).fill({ planId: "a", value: 1 }) },
	]) {
		assert.throws(() =>
			design(source, designInput.parse({ ...input, ...extra })),
		);
	}
});
