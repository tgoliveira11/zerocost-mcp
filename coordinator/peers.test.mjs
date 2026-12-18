import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { operate, operations } from "./operations.mjs";
import { cleanPeers, schedulePeerCleanup } from "./peers.mjs";

const sha = "1".repeat(40),
	next = "2".repeat(40);
const legacy = "716510c9120f632c0c9af03dc2afffaf4c8f960d";
const env = { OPS_TOKEN: "a".repeat(64), OPS_OWNER: "b".repeat(64) };
const token = "e".repeat(64);
const start = Date.parse("2026-12-17T23:59:00Z");
const peer = (n = 0, key = token) => ({
	"x-peer-token": key,
	"x-peer-window": String(start / 60000 + n),
});
const policy = "x-peer-policy",
	retry = "x-peer-retry",
	id = "x-reservation-id";
const bundled = { "x-reserve-export": "1" };
const design = "design_zero_cost_stack";

function fixture(t, pin = sha) {
	const db = new DatabaseSync(":memory:");
	t.after(() => db.close());
	let now = start,
		alarm = null,
		failure = false;
	t.mock.method(Date, "now", () => now);
	function connection() {
		const storage = {
			transactionSync(run) {
				db.exec("BEGIN");
				try {
					const result = run();
					db.exec("COMMIT");
					return result;
				} catch (error) {
					db.exec("ROLLBACK");
					throw error;
				}
			},
			sql: {
				exec(query, ...args) {
					const statement = db.prepare(query);
					if (query.startsWith("SELECT"))
						return { one: () => statement.get(...args) };
					const changes = statement.run(...args).changes;
					return {
						rowsWritten:
							failure === "write" && query.startsWith("UPDATE operations")
								? 0
								: changes,
					};
				},
			},
			async getAlarm() {
				return alarm;
			},
			async setAlarm(at) {
				if (failure === "alarm") throw Error();
				alarm = at;
			},
		};
		return storage;
	}
	const run = (cmd) => operate(connection(), { sha: pin, ...cmd }, pin);
	for (const action of ["init", "resume"]) assert.equal(run({ action }), 204);
	let serial = 0;
	function client() {
		const storage = connection();
		return async (name, extra = peer(), revision = pin) => {
			const reservation = (++serial).toString(16).padStart(32, "0");
			const reserve = name !== "check" && name !== "status";
			const url =
				"https://zerocost-fleet.tgoliveira11.workers.dev/operations/" +
				(reserve ? "reserve/" : "") +
				name;
			const request = new Request(url, {
				method: "POST",
				headers: {
					authorization: `Bearer ${name === "status" ? env.OPS_OWNER : env.OPS_TOKEN}`,
					"x-release-sha": revision,
					...(reserve ? { [id]: reservation } : {}),
					...extra,
				},
			});
			const result = await operations(
				request,
				env,
				async (c) => {
					await schedulePeerCleanup(storage, c);
					return operate(storage, c, pin);
				},
				timingSafeEqual,
			);
			assert.equal(result.headers.get("cache-control"), "no-store");
			if (
				reserve &&
				extra["x-peer-token"] &&
				[204, 429].includes(result.status)
			) {
				assert.equal(result.headers.get(policy), "shared-v1");
				assert.equal(result.headers.get(id), reservation);
			}
			if (result.status !== 204)
				assert.equal(result.headers.get("x-export-granted"), null);
			if (result.status === 503)
				for (const key of [policy, retry, id])
					assert.equal(result.headers.get(key), null);
			return result;
		};
	}
	return {
		client,
		run,
		db,
		advance: (n) => {
			now = start + n;
		},
		fault: (v) => {
			failure = v;
		},
		alarm: () => alarm,
		clean: () => {
			alarm = null;
			return cleanPeers(connection());
		},
		state: () =>
			JSON.parse(db.prepare("SELECT state FROM operations").get().state),
		rows: () => db.prepare("SELECT COUNT(*) AS n FROM peer_counts").get().n,
	};
}

