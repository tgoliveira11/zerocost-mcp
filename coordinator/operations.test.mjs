import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { operate, operations } from "./operations.mjs";

const base = "https://zerocost-fleet.tgoliveira11.workers.dev";
const env = {
	OPS_TOKEN: "a".repeat(64),
	OPS_OWNER: "b".repeat(64),
	OPS_SHA: "716510c9120f632c0c9af03dc2afffaf4c8f960d",
};
const id = "x-reservation-id";
const nonce = "d".repeat(32);
const grant = "x-export-granted";
const bundle = { "x-reserve-export": "1" };
const path = "reserve/get_plan";

function fixture(t) {
	const db = new DatabaseSync(":memory:");
	t.after(() => db.close());
	let fault = false;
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
				const stmt = db.prepare(query);
				if (query.startsWith("SELECT")) return { one: () => stmt.get(...args) };
				const rowsWritten = stmt.run(...args).changes;
				return { rowsWritten: fault ? 0 : rowsWritten };
			},
		},
	};
	const run = (cmd) =>
		operate(storage, { sha: env.OPS_SHA, ...cmd }, env.OPS_SHA);
	const send = async (
		route,
		headers = {},
		{ origin = base, config = env, method = "POST", body, execute = run } = {},
	) => {
		const reserve = route.startsWith("reserve/");
		const request = new Request(`${origin}/operations/${route}`, {
			method,
			body,
			headers: {
				authorization: `Bearer ${reserve ? env.OPS_TOKEN : env.OPS_OWNER}`,
				"x-release-sha": env.OPS_SHA,
				...(reserve ? { [id]: nonce } : {}),
				...headers,
			},
		});
		const response = await operations(
			request,
			config,
			execute,
			timingSafeEqual,
		);
		assert.equal(response.headers.get("cache-control"), "no-store");
		assert.equal(
			response.headers.get(id),
			response.status === 204 && reserve ? nonce : null,
		);
		if (response.status !== 204)
			assert.equal(response.headers.get(grant), null);
		return response;
	};
	const current = () =>
		JSON.parse(db.prepare("SELECT state FROM operations").get().state);
	const replace = (s) =>
		db.prepare("UPDATE operations SET state=?").run(JSON.stringify(s));
	return {
		db,
		send,
		run,
		current,
		replace,
		fail: (value) => {
			fault = value;
		},
	};
}

test("only pinned HTTPS requests with distinct credentials and exact route shapes reach RPC", async (t) => {
	const { send } = fixture(t);
	let calls = 0;
	const execute = () => ++calls;
	for (const [route, headers, opts] of [
		["init", { authorization: `Bearer ${env.OPS_TOKEN}` }],
		["status", bundle],
		["pause", { [id]: nonce }],
		["resume", { authorization: `Bearer ${env.OPS_TOKEN}` }],
		[path, { authorization: `Bearer ${env.OPS_OWNER}` }],
		["reserve/constructor"],
		["reserve/__proto__"],
		["reserve/unknown"],
		[`${path}?x`],
		...["control", "health", "export"].map((k) => [`reserve/${k}`, bundle]),
		...[
			{ [id]: "" },
			{ [id]: nonce.toUpperCase() },
			{ "x-release-sha": "0".repeat(39) },
			{ "x-reserve-export": "0" },
			{ cookie: "no" },
			{ authorization: `Bearer ${env.OPS_TOKEN},x` },
			{ "content-length": "1" },
		].map((h) => [path, h]),
		...[
			{ origin: `${base}.invalid` },
			{ origin: base.replace("https", "http") },
			{ method: "GET" },
			{ body: "x" },
			...[
				{ OPS_OWNER: env.OPS_TOKEN },
				{ OPS_TOKEN: undefined },
				{ OPS_OWNER: "" },

				{ FLEET_READER: env.OPS_OWNER },
				{ FLEET_OWNER: env.OPS_TOKEN },
				{ FLEET_TOKEN: env.OPS_TOKEN },
			].map((keys) => ({ config: { ...env, ...keys } })),
		].map((o) => [path, {}, o]),
	])
		assert.equal(
			(await send(route, headers, { ...opts, execute })).status,
			503,
		);
	assert.equal(calls, 0);
});

