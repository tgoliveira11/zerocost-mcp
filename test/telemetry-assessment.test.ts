import assert from "node:assert/strict";
import test from "node:test";
import { exposure, simulate } from "../scripts/telemetry-assessment.ts";

test("ZC-254 parity and deterministic loss under four offline fixture conditions", async () => {
	for (const [mode, writes, drops] of [
		["disabled", 0, 0],
		["sampled", 6, 0],
		["saturated", 3, 19],
		["failing", 20, 20],
	] as const) {
		const result = await simulate(mode, 20);
		assert.equal(result.writes, writes);
		assert.equal(result.drops, drops);
		assert.equal(result.pending, 0);
		assert(result.parity);
	}
});
test("ZC-254 cost assessment never turns incomplete evidence into a go decision", () => {
	const normal = exposure(100000, 30, 1, 60);
	assert.equal(normal.points, 30000);
	assert.equal(normal.scanGiB, 30 / 1024);
	assert.equal(normal.extraCpuSeconds, 10);
	assert.equal(normal.lagOperations, 139);
	const peak = exposure(10000000, 3000, 50, 60);
	assert.equal(peak.ingestionUsd, 3.6);
	assert.equal(peak.totalIncrementalUsd, null);
	assert.equal(peak.decision, "HOLD");
	assert.throws(() => exposure(-1, 0, 0, 0));
});
