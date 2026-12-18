import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { operate, operations } from "./operations.mjs";

const old = "6f1c72bb9f5bd3d4d644e781f37a8992ec3cbf5b",
	next = "716510c9120f632c0c9af03dc2afffaf4c8f960d",
	other = "c".repeat(40);
const env = { OPS_TOKEN: "d".repeat(64), OPS_OWNER: "e".repeat(64) };
const prefix = "https://zerocost-fleet.tgoliveira11.workers.dev/operations/";
const start = Date.parse("2026-12-17T23:45:00Z");
const ttl = 1800000;
const pair = {
	"x-release-sha": old,
	"x-candidate-sha": next,
	"x-release-id": "7",
};
const externalStage = "handover/stage",
	confirm = "handover/confirm",
	rollback = "handover/rollback",
	inspect = "handover/inspect";
const path = "reserve/get_plan";

function fixture(t) {
	const db = new DatabaseSync(":memory:");
	t.after(() => db.close());
	let time = start,
		pin = old,
		fault = false;
	t.mock.method(Date, "now", () => time);
	const storage = {
		transactionSync(fn) {
			db.exec("BEGIN");
			try {
				const result = fn();
				db.exec("COMMIT");
				return result;
			} catch (e) {
				db.exec("ROLLBACK");
				throw e;
			}
		},
		sql: {
			exec(query, ...args) {
				const statement = db.prepare(query);
				if (query.startsWith("SELECT"))
					return { one: () => statement.get(...args) };
				const result = statement.run(...args);
				return { rowsWritten: fault ? 0 : result.changes };
			},
		},
	};
	async function send(action, headers = {}, key) {
		const req = new Request(prefix + action, {
			method: "POST",
			headers: {
				authorization: `Bearer ${key ?? (action === path || action === "check" ? env.OPS_TOKEN : env.OPS_OWNER)}`,
				...(action === path ? { "x-reservation-id": "f".repeat(32) } : {}),
				...headers,
			},
		});
		const result = await operations(
			req,
			env,
			(c) => operate(storage, c, pin),
			timingSafeEqual,
		);
		assert.equal(result.headers.get("cache-control"), "no-store");
		if (action === inspect && result.ok)
			assert.equal(result.headers.get("x-ledger-read-at"), String(time));
		return result;
	}
	const call = (action, sha = old) => send(action, { "x-release-sha": sha });
	const init = async () => {
		for (const action of ["init", "resume"])
			assert.equal((await call(action)).status, 204);
	};
	const check = async (sha, until) => {
		const response = await call("check", sha);
		assert.equal(response.status, until === null ? 503 : 204);
		assert.equal(
			response.headers.get("x-valid-until"),
			until === null ? null : String(until),
		);
	};
	function invoke(command) {
		try {
			return operate(storage, command, pin);
		} catch {
			return 503;
		}
	}
	function stage(headers = pair) {
		return invoke({
			action: "stage",
			sha: headers["x-release-sha"],
			candidate: headers["x-candidate-sha"],
			releaseId: Number(headers["x-release-id"]),
		});
	}
	return {
		invoke,
		stage,
		db,
		send,
		call,
		init,
		check,
		at: (n) => {
			time = start + n;
		},
		repin: (p) => {
			pin = p;
		},
		fault: (b) => {
			fault = b;
		},
	};
}

test("only valid owner mutations, no fallback on corrupt state, paused/missing cannot authorize", async (t) => {
	const { init, stage, send, call, check, db } = fixture(t);
	await check(old, null);
	assert.equal(stage(), 503);
	await init();
	await check(old, 0);
	await check(next, null);
	assert.deepEqual(await (await send(inspect)).json(), {
		primary: old,
		previous: null,
		candidate: null,
		releaseId: 0,
		phase: "stable",
		expiresAt: 0,
	});
	for (const [action, headers, key] of [
		[inspect, pair],
		[inspect, {}, env.OPS_TOKEN],
		[externalStage, pair, env.OPS_TOKEN],
		[externalStage, pair, env.OPS_OWNER],
		["check", { "x-release-sha": old }, env.OPS_OWNER],
		["check", pair],
		[confirm, {}],
		[confirm, { ...pair, "x-release-sha": other }],
		[confirm, { ...pair, "x-candidate-sha": old }],
		...["0", "-2", "01", "1e4", "9007199254740992"].map((id) => [
			confirm,
			{ ...pair, "x-release-id": id },
		]),
	])
		assert.equal((await send(action, headers, key)).status, 503);
	assert.equal((await call("pause")).status, 204);
	await check(old, null);
	assert.equal(stage(), 503);
	assert.equal((await call("resume")).status, 204);
	assert.equal(stage(), 204);
	db.exec(
		"UPDATE operations SET state=json_set(state,'$.release.releaseId',0)",
	);
	await check(old, null);
	assert.equal(stage(), 503);
	assert.equal((await call("init")).status, 503);
});

