import assert from "node:assert/strict";
import test from "node:test";
import { exportBudget } from "../scripts/export-budget.ts";

const cost = { points: 3, compute: 1, queryBytes: 2, shared: 1 };
const proof = {
	scope: "fleet",
	approved: true,
	coordinated: true,
	epoch: 1,
	at: 10,
	until: 30,
	allowance: { ...cost },
};
const normal = { state: () => "normal" as const };
test("ZC-244 shared controller refuses a whole batch before any write", () => {
	for (const k of Object.keys(cost)) {
		const guard = exportBudget(
			normal,
			() => proof,
			() => 10,
		);
		let writes = 0;
		if (guard.reserve({ ...cost, [k]: 20 })) writes++;
		assert.equal(writes, 0);
		assert.equal(guard.snapshot().spent.points, 0);
	}
	const guard = exportBudget(
		normal,
		() => proof,
		() => 10,
	);
	const client = () => guard.reserve(cost);
	assert(client());
	assert(!client());
	assert.equal(guard.snapshot().spent.points, 3);
});
test("ZC-244 uncertain evidence and independent fleet pressure disable optional work only", () => {
	for (const p of [
		undefined,
		{ ...proof, coordinated: false },
		{ ...proof, until: 10 },
		{ ...proof, at: 11 },
		{ ...proof, scope: "instance" },
	]) {
		const g = exportBudget(
			normal,
			() => p,
			() => 10,
		);
		assert(!g.reserve(cost));
		assert(!g.reserve(cost));
	}
	assert(
		!exportBudget(
			{ state: () => "alert" },
			() => proof,
			() => 10,
		).reserve(cost),
	);
});
test("ZC-244 reset requires a new reading and owner and never refunds consumed units", () => {
	let t = 10,
		ok = false;
	const g = exportBudget(
		normal,
		() => ({ ...proof, epoch: t, at: t }),
		() => t,
		() => ok,
	);
	assert(g.reserve(cost));
	assert(!g.reserve(cost));
	assert(!g.reset());
	t++;
	assert(!g.reset());
	ok = true;
	t++;
	assert(g.reset());
	assert(!g.reserve(cost));
});

test("ZC-244 malformed batches cannot reuse pre-trip evidence and invalid clocks stay closed", () => {
	let time = 100;
	const g = exportBudget(
		normal,
		() => ({ ...proof, until: 300 }),
		() => time,
		() => true,
	);
	assert(!g.reserve({ ...cost, points: -1 }));
	assert(!g.reset());
	time = NaN;
	assert(!g.reset());
	time = 110;
	assert(!g.reset());
	assert(!g.reserve(cost));
});