test("owner initialization starts paused, retries debit, UTC rollover preserves pause and rejects clock regression", async (t) => {
	let now = Date.parse("2026-12-17T23:59:59.999Z");
	t.mock.method(Date, "now", () => now);
	const { send, current, db } = fixture(t);
	assert.equal((await send(path)).status, 503);
	assert.equal((await send("init")).status, 204);
	assert.equal((await send(path)).status, 503);
	assert.equal((await send("resume")).status, 204);
	for (let n = 0; n < 2; n++)
		assert.equal((await send(path, bundle)).headers.get(grant), "1");
	assert.equal((await send("init")).status, 503);
	assert.deepEqual(current().counts, { get_plan: 2, export: 2 });
	assert.equal((await send("pause")).status, 204);
	now++;
	assert.equal((await send(path)).status, 503);
	const snapshot = await send("status");
	assert.equal(snapshot.headers.get("x-ledger-read-at"), String(now));
	const status = await snapshot.json();
	now += 5;
	const later = await send("status");
	assert.equal(later.headers.get("x-ledger-read-at"), String(now));
	assert.equal((await later.json()).clock, now - 5);
	now -= 5;
	assert.deepEqual(status, {
		version: 1,
		day: "2026-12-18",
		clock: now,
		paused: true,
		tools: 0,
		counts: {},
	});
	assert.equal((await send("resume")).status, 204);
	now--;
	assert.equal((await send(path)).status, 503);
	now++;
	assert.equal((await send(path)).status, 204);
	assert.equal(JSON.stringify(current()).includes(nonce), false);
	db.exec("DELETE FROM operations");
	assert.equal((await send("init")).status, 503);
	assert.equal((await send(path)).status, 503);
});

test("each class and independent bucket rejects beyond the exact cap", async (t) => {
	t.mock.method(Date, "now", () => 1800000000000);
	const { run, send, current, replace } = fixture(t);
	run({ action: "init" });
	run({ action: "resume" });
	const empty = current();
	for (const [name, max, shared] of [
		["get_plan", 1500, true],
		["estimate_quota", 750, true],
		["inspect_repository", 400, true],
		["design_zero_cost_stack", 150, true],
		["control", 2000, false],
		["health", 1000, false],
		["export", 12000, false],
	]) {
		replace({
			...empty,
			tools: shared ? max - 1 : 0,
			counts: { [name]: max - 1 },
		});
		const route = `reserve/${name}`;
		assert.equal((await send(route)).status, 204);
		assert.equal((await send(route)).status, 429);
		assert.equal(current().counts[name], max);
	}
});

test("atomic bundle, failed writes, exact shared cap and independent export exhaustion", async (t) => {
	t.mock.method(Date, "now", () => 1800000000000);
	const { send, run, replace, current, fail } = fixture(t);
	run({ action: "init" });
	run({ action: "resume" });
	const state = current();
	replace({
		...state,
		tools: 7999,
		counts: {
			list_providers: 1500,
			get_provider: 1500,
			list_provider_plans: 1500,
			get_catalog_coverage: 1500,
			get_catalog_status: 1500,
			get_plan: 499,
			export: 11999,
		},
	});
	fail(true);
	assert.equal((await send(path, bundle)).status, 503);
	assert.equal(current().tools, 7999);
	assert.equal(current().counts.export, 11999);
	fail(false);
	const pair = await Promise.all([send(path, bundle), send(path, bundle)]);
	assert.deepEqual(
		pair.map((r) => r.status),
		[204, 429],
	);
	assert.equal(pair[0].headers.get(grant), "1");
	assert.equal((await send("reserve/control")).status, 204);
	assert.equal((await send("reserve/export")).status, 429);
	assert.equal(current().tools, 8000);
	replace({ ...state, counts: { export: 12000 } });
	const result = await send(path, bundle);
	assert.equal(result.status, 204);
	assert.equal(result.headers.get(grant), null);
	assert.equal(current().counts.get_plan, 1);
	assert.equal(current().counts.export, 12000);
});

test("bad persisted state cannot be reset by rollover or admin actions", async (t) => {
	const { run, send, current, replace } = fixture(t);
	run({ action: "init" });
	const state = current();
	for (const invalid of [
		{ counts: { unknown: 2 } },
		{ tools: 1 },
		{ paused: 1 },
		{ counts: { control: 2001 } },
		{ day: "invalid" },
		{ extra: true },
		{ counts: { health: -1 } },
		{ counts: { export: 1.5 } },
	]) {
		replace({ ...state, ...invalid });
		for (const action of ["status", "resume", "init", path])
			assert.equal((await send(action)).status, 503);
	}
});

test("workerd POST requires EOF on a declared empty stream, status and denials avoid writes", async (t) => {
	const { run, send, fail } = fixture(t);
	run({ action: "init" });
	run({ action: "resume" });
	const headers = { "content-length": "0" };
	assert.equal((await send(path, headers, { body: "x" })).status, 503);
	const request = new Request(`${base}/operations/${path}`, {
		method: "POST",
		headers: {
			...headers,
			authorization: `Bearer ${env.OPS_TOKEN}`,
			"x-release-sha": env.OPS_SHA,
			[id]: nonce,
		},
		body: new ReadableStream({
			start(c) {
				c.close();
			},
		}),
		duplex: "half",
	});
	assert.equal(
		(await operations(request, env, run, timingSafeEqual)).status,
		204,
	);
	run({ action: "pause" });
	fail(true);
	assert.equal((await send("status")).status, 200);
	assert.equal((await send(path)).status, 503);
});
