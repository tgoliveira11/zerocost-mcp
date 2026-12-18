import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { operate, operations } from "../coordinator/operations.mjs";
import { check } from "../scripts/peer-check.mjs";
import { createHostedHandler, hosted } from "../src/http.ts";

test("ZC-151 real REST + MCP across three handlers, actual Worker protocol and shared SQLite", async (t) => {
	const prior = process.env;
	const sha = "a".repeat(40),
		token = "b".repeat(64),
		root = "d".repeat(64);
	const epoch = 1800000000000,
		at = epoch + 40000;
	let now = epoch - 30000;
	t.mock.method(Date, "now", () => now);
	const db = new DatabaseSync(":memory:");
	t.after(() => {
		db.close();
		process.env = prior;
	});
	const storage = {
		transactionSync(fn) {
			db.exec("BEGIN");
			try {
				const r = fn();
				db.exec("COMMIT");
				return r;
			} catch (e) {
				db.exec("ROLLBACK");
				throw e;
			}
		},
		sql: {
			exec(sql, ...values) {
				const stmt = db.prepare(sql);
				return sql.startsWith("SELECT")
					? { one: () => stmt.get(...values) }
					: { rowsWritten: stmt.run(...values).changes };
			},
		},
	};
	const apply = (c) => operate(storage, c, sha);
	for (const action of ["init", "resume"])
		assert.equal(apply({ action, sha }), 204);
	process.env = {
		VERCEL: "1",
		VERCEL_ENV: "production",
		VERCEL_GIT_COMMIT_REF: "vercel-production",
		VERCEL_GIT_COMMIT_SHA: sha,
		ZEROCOST_FLEET_SHA: sha,
		ZEROCOST_FLEET: "operations-v1",
		ZEROCOST_FLEET_TOKEN: token,
		ZEROCOST_PEER_KEY: root,
		ZEROCOST_FLEET_ORIGIN: "https://zerocost-fleet.tgoliveira11.workers.dev",
		ZEROCOST_PEER_POLICY: "direct-vercel-v1",
	};
	let calls = 0;
	const tokens = new Set();
	t.mock.method(globalThis, "fetch", async (url, opts) => {
		calls++;
		assert.equal(
			url,
			process.env.ZEROCOST_FLEET_ORIGIN +
				"/operations/reserve/design_zero_cost_stack",
		);
		assert.doesNotMatch(JSON.stringify(opts.headers), /192\.0\.2\.|forged/);
		assert.ok(!JSON.stringify(opts.headers).includes(root));
		tokens.add(opts.headers["x-peer-token"]);
		return operations(
			new Request(url, opts),
			{ OPS_TOKEN: token, OPS_OWNER: "f".repeat(64) },
			apply,
			timingSafeEqual,
		);
	});
	const ports = [];
	for (let i = 0; i < 3; i++) {
		const handler =
			i === 0 ? null : createHostedHandler({ directVercel: true });
		const server = createServer(handler?.serve ?? hosted);
		server.listen(0, "127.0.0.1");
		await once(server, "listening");
		ports.push(server.address().port);
		t.after(async () => {
			server.closeAllConnections();
			server.close();
			await handler?.close();
		});
	}
	const first = "192.0.2.1",
		second = "192.0.2.2";
	let idx = 0;
	function send(peer, mirror = peer, fixedPort) {
		return async (url, opts) => {
			const target = new URL(url);
			const req = request({
				hostname: "127.0.0.1",
				port: fixedPort ?? ports[idx++ % 3],
				path: target.pathname,
				method: opts.method,
				headers: {
					...opts.headers,
					host: target.host,
					origin: target.origin,
					"x-forwarded-for": peer,
					"x-vercel-forwarded-for": mirror,
					"x-real-ip": second,
					"x-peer-token": "forged",
					"x-peer-window": "forged",
					"x-quota-scope": "forged",
					"x-disable-rate-limit": "true",
				},
			});
			const ready = once(req, "response");
			req.end(opts.body);
			const [response] = await ready;
			let body = "";
			for await (const chunk of response) body += chunk;
			assert.doesNotMatch(body, /192\.0\.2\.|forged/);
			assert.equal(response.headers["x-peer-token"], undefined);
			return new Response(body, {
				status: response.statusCode,
				headers: response.headers,
			});
		};
	}
	const probe = () =>
		send(
			first,
			first,
			ports[0],
		)("https://zerocost.tgoliveira11.tech/v1/design", {
			method: "POST",
			body: "{}",
			headers: { "content-type": "application/json" },
		});
	const bad = await send(first, second)(
		"https://zerocost-mcp.vercel.app/v1/design",
		{ method: "POST", body: "{}" },
	);
	assert.equal(bad.status, 403);
	assert.equal(bad.headers.has("x-quota-scope"), false);
	assert.equal(calls, 0);
	const rows = [];
	await check(
		"--primary",
		String(at),
		sha,
		send(first),
		() => now,
		async (ms) => {
			if (now < at && now + ms > at)
				await check(
					"--independent",
					String(at),
					sha,
					send(second),
					() => now,
					async (wait) => {
						now += wait;
					},
					(row) => rows.push(row),
				);
			now = rows.length ? at + 8000 : now + ms;
		},
		(row) => rows.push(row),
	);
	assert.deepEqual(
		rows.map((x) => x.status),
		[...Array(10).fill(200), 429, 200, 429],
	);
	assert.equal(calls, 13);
	assert.equal(tokens.size, 2);
	assert.equal(apply({ action: "status", sha }).state.tools, 11);
	for (const value of ["", "false", "direct-vercel-v2"]) {
		process.env.ZEROCOST_PEER_POLICY = value;
		assert.equal((await probe()).status, 503);
	}
	delete process.env.ZEROCOST_PEER_POLICY;
	assert.equal((await probe()).status, 503);
	process.env.ZEROCOST_PEER_POLICY = "direct-vercel-v1";
	process.env.VERCEL_ENV = "preview";
	assert.equal((await probe()).status, 503);
	process.env.VERCEL_ENV = "production";
	delete process.env.ZEROCOST_PEER_KEY;
	assert.equal((await probe()).status, 503);
	assert.equal(calls, 13);
});
