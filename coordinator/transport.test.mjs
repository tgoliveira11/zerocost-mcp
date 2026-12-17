import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { dispatch, transact } from "./transport.mjs";

const token = "a".repeat(64);
const reader = "b".repeat(64);
const owner = "c".repeat(64);
const env = { FLEET_TOKEN: token, FLEET_READER: reader, FLEET_OWNER: owner };
const id = "x-reservation-id";
const nonce = "a".repeat(32);
function send(
	path,
	key,
	execute,
	{
		config = env,
		headers = {},
		method = "POST",
		body,
		base = "https://service.invalid",
	} = {},
) {
	const request = new Request(base + path, {
		method,
		body,
		headers: {
			authorization: `Bearer ${key}`,
			...(path.startsWith("/reserve/") ? { [id]: nonce } : {}),
			...(body
				? {
						"content-type": "application/json",
						"content-length": String(Buffer.byteLength(body)),
					}
				: {}),
			...headers,
		},
	});
	return dispatch(request, config, execute, timingSafeEqual);
}

async function denied(response) {
	assert.equal(response.status, 503);
	assert.equal(response.headers.get(id), null);
	assert.equal(response.headers.get("cache-control"), "no-store");
	assert.equal(await response.text(), "");
}

test("fail closed before RPC on malformed commands, key collision or wrong role", async () => {
	let calls = 0;
	const exec = () => ++calls;
	for (const [path, key, options] of [
		["/init", token],
		["/init", owner, { config: { ...env, OPS_TOKEN: owner } }],
		["/ingest", reader, { config: { ...env, OPS_TOKEN: reader }, body: "{}" }],
		["/reserve/read", token, { config: { ...env, OPS_OWNER: token } }],
		["/rotate", token],
		["/rotate", reader],
		["/status", reader],
		["/recover", reader, { body: '{"first":1,"second":2}' }],
		["/ingest", owner, { body: "{}" }],
		["/ingest", token, { body: "{}" }],
		["/recover", owner, { body: '{"action":"init","first":1,"second":2}' }],
		["/init", owner, { headers: { [id]: nonce } }],
		["/reserve/read", owner],
		["/reserve/export", reader],
		["/reserve/unknown", token],
		["/reserve/read?", token],
		...[
			{ headers: { [id]: "" } },
			{ headers: { [id]: nonce.toUpperCase() } },
			{ headers: { [id]: `${nonce},${nonce}` } },
			{ method: "GET" },
			{ body: "{}" },
			{ headers: { cookie: "private" } },
			{ base: "http://service.invalid" },
			{ config: { ...env, FLEET_OWNER: reader } },
			{ config: { ...env, FLEET_READER: undefined } },
			{ config: { ...env, FLEET_OWNER: token } },
			{ config: { ...env, FLEET_OWNER: "bad" } },
			{ headers: { authorization: `Bearer ${token}, Bearer ${token}` } },
		].map((opts) => ["/reserve/read", token, opts]),
	])
		await denied(await send(path, key, exec, options));
	assert.equal(calls, 0);
});

test("minimal RPC payloads and responses, no grant on ambiguous or failed delivery", async () => {
	for (const kind of ["read", "other", "export"]) {
		const response = await send(`/reserve/${kind}`, token, (command) => {
			assert.deepEqual(command, { action: "reserve", kind });
			return true;
		});
		assert.equal(response.status, 204);
		assert.equal(response.headers.get(id), nonce);
		assert.equal(response.headers.get("cache-control"), "no-store");
	}
	for (const exec of [
		() => false,
		() => 1,
		() => ({ ok: true }),
		async () => {
			throw Error("private");
		},
	])
		await denied(await send("/reserve/export", token, exec));
	const commands = [];
	const capture = (command) => {
		commands.push(command);
		return true;
	};
	assert.equal((await send("/init", owner, capture)).status, 204);
	assert.equal(
		(await send("/recover", owner, capture, { body: '{"first":1,"second":2}' }))
			.status,
		204,
	);
	assert.deepEqual(
		await (
			await send(
				"/ingest",
				reader,
				(command) => {
					commands.push(command);
					return "suspend";
				},
				{ body: '{"t":3}' },
			)
		).json(),
		"suspend",
	);
	assert.deepEqual(
		await (
			await send("/status", owner, (command) => {
				commands.push(command);
				return { mode: "normal" };
			})
		).json(),
		{ mode: "normal" },
	);
	assert.deepEqual(commands, [
		{ action: "init" },
		{ action: "recover", first: 1, second: 2 },
		{ action: "ingest", input: { t: 3 } },
		{ action: "status" },
	]);
});

