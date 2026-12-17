import assert from "node:assert/strict";
import test from "node:test";
import sample from "../examples/workload.json" with { type: "json" };
import { loadCatalog } from "../src/catalog.ts";
import {
	deployment,
	deploymentInput,
	deploymentOutput,
} from "../src/deployment.ts";

function fixture() {
	const catalog = loadCatalog();
	const plan = catalog.plans.find((p) => p.id === "synthetic-api");
	assert.ok(plan);
	plan.capabilities.push("sql-server");
	const client = structuredClone(plan);
	client.id = "client";
	client.rules[0].id = "client-requests";
	client.capabilities = ["api", "sql-client"];
	catalog.plans.push(client);
	const input = deploymentInput.parse({
		...sample,
		users: "1",
		needs: { prerequisitesMet: true },
		roles: [
			{ ...sample.roles[0], id: "api", planId: "client" },
			{ ...sample.roles[0], id: "db" },
		],
		edges: [{ from: "db", to: "api", protocol: "sql" }],
	});
	return { catalog, input, plan };
}
test("AT-CMP-03 prerequisites precede consumers and rollback reverses the order", () => {
	const { catalog, input } = fixture();
	const result = deploymentOutput.parse(deployment(catalog, input));
	assert.equal(result.manualOnly, true);
	assert.deepEqual(
		result.steps.map((s) => s.role),
		["db", "api"],
	);
	assert.deepEqual(result.steps[1].dependsOn, ["db"]);
	assert.deepEqual(result.missingEdges, []);
	assert.match(result.rollback[0], /^api:/);
	assert.match(result.prerequisites[0], /human approval/);
	assert.ok(result.steps.every((s) => s.source === null && s.validation));
	assert.deepEqual(
		deployment(catalog, { ...input, roles: [...input.roles].reverse() }),
		result,
	);
});
test("AT-QA-04 invalid dependencies and untrusted approval fields are rejected", () => {
	const { catalog, input } = fixture();
	const e = { from: "api", to: "db", protocol: "sql" } as const;
	assert.throws(
		() => deployment(catalog, { ...input, edges: [...(input.edges ?? []), e] }),
		/CYCLE/,
	);
	for (const to of ["api", "absent"])
		assert.throws(
			() => deployment(catalog, { ...input, edges: [{ ...e, to }] }),
			/INVALID_EDGE/,
		);
	for (const extra of [
		{ asOf: "2000-01-01" },
		{ approved: true },
		{ credentials: "test" },
		{ execute: true },
	])
		assert.equal(
			deploymentInput.safeParse({ ...input, ...extra }).success,
			false,
		);
	assert.throws(
		() => deployment(catalog, { ...input, snapshot: "0".repeat(64) }),
		/SNAPSHOT_NOT_FOUND/,
	);
});
test("AT-CMP-03 stale evidence, unmet prerequisites and unverified integrations remain visible", () => {
	const { catalog, input, plan } = fixture();
	plan.source.reviewDue = "2020-01-01";
	plan.capabilities = ["api"];
	const result = deployment(catalog, {
		...input,
		needs: { prerequisitesMet: false },
	});
	assert.equal(result.status, "INCOMPATIBLE");
	assert.ok(result.proof.incompatible.includes("db:prerequisites"));
	assert.ok(result.proof.unknown.some((r) => r.includes("stale-or-conflict")));
	assert.deepEqual(result.missingEdges, ["db:sql:api"]);
	assert.equal(result.proof.capacity, null);
});
