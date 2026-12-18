import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { capacity } from "../scripts/capacity.mjs";

test("ZC-210 control traffic and tool retries amplify even when throttled", () => {
	const normal = capacity("baseline");
	assert.equal(normal.requests, 50);
	assert.equal(normal.requestsPerIntendedTool, 2.5);
	assert.equal(normal.responseBytes, 112640);
	const surge = capacity("surge");
	assert.equal(surge.controlRequests, 300);
	assert.equal(surge.intendedTools, 200);
	assert.equal(surge.toolAttempts, 400);
	assert.equal(surge.requests, 700);
	assert.equal(surge.requestsPerIntendedTool, 3.5);
	assert.equal(surge.balancedRequestsPerInstance, 35);
	assert.equal(surge.coincidentStartsPerInstance, 5);
	assert.equal(surge.admittedTools, 100);
	assert.equal(surge.responseBytes, 793600);
	assert.equal(surge.coordinatorAttempts, 1000);
	assert.equal(surge.counterAttempts, 400);
	assert.match(surge.action, /Restrict distribution/);
	assert.match(surge.recovery, /owner approval/);
});

test("ZC-210 missing and delayed evidence cannot authorize a channel", () => {
	for (const name of ["baseline", "surge", "missing", "delayed"]) {
		const r = capacity(name);
		assert.equal(r.decision, "HOLD");
		assert.equal(r.synthetic, true);
		assert.equal(r.sharedHeadroom, null);
		assert.equal(r.incrementalUsd, null);
		assert.ok(r.reasons.includes("ZC-155 cancelled"));
	}
	assert.equal(capacity("missing").assumptions.evidence, "missing");
	assert.equal(capacity("delayed").assumptions.evidence, "stale");
	assert.deepEqual(capacity("delayed").unobservedDuringDelay, {
		requests: 10500,
		responseBytes: 11904000,
	});
});

test("ZC-210 offline CLI accepts no private inputs and never echoes invalid data", () => {
	for (const key of ["__proto__", "constructor", null, {}])
		assert.throws(() => capacity(key), /UNKNOWN_SCENARIO/);
	const run = (...args) =>
		spawnSync(process.execPath, ["scripts/capacity.mjs", ...args], {
			encoding: "utf8",
			env: {},
		});
	const a = run(),
		b = run();
	assert.equal(a.status, 0);
	assert.equal(a.stdout, b.stdout);
	assert.deepEqual(
		JSON.parse(a.stdout).map((x) => x.scenario),
		["baseline", "surge", "missing", "delayed"],
	);
	const rejected = run("PRIVATE_CANARY");
	assert.equal(rejected.status, 1);
	assert.equal(rejected.stdout, "");
	assert.doesNotMatch(rejected.stderr, /PRIVATE_CANARY/);
});