// Real SQLite, synthetic Workers API and deterministic policy double.
test("one ledger, owner bootstrap once, atomic denial latch and write failure rollback", async (t) => {
	const { db, storage, setFailure } = sqlite(t);
	const initial = () => ({ units: 1, latched: false });
	const apply = (state) =>
		state.units
			? { state: { ...state, units: 0 }, result: true }
			: { state: { ...state, latched: true }, result: false };
	const run = (command) => transact(storage, command, initial, apply);
	const reserve = () => send("/reserve/read", token, run);
	const init = () => send("/init", owner, run);
	await denied(await reserve());
	assert.equal((await init()).status, 204);
	setFailure(true);
	await denied(await reserve());
	setFailure(false);
	const responses = await Promise.all([reserve(), reserve()]);
	assert.deepEqual(
		responses.map((r) => r.status),
		[204, 503],
	);
	await denied(await init());
	assert.deepEqual(
		JSON.parse(db.prepare("SELECT state FROM ledger").get().state),
		{ units: 0, latched: true },
	);
	db.exec("DELETE FROM ledger");
	await denied(await reserve());
	await denied(await init());
});

function sqlite(t) {
	const db = new DatabaseSync(":memory:");
	t.after(() => db.close());
	let failWrite = false;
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
			exec(query, ...params) {
				const statement = db.prepare(query);
				if (query.startsWith("SELECT"))
					return { one: () => statement.get(...params) };
				const { changes } = statement.run(...params);
				return { rowsWritten: failWrite ? 0 : changes };
			},
		},
	};
	return {
		db,
		storage,
		setFailure(value) {
			failWrite = value;
		},
	};
}
test("the shared policy recovers only after two fresh readings and preserves both debits across handles", async (t) => {
	const { initial, apply } = await import("../scripts/fleet-policy.ts");
	const { storage } = sqlite(t);
	let clock = 100000;
	t.mock.method(Date, "now", () => clock);
	const run = (command) => transact(storage, command, initial, apply);
	const command = (path, key, input) =>
		send(path, key, run, input ? { body: JSON.stringify(input) } : {});
	assert.equal((await command("/init", owner)).status, 204);
	await denied(await command("/reserve/read", token));
	const cells = (names) =>
		Object.fromEntries(
			names.split(" ").map((k) => [k, { limit: 100, used: 0, cost: 1 }]),
		);
	for (const epoch of [1, 2]) {
		clock += 1000;
		const response = await command("/ingest", reader, {
			scope: "fleet",
			approved: true,
			measured: true,
			epoch,
			observedAt: clock,
			expiresAt: clock + 120000,
			periodEnd: 900000,
			resources: cells(
				"compute requests transfer logging telemetry storage automation shared",
			),
			exports: cells("points compute queryBytes shared"),
		});
		assert.equal(await response.json(), "suspended");
	}
	assert.equal(
		(await command("/recover", owner, { first: 1, second: 2 })).status,
		204,
	);
	assert.equal((await command("/reserve/read", token)).status, 204);
	assert.equal((await command("/reserve/export", token)).status, 204);
	const summary = await (await command("/status", owner)).json();
	assert.equal(summary.calls, 1);
	assert.equal(summary.points, 1);
	clock += 120000;
	await denied(await command("/reserve/export", token));
	await denied(await command("/reserve/read", token));
});

test("malformed authenticated readings trip the ledger", async () => {
	for (const [path, key, options] of [
		["/ingest", reader, { body: "x".repeat(8193) }],
		["/ingest", reader, { body: "{} ", headers: { "content-length": "2" } }],
		["/ingest", reader, { body: "{" }],
	]) {
		let command;
		await denied(
			await send(
				path,
				key,
				(c) => {
					command = c;
					return "suspended";
				},
				options,
			),
		);
		assert.deepEqual(command, { action: "ingest", input: null });
	}
});

test("workerd zero-length POST stream is accepted without allowing payloads", async () => {
	const init = {
		method: "POST",
		headers: { authorization: "Bearer " + owner, "content-length": "0" },
	};
	for (const body of ["", "x"]) {
		const res = await dispatch(
			new Request("https://service.invalid/init", { ...init, body }),
			env,
			() => true,
			timingSafeEqual,
		);
		assert.equal(res.status, body ? 503 : 204);
	}
});
