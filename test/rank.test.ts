import assert from "node:assert/strict";
import test from "node:test";
import { compareScores, score, scoreSchema } from "../src/rank.ts";
import { evaluation } from "../src/validation.ts";

const base = evaluation.parse({
	status: "VERIFIED_WITHIN_LIMITS",
	capacity: "10",
	users: "8.5",
	proofs: [],
	bottlenecks: [],
	unknown: [],
	incompatible: [],
	conditional: [],
	assumptions: [],
	asOf: "2026-12-17",
});
test("AT-DES-03 exact signed user headroom and distinct plan complexity", () => {
	const result = score(base, ["b", "a", "b"], 0);
	assert.deepEqual(scoreSchema.parse(result), {
		status: base.status,
		headroom: "1.5",
		complexity: 2,
		portability: 0,
		id: "b/a/b",
	});
	assert.equal(
		scoreSchema.safeParse({ ...result, extra: true }).success,
		false,
	);
	const missing = score({ ...base, status: "UNKNOWN", capacity: null }, ["a"]);
	assert.equal(missing.headroom, null);
	assert.equal(missing.portability, null);
	assert.equal(
		score({ ...base, status: "EXCEEDS_LIMIT", capacity: "0" }, ["a"]).headroom,
		"-8.5",
	);
});
test("AT-DES-03 stable ranking preserves status, exact slack, simplicity, portability and IDs", () => {
	const expected = [
		score({ ...base, capacity: "10.00000000000000001" }, ["z", "z2"]),
		score(base, ["a"], 2),
		score(base, ["b"], 2),
		score(base, ["c"], 0),
		score(base, ["d"]),
		score(base, ["a", "b"], 10),
		score({ ...base, capacity: null }, ["e"], 10),
		score({ ...base, status: "CONDITIONAL", capacity: "100" }, ["f"]),
		score({ ...base, status: "UNKNOWN", capacity: null }, ["g"]),
		score({ ...base, status: "TRUNCATED", capacity: null }, ["g2"]),
		score({ ...base, status: "EXCEEDS_LIMIT", capacity: "8" }, ["h"]),
		score({ ...base, status: "EXCEEDS_LIMIT", capacity: "7" }, ["i"]),
		score({ ...base, status: "INCOMPATIBLE", capacity: null }, ["j"]),
	];
	for (let i = 0; i < expected.length; i++) {
		const shuffled = [...expected.slice(i), ...expected.slice(0, i)].reverse();
		assert.deepEqual(shuffled.sort(compareScores), expected);
		assert.equal(compareScores(expected[i], expected[i]), 0);
	}
});
