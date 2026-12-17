import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { initLedger, openLedger } from "../scripts/fleet-ledger.ts";
import { apply, initial, type State } from "../scripts/fleet-policy.ts";

function reading(
	epoch: number,
	observedAt = epoch,
): NonNullable<State["reading"]> {
	const cell = () => ({ limit: 10000, used: 0, cost: 1 });
	return {
		scope: "fleet",
		approved: true,
		measured: true,
		epoch,
		observedAt,
		expiresAt: observedAt + 300000,
		periodEnd: 3600000,
		resources: {
			requests: cell(),
			compute: cell(),
			transfer: cell(),
			logging: cell(),
			telemetry: cell(),
			storage: cell(),
			automation: cell(),
			shared: cell(),
		},
		exports: {
			points: cell(),
			compute: cell(),
			queryBytes: cell(),
			shared: cell(),
		},
	};
}
function scenario() {
	let state = initial(0);
	function run(command: unknown, now = state.clock) {
		const next = apply(state, command, now);
		state = next.state;
		return next.result;
	}
	const ingest = (input: unknown, now: number) =>
		run({ action: "ingest", input }, now);
	const recover = (first: number, second: number) =>
		run({ action: "recover", first, second });
	const reserve = (kind: string, now?: number) =>
		run({ action: "reserve", kind }, now);
	assert.equal(reserve("read"), false);
	ingest(reading(1), 1);
	ingest(reading(2), 2);
	assert.equal(reserve("export"), false);
	assert.equal(recover(1, 2), true);
	return {
		ingest,
		recover,
		reserve,
		status: () => run({ action: "status" }),
		state: () => state,
	};
}

test("ZC-155 invalid or regressing evidence suspends every class", () => {
	const original = reading(3);
	for (const invalid of [
		null,
		{},
		{ ...original, approved: false },
		{ ...original, measured: false },
		{ ...original, scope: "instance" },
		{ ...original, observedAt: 4 },
		{ ...original, observedAt: 2 },
		{ ...original, expiresAt: 3 },
		{ ...original, expiresAt: 300004 },
		{ ...original, epoch: 2 },
		{ ...original, periodEnd: 3600001 },
		{
			...original,
			resources: {
				...original.resources,
				shared: { limit: 10001, used: 0, cost: 1 },
			},
		},
	]) {
		const s = scenario();
		assert.equal(s.ingest(invalid, 3), "suspended");
		for (const kind of ["read", "other", "export"])
			assert.equal(s.reserve(kind), false);
	}
	const s = scenario();
	original.resources.shared.used = 20;
	assert.equal(s.ingest(original, 3), "normal");
	assert.equal(s.ingest(reading(4), 4), "suspended");
});

test("ZC-155 expiration is exclusive, clock faults and rejected recovery demand a new fresh pair", () => {
	const s = scenario();
	assert.equal(s.reserve("read", 298001), true);
	assert.equal(s.reserve("read", 300002), false);
	assert.equal(s.ingest(reading(3, 300003), 300003), "suspended");
	assert.equal(s.ingest(reading(4, 300004), 300004), "suspended");
	assert.equal(s.reserve("read"), false);
	assert.equal(s.recover(2, 4), false);
	assert.equal(s.recover(3, 4), false);
	s.ingest(reading(5, 300005), 300005);
	s.ingest(reading(6, 300006), 300006);
	assert.equal(s.recover(5, 6), true);
	assert.equal(s.reserve("read"), true);
	assert.equal(s.reserve("read", 300005), false);
	assert.equal(s.reserve("read", 300007), false);
	assert.equal(s.state().calls, 2);
});

test("ZC-155 projected shared costs cross the 70, 85 and 95 percent thresholds", () => {
	for (const [used, mode, read, other] of [
		[6997, "normal", true, true],
		[6999, "alert", true, true],
		[8499, "restricted", true, false],
		[9499, "suspended", false, false],
	] as const) {
		for (const kind of ["read", "other"]) {
			const s = scenario();
			const r = reading(3);
			r.resources.shared.used = used;
			s.ingest(r, 3);
			const permitted = kind === "read" ? read : other;
			assert.equal(s.reserve(kind), permitted);
			assert.equal(s.state().calls, Number(permitted));
			assert.equal((s.status() as { mode: string }).mode, mode);
			assert.equal(s.reserve("export"), mode === "normal");
		}
	}
});

test("ZC-244 exhausting any export dimension blocks only exports across refresh and recovery", () => {
	for (const resource of [
		"points",
		"compute",
		"queryBytes",
		"shared",
	] as const) {
		const s = scenario();
		for (const epoch of [3, 4, 5]) {
			const r = reading(epoch);
			r.exports[resource].limit = 1;
			s.ingest(r, epoch);
			if (epoch === 3) assert.equal(s.reserve("export"), true);
			assert.equal(s.reserve("export"), false);
			assert.equal(s.reserve("other"), true);
		}
		assert.equal(s.recover(4, 5), true);
		assert.equal(s.reserve("export"), false);
		assert.equal(s.state().points, 1);
		assert.equal(s.state().calls, 3);
	}
});

test("ZC-155 ZC-244 independent processes cannot oversubscribe the SQLite ledger", async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "fleet-policy-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const file = join(dir, "fleet.db");
	let now = 0;
	t.mock.method(Date, "now", () => now);
	initLedger(file);
	const db = openLedger(file);
	try {
		for (const epoch of [1, 2]) {
			now = epoch;
			const r = reading(epoch);
			r.exports.points.limit = 13;
			db.ingest(r);
		}
		assert.ok(db.recover(1, 2));
	} finally {
		db.close();
	}
	const script = `
 import {openLedger} from "./scripts/fleet-ledger.ts";
 Date.now=()=>3;
 const db=openLedger(process.argv[1]);
 let count=0;
 try{
 for(let i=0;i<10;i++){
 if(!db.reserve("read"))throw Error("Read rejected");
 if(db.reserve("export"))count++;
 }
 }finally{db.close();}
 console.log(count);`;
	const results = await Promise.all(
		Array.from({ length: 4 }, () =>
			promisify(execFile)(
				process.execPath,
				["--input-type=module", "-e", script, file],
				{ timeout: 10000, env: {} },
			),
		),
	);
	assert.equal(
		results.reduce((n, r) => n + Number(r.stdout), 0),
		13,
	);
	now = 4;
	const again = openLedger(file);
	try {
		assert.equal(again.reserve("export"), false);
		assert.partialDeepStrictEqual(again.status(), {
			calls: 40,
			points: 13,
			exportOff: true,
			mode: "normal",
		});
	} finally {
		again.close();
	}
});

test("rotation is unavailable in period and starts suspended after period close", () => {
	const r = reading(1, 10);
	const seeded = apply(initial(0), { action: "ingest", input: r }, 10).state;
	assert.equal(
		apply(seeded, { action: "rotate" }, r.periodEnd - 1).result,
		false,
	);
	const rotated = apply(seeded, { action: "rotate" }, r.periodEnd);
	assert.equal(rotated.result, true);
	assert.equal(rotated.state.reading, null);
	assert.equal(
		apply(rotated.state, { action: "reserve", kind: "read" }, r.periodEnd + 1)
			.result,
		false,
	);
});

test("ZC-244 service debits share the fleet ceiling with exports", () => {
	const s = scenario();
	const r = reading(3);
	r.resources.shared.used = 6998;
	s.ingest(r, 3);
	assert.equal(s.reserve("read"), true);
	assert.equal(s.reserve("export"), false);
	assert.equal(s.state().points, 0);
	assert.equal(s.reserve("read"), true);
	assert.equal(s.reserve("export"), false);
});
