import assert from "node:assert/strict";
import { test } from "node:test";
import {
	buildSnapshot,
	loadCatalog,
	parsePlans,
	verifySnapshot,
} from "../src/catalog.ts";

test("AT-CAT-06 both pinned generations load and permutations reproduce", () => {
	const now = loadCatalog(),
		old = loadCatalog("0.1.0");
	assert.notEqual(now.digest, old.digest);
	assert.deepEqual(buildSnapshot([...now.plans].reverse(), now.version), now);
});
test("AT-CAT-03 intervals are valid, inclusive at start and exclusive at end", () => {
	const plan = loadCatalog().plans[0];
	const rule = plan.rules[0];
	rule.effectiveFrom = "2026-12-16";
	rule.effectiveTo = "2026-12-15";
	assert.throws(() => parsePlans([plan]));
	rule.effectiveTo = "2026-12-17";
	const b = buildSnapshot([plan], "0.1.2");
	verifySnapshot(b, b.digest, "2026-12-16");
	assert.throws(() => verifySnapshot(b, b.digest, "2026-12-17"));
});
