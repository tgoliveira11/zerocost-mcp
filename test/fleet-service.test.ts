import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	chmodSync,
	existsSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	symlinkSync,
} from "node:fs";
import { request, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openLedger } from "../scripts/fleet-ledger.ts";
import { serve } from "../scripts/fleet-service.ts";

const token = "a".repeat(64);
const id = "b".repeat(32);
function send(
	server: Server,
	path = "/reserve/read",
	extra: Record<string, string | string[]> = {},
	method = "POST",
	body = "",
) {
	const addr = server.address();
	assert.ok(addr && typeof addr !== "string");
	assert.equal(addr.address, "127.0.0.1");
	const { port } = addr;
	return new Promise<{
		code?: number;
		echo?: string;
		cache?: string;
		body: string;
	}>((resolve, reject) => {
		const req = request(
			{
				hostname: "127.0.0.1",
				port,
				path,
				method,
				headers: {
					authorization: `Bearer ${token}`,
					"x-reservation-id": id,
					...extra,
				},
				signal: AbortSignal.timeout(3000),
			},
			(res) => {
				let text = "";
				res.on("data", (chunk) => {
					text += chunk;
				});
				res.on("error", reject);
				res.on("end", () =>
					resolve({
						code: res.statusCode,
						echo: res.headersDistinct["x-reservation-id"]?.[0],
						cache: res.headers["cache-control"],
						body: text,
					}),
				);
			},
		);
		req.on("error", reject);
		req.end(body);
	});
}
const deny = { code: 503, cache: "no-store", echo: undefined, body: "" };
const allow = { ...deny, code: 204, echo: id };

test("ZC-155 ZC-244 loopback reserves only authenticated, empty and anonymous requests", async () => {
	const calls: string[] = [];
	const ledger = {
		reserve(kind: string) {
			calls.push(kind);
			if (kind === "other") throw new Error("private");
			return kind === "read";
		},
	};
	for (const bad of ["", token.toUpperCase(), token.slice(1)])
		await assert.rejects(serve(ledger, bad));
	await using server = await serve(ledger, token);
	for (const path of [
		"/recover",
		"/ingest",
		"/status",
		"/reserve/read?secret",
		"/reserve/unknown",
	])
		assert.deepEqual(await send(server, path), deny);
	for (const headers of [
		{ authorization: "" },
		{ authorization: `Bearer ${"c".repeat(64)}` },
		{ authorization: [`Bearer ${token}`, `Bearer ${token}`] },
		{ "x-reservation-id": id.toUpperCase() },
		{ "x-reservation-id": [id, id] },
		{ "x-reservation-id": "" },
		{ "x-forwarded-for": "127.0.0.1" },
		{ cookie: "private" },
		{ "x-private": "secret" },
	] as Record<string, string | string[]>[])
		assert.deepEqual(await send(server, undefined, headers), deny);
	assert.deepEqual(await send(server, undefined, {}, "GET"), deny);
	assert.deepEqual(await send(server, undefined, {}, "POST", "private"), deny);
	assert.deepEqual(calls, []);
	assert.deepEqual(await send(server), allow);
	assert.deepEqual(await send(server, "/reserve/export"), deny);
	assert.deepEqual(await send(server, "/reserve/other"), deny);
	assert.deepEqual(calls, ["read", "export", "other"]);
});

function fixture(epoch: number, periodEnd: number) {
	const observedAt = Date.now();
	const group = (names: string) =>
		Object.fromEntries(
			names
				.split(" ")
				.map((name) => [name, { limit: 10000, used: 0, cost: 1 }]),
		);
	return {
		scope: "fleet",
		approved: true,
		measured: true,
		epoch,
		observedAt,
		expiresAt: observedAt + 240000,
		periodEnd,
		resources: group(
			"compute requests transfer logging telemetry storage automation shared",
		),
		exports: group("points compute queryBytes shared"),
	};
}

test("ZC-155 ZC-244 owner-only CLI and live loopback connection share one persistent ledger", async (t) => {
	const directory = realpathSync(mkdtempSync(join(tmpdir(), "fleet-")));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const file = join(directory, "ledger.db");
	const cli = (command: string, input = "", args: string[] = [], path = file) =>
		spawnSync(
			process.execPath,
			["scripts/fleet-service.ts", command, path, ...args],
			{ input, encoding: "utf8", timeout: 5000, env: {} },
		);
	for (const command of ["status", "ingest", "recover", "serve"])
		assert.equal(
			cli(
				command,
				"",
				command === "recover"
					? ["1", "2"]
					: command === "serve"
						? ["3333"]
						: [],
			).status,
			1,
		);
	assert.equal(existsSync(file), false);
	assert.equal(cli("init").status, 0);
	assert.equal(cli("init").status, 1);
	const link = join(directory, "alias");
	symlinkSync(file, link);
	assert.equal(cli("status", "", [], link).status, 1);
	chmodSync(file, 0o644);
	assert.equal(cli("status").status, 1);
	chmodSync(file, 0o600);
	assert.equal(cli("status").status, 0);
	const ledger = openLedger(file);
	t.after(() => ledger.close());
	await using server = await serve(ledger, token);
	assert.deepEqual(await send(server), deny);
	assert.equal(cli("status").status, 0);
	const periodEnd = Date.now() + 3600000;
	for (const epoch of [1, 2])
		assert.equal(
			cli("ingest", JSON.stringify(fixture(epoch, periodEnd))).status,
			0,
		);
	assert.equal(cli("recover", "", ["1", "2"]).status, 0);
	for (const kind of ["read", "other", "export"])
		assert.deepEqual(await send(server, `/reserve/${kind}`), allow);
	assert.equal(cli("ingest", "{malformed").status, 1);
	assert.deepEqual(await send(server), deny);
});
