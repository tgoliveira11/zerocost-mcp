import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	mkdtempSync,
	readFileSync,
	rmdirSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import sample from "../examples/workload.json" with { type: "json" };
import { generate } from "../scripts/openapi.ts";
import { inputs } from "../src/discovery.ts";
import { postRoutes } from "../src/http.ts";
import { today } from "../src/validation.ts";

function run(code: number, ...args: string[]) {
	const p = spawnSync(process.execPath, ["src/cli.ts", ...args], {
		encoding: "utf8",
		timeout: 5000,
	});
	assert.equal(p.status, code, p.stderr + p.stdout.slice(0, 250));
	assert.equal(code >= 4 ? p.stdout : p.stderr, "");
	return JSON.parse(code >= 4 ? p.stderr : p.stdout);
}
test("REL-01 OpenAPI matches runtime and all registered operations", () => {
	const spec = JSON.parse(readFileSync("contracts/openapi-v1.json", "utf8"));
	assert.deepEqual(spec, JSON.parse(JSON.stringify(generate())));
	for (const [path, name] of postRoutes)
		assert.equal(spec.paths[path].post.operationId, name);
	for (const name of Object.keys(inputs)) {
		for (const kind of ["Input", "Output"])
			assert.equal(spec.components.schemas[name + kind].type, "object");
	}
	assert.equal(Object.keys(spec.paths).length, Object.keys(inputs).length + 2);
});
test("REL-02 local pins, offline restrictions and query exits", () => {
	assert.equal(
		run(0, "snapshot", "verify", "--snapshot", "0.1.0", "--offline", "--json")
			.catalog_version,
		"0.1.0",
	);
	const current = run(0, "catalog", "status", "--as-of", today());
	assert.equal(
		run(
			0,
			"catalog",
			"get",
			"synthetic-api",
			"--snapshot",
			current.catalog_sha256,
		).result.plan.id,
		"synthetic-api",
	);
	assert.equal(
		run(4, "catalog", "list", "--snapshot", "unknown").error,
		"SNAPSHOT_NOT_FOUND",
	);
	run(
		4,
		"deploy-plan",
		"--input",
		"examples/workload.json",
		"--snapshot",
		"0.1.0",
	);
	run(
		4,
		"validate",
		"--as-of",
		"2001-01-01",
		"--input",
		"examples/workload.json",
	);
	run(
		4,
		"inspect",
		"--github",
		"owner/name",
		"a".repeat(40),
		"package.json",
		"--offline",
	);
	assert.equal(run(2, "quota", "--offline").result.providers.length, 31);
});
test("REL-02 distinguish unknown, infeasible, invalid and oversized", () => {
	assert.equal(
		run(2, "validate", "--input", "examples/workload.json").status,
		"UNKNOWN",
	);
	const dir = mkdtempSync(join(tmpdir(), "zerocost-test-"));
	const file = join(dir, "scenario.json");
	try {
		writeFileSync(file, JSON.stringify({ ...sample, users: "1000000" }));
		assert.equal(run(3, "validate", "--input", file).status, "EXCEEDS_LIMIT");
		writeFileSync(file, " ".repeat(65537));
		run(4, "validate", "--input", file);
	} finally {
		unlinkSync(file);
		rmdirSync(dir);
	}
});