test("atomic CAS, read-only checks, stable pin migration, shared counters and confirmation deadline through UTC rollover", async (t) => {
	const { init, stage, send, call, check, at, repin, fault } = fixture(t);
	await init();
	assert.equal((await call(path)).status, 204);
	const rival = { ...pair, "x-candidate-sha": other, "x-release-id": "8" };
	fault(true);
	assert.equal(stage(), 503);
	await check(next, null);
	fault(false);
	assert.deepEqual([stage(), stage(rival)], [204, 503]);
	repin(other);
	at(10);
	assert.equal(stage(), 204);
	await check(old, 0);
	await check(next, 0);
	await check(other, null);
	assert.equal((await call(path, next)).status, 204);
	assert.equal((await call(path, other)).status, 503);
	assert.equal((await (await call("status")).json()).tools, 2);
	at(100);
	assert.equal((await send(confirm, pair)).status, 204);
	at(1000);
	assert.equal((await send(confirm, pair)).status, 204);
	assert.equal((await call("pause", old)).status, 503);
	assert.equal((await call("pause", next)).status, 204);
	await check(old, null);
	await check(next, null);
	assert.equal((await call("resume", next)).status, 204);
	await check(next, 0);
	await check(old, start + 100 + ttl);
	at(100 + ttl - 1);
	assert.equal(stage(), 204);
	assert.equal(stage({ ...rival, "x-release-sha": next }), 503);
	assert.equal((await call(path, old)).status, 204);
	assert.deepEqual(await (await send(inspect)).json(), {
		primary: next,
		previous: old,
		candidate: next,
		phase: "confirmed",
		expiresAt: start + 100 + ttl,
		releaseId: 7,
	});
	at(100 + ttl);
	await check(old, null);
	await check(next, 0);
	assert.equal((await call(path, old)).status, 503);
	assert.equal((await (await call("status", next)).json()).tools, 1);

	assert.equal(stage({ ...rival, "x-release-sha": next }), 204);
	assert.equal((await send(confirm, pair)).status, 503);
});

for (const confirmed of [false, true])
	test(
		"long interruption blocks third release and exact owner rollback preserves overlap, confirmed=" +
			confirmed,
		async (t) => {
			const { init, stage, send, check, at, call } = fixture(t);
			await init();
			const rival = { ...pair, "x-release-id": "8", "x-candidate-sha": other };
			assert.equal(stage(), 204);
			const late = ttl * 240;
			at(late);
			assert.equal(stage(rival), 503);
			assert.equal(stage(), 204);
			assert.deepEqual(await (await send(inspect)).json(), {
				primary: old,
				previous: old,
				candidate: next,
				expiresAt: 0,
				releaseId: 7,
				phase: "staged",
			});
			await check(old, 0);
			await check(next, 0);
			assert.equal((await call(path, next)).status, 204);
			if (confirmed) {
				assert.equal((await send(confirm, pair)).status, 204);
				await check(old, start + late + ttl);
			}
			const moment = late + ttl + 1;
			at(moment);
			if (confirmed) await check(old, null);
			assert.equal((await send(rollback, pair, env.OPS_TOKEN)).status, 503);
			assert.equal(
				(await send(rollback, { ...pair, "x-candidate-sha": other })).status,
				503,
			);
			assert.equal((await send(rollback, pair)).status, 204);
			at(moment + 1234);
			assert.equal((await send(rollback, pair)).status, 204);
			assert.equal(stage(), 503);
			assert.equal((await send(confirm, pair)).status, 503);
			await check(next, start + moment + ttl);
			await check(old, 0);
			assert.equal(stage(rival), 503);
			at(moment + ttl);
			await check(next, null);
			await check(old, 0);
			assert.equal(stage({ ...rival, "x-release-id": "6" }), 503);
			assert.equal(stage(rival), 204);
			assert.equal((await send(rollback, pair)).status, 503);
		},
	);

test("signed stage requires one matching preflight per attempt and a fresh retry preserves release state", async (t) => {
	const { init, invoke, at, send, check } = fixture(t);
	await init();
	const expires = Math.floor(Date.now() / 1000) + 500;
	const preflight = { action: "preflight", sha: old, candidate: next, expires };
	const signed = { ...preflight, action: "stage", releaseId: 7 };
	assert.equal(invoke(signed), 503);
	assert.equal(invoke(preflight), 204);
	assert.equal(invoke(preflight), 503);
	assert.equal(invoke({ ...signed, candidate: other }), 503);
	assert.equal(invoke({ ...signed, expires: expires + 1 }), 503);
	await check(next, null);
	assert.equal(invoke(signed), 204);
	assert.equal(invoke(signed), 503);
	assert.equal(invoke(preflight), 503);
	await check(next, 0);
	const staged = await (await send(inspect)).json();
	at(1000);
	const fresh = Math.floor(Date.now() / 1000) + 500;
	assert.equal(invoke({ ...preflight, expires: fresh }), 204);
	assert.equal(invoke({ ...signed, expires: fresh }), 204);
	assert.equal(invoke({ ...signed, expires: fresh }), 503);
	assert.deepEqual(await (await send(inspect)).json(), staged);
});

test("expired preflight cannot be consumed and a later proof invalidates an older authorization", async (t) => {
	const { init, invoke, at, check } = fixture(t);
	await init();
	const seconds = Math.floor(Date.now() / 1000);
	const command = {
		action: "preflight",
		sha: old,
		candidate: next,
		expires: seconds + 500,
	};
	const stage = { ...command, action: "stage", releaseId: 7 };
	assert.equal(invoke({ ...command, expires: seconds + 901 }), 503);
	assert.equal(invoke(command), 204);
	assert.equal(invoke({ ...command, expires: seconds + 501 }), 204);
	assert.equal(invoke(stage), 503);
	at(501000);
	assert.equal(invoke({ ...stage, expires: seconds + 501 }), 503);
	await check(next, null);
	await check(old, 0);
});