test("ZC-151 current minute only, no caller-controlled exemption or token in aggregate status", async (t) => {
	const { client, state, alarm } = fixture(t);
	const send = client();
	const check = await send("check", {});
	assert.equal(check.status, 204);
	assert.equal(check.headers.get(policy), "shared-v1");
	for (const headers of [
		{},
		peer(-1),
		peer(1),
		{ "x-peer-token": token },
		{ "x-peer-window": peer()["x-peer-window"] },
		{ ...peer(), "x-peer-window": `0${peer()["x-peer-window"]}` },
		...[
			"192.0.2.1",
			"",
			token.toUpperCase(),
			token + token,
			token.slice(1),
		].map((k) => peer(0, k)),
	]) {
		for (const name of ["control", "get_plan"])
			assert.equal((await send(name, headers)).status, 503);
	}
	assert.equal((await send("get_plan", {}, legacy)).status, 503);
	for (const name of ["health", "export", "check", "status"]) {
		assert.equal((await send(name)).status, 503);
		assert.equal((await send(name, {})).status, name === "status" ? 200 : 204);
	}
	assert.equal(alarm(), null);
	assert.deepEqual(state().counts, { health: 1, export: 1 });
	assert.equal((await send("control")).status, 204);
	const status = await send("status", {});
	assert.deepEqual(await status.json(), {
		version: 1,
		day: "2026-12-17",
		clock: start,
		paused: false,
		tools: 0,
		counts: { health: 1, export: 1, control: 1 },
	});
});

test("ZC-151 two clients share classes, control uses read, and a distinct peer retains capacity", async (t) => {
	const { client, advance, state } = fixture(t);
	const a = client(),
		b = client();
	for (const [limit, x, y] of [
		[60, "get_plan", "control"],
		[30, "estimate_quota", "estimate_quota"],
		[20, "inspect_repository", "validate_architecture"],
		[10, design, "compare_architectures"],
	]) {
		const responses = await Promise.all(
			Array.from({ length: limit + 1 }, (_, i) => (i % 2 ? a(x) : b(y))),
		);
		assert.equal(responses.filter((r) => r.status === 204).length, limit);
		const denied = responses.filter((r) => r.status === 429);
		assert.equal(denied.length, 1);
		assert.equal(denied[0].headers.get(retry), "60");
		assert.equal((await a(x, peer(0, "d".repeat(64)))).status, 204);
	}
	advance(59999);
	assert.equal((await b(design)).headers.get(retry), "1");
	advance(60000);
	assert.equal((await b(design)).status, 503);
	assert.equal((await a(design, peer(1))).status, 204);
	assert.deepEqual(state().counts, { [design]: 1 });
});

test("ZC-151 rollback failed debits, keep peer usage during pause and signed release overlap", async (t) => {
	const { client, run, fault, rows, state } = fixture(t);
	const send = client(),
		h = { ...peer(), ...bundled };
	fault("alarm");
	assert.equal((await send(design, h)).status, 503);
	fault(false);
	assert.equal((await send(design, h)).headers.get("x-export-granted"), "1");
	fault("write");
	assert.equal((await send(design, h)).status, 503);
	assert.deepEqual(state().counts, { [design]: 1, export: 1 });
	fault(false);
	assert.equal(run({ action: "pause" }), 204);
	assert.equal((await send(design, h)).status, 503);
	assert.equal(run({ action: "resume" }), 204);
	const pair = {
		sha,
		candidate: next,
		releaseId: 1,
		expires: start / 1000 + 60,
	};
	for (const action of ["preflight", "stage", "confirm"])
		assert.equal(run({ action, ...pair }), 204);
	for (let i = 1; i < 10; i++)
		assert.equal((await send(design, h, i % 2 ? next : sha)).status, 204);
	assert.equal(rows(), 1);
	for (const revision of [sha, next])
		assert.equal((await send(design, h, revision)).status, 429);
	assert.deepEqual(state().counts, { [design]: 10, export: 10 });
});

test("ZC-151 daily refusal never spends a peer or export grant and carries no minute hint", async (t) => {
	const { client, db, state } = fixture(t);
	const send = client();
	db.prepare("UPDATE operations SET state=?").run(
		JSON.stringify({ ...state(), tools: 150, counts: { [design]: 150 } }),
	);
	const denied = await send(design, { ...peer(), ...bundled });
	assert.equal(denied.status, 429);
	assert.equal(denied.headers.get(retry), null);
	assert.deepEqual(state().counts, { [design]: 150 });
	for (let i = 0; i < 10; i++)
		assert.equal((await send("compare_architectures")).status, 204);
});

test("ZC-151 idle alarm drains at most 256 expired rows and preserves the live minute", async (t) => {
	const { client, rows, advance, clean, alarm } = fixture(t);
	const send = client();
	for (let i = 0; i < 257; i++)
		assert.equal(
			(await send("get_plan", peer(0, i.toString(16).padStart(64, "0"))))
				.status,
			204,
		);
	assert.equal(alarm(), start + 60000);
	advance(60000);
	assert.equal((await send("get_plan", peer(1))).status, 204);
	await clean();
	assert.equal(rows(), 2);
	assert.equal(alarm(), start + 61000);
	advance(61000);
	await clean();
	assert.equal(rows(), 1);
	assert.equal(alarm(), start + 120000);
	advance(120000);
	await clean();
	assert.equal(rows(), 0);
	assert.equal(alarm(), null);
});
