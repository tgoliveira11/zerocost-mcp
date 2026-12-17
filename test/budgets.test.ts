import assert from "node:assert/strict";
import test from "node:test";
import { envelopeBytes, toolBudget, withinBudget } from "../src/budgets.ts";
import { loadCatalog } from "../src/catalog.ts";
import { designInput } from "../src/design.ts";
import { callTool, inputs } from "../src/discovery.ts";
import { evaluate, workload } from "../src/validation.ts";
import { examples } from "./examples.ts";

const catalog = loadCatalog();
test("ZC-153 every registered tool has a bounded policy and missing policies fail closed", () => {
	for (const name of Object.keys(inputs)) {
		const policy = toolBudget(name);
		assert.ok(policy, name);
		assert.ok(policy.maxWork > 0);
		assert.ok(withinBudget(name, examples[name] ?? {}));
		assert.ok(withinBudget(name, "a".repeat(policy.inputBytes - 2)));
		assert.throws(
			() => callTool(catalog, name, "a".repeat(policy.inputBytes - 1)),
			/REQUEST_TOO_LARGE/,
		);
	}
	for (const unknown of ["constructor", "future_tool"]) {
		assert.equal(toolBudget(unknown), undefined);
		assert.equal(withinBudget(unknown, {}), false);
		assert.throws(() => callTool(catalog, unknown, {}), /UNSUPPORTED/);
	}
});
test("ZC-153 reject depth, breadth, UTF-8 overflow and aggregate search work before dispatch", () => {
	const tool = "design_zero_cost_stack";
	let deep: unknown = {};
	for (let i = 0; i < 5000; i++) deep = [deep];
	for (const raw of [
		deep,
		Array(16384).fill(0),
		"é".repeat(envelopeBytes / 2),
	]) {
		assert.throws(() => callTool(catalog, tool, raw), /REQUEST_TOO_LARGE/);
	}
	const role = { capabilities: ["api"], usage: [] };
	const expensive = {
		users: "1",
		maxNodes: 2000,
		roles: Array.from({ length: 20 }, (_, i) => ({ ...role, id: `role-${i}` })),
		variants: Array.from({ length: 5 }, (_, i) => ({
			name: `v-${i}`,
			users: "1",
		})),
		edges: [{ from: "role-0", to: "role-1", protocol: "http" }],
	};
	assert.ok(designInput.safeParse(expensive).success);
	assert.throws(() => callTool(catalog, tool, expensive), /REQUEST_TOO_LARGE/);
	assert.ok(withinBudget(tool, { ...expensive, maxNodes: 256 }));
});
test("ZC-153 dispatch retains uncertainty, response bounds and workload arithmetic", () => {
	const r = callTool(catalog, "design_zero_cost_stack", {
		...examples.design_zero_cost_stack,
		roles: [
			{ id: "one", capabilities: ["api"], usage: [] },
			{ id: "two", capabilities: ["api"], usage: [] },
		],
		maxNodes: 1,
	});
	assert.equal(r.status, "TRUNCATED");
	assert.ok("complete" in r.result && !r.result.complete);
	const w = examples.validate_architecture;
	assert.deepEqual(
		callTool(catalog, "validate_architecture", w).result,
		evaluate(catalog, workload.parse(w)),
	);
	assert.throws(
		() =>
			callTool(
				{ ...catalog, version: "a".repeat(envelopeBytes) },
				"get_catalog_status",
				{},
			),
		/RESPONSE_TOO_LARGE/,
	);
});
