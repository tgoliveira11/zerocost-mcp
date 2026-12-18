import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { inputs } from "../src/discovery.ts";
import { telemetryTools } from "../src/telemetry-policy.ts";

test("ZC-253 registry, hosted operations, policy and guide agree", () => {
	const names = Object.keys(inputs).sort();
	assert.equal(names.length, 18);
	const spec = JSON.parse(readFileSync("contracts/openapi-v1.json", "utf8"));
	const ops = Object.values(spec.paths)
		.flatMap((v) =>
			Object.values(v as Record<string, { operationId: string }>).map(
				(op) => op.operationId,
			),
		)
		.filter((x) => x !== "healthz" && x !== "readyz");
	assert.deepEqual(ops.sort(), names);
	const expected = [...names, "transport"].sort();
	const documented = Array.from(
		readFileSync("docs/engineering/ZC-253.md", "utf8").matchAll(
			/^- ([a-z_]+)$/gm,
		),
		(m) => m[1],
	).sort();
	assert.deepEqual(documented, expected);
	assert.deepEqual([...telemetryTools].sort(), expected);
});

test("ZC-253 hosted disclosure matches the operator guide and current field restrictions", () => {
	const guide = readFileSync("docs/engineering/ZC-253.md", "utf8");
	const notice = readFileSync("docs/engineering/ZC-254.md", "utf8");
	for (const field of [
		"requestId",
		"deploymentId",
		"functionRegion",
		"edgeNetworkRegion",
		"pathType",
		"zerocost.calls",
		"all-calls-v1",
		"protocol",
		"outcome",
		"tool",
	]) {
		for (const text of [guide, notice]) assert.ok(text.includes(field), field);
	}
	for (const file of ["README.md", "docs/USAGE.md", "demo/public/index.html"])
		assert.match(readFileSync(file, "utf8"), /ZC-254\.md/);
	assert.doesNotMatch(
		readFileSync("docs/engineering/ZC-156.md", "utf8"),
		/fourteen/i,
	);
});
