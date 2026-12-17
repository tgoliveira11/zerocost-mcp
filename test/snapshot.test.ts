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
test("AT-CAT-06 one effective revision per snapshot, with no fallback across gaps", () => {
	const p = loadCatalog().plans[0];
	const earlier = {
		...p.rules[0],
		effectiveFrom: "2026-01-01",
		effectiveTo: "2026-06-01",
	};
	const later = {
		...earlier,
		id: "later",
		effectiveFrom: "2026-06-01",
		effectiveTo: "2027-01-01",
	};
	assert.throws(
		() => buildSnapshot([{ ...p, rules: [earlier, later] }], "1.0.0"),
		/NO_SHARED_INTERVAL/,
	);
	const a = buildSnapshot([{ ...p, rules: [earlier] }], "1.0.0");
	const b = buildSnapshot([{ ...p, rules: [later] }], "1.0.1");
	verifySnapshot(a, a.digest, "2026-05-31");
	verifySnapshot(b, b.digest, "2026-06-01");
	assert.throws(() => verifySnapshot(a, a.digest, "2026-06-01"));
	assert.throws(() => verifySnapshot(b, b.digest, "2026-05-31"));
	assert.throws(() => verifySnapshot(b, b.digest, "2027-01-01"));
});
