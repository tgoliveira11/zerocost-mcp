import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test, { type TestContext } from "node:test";
import { reserveOperation, sharedPeer } from "../src/fleet.ts";

const sha = "a".repeat(40),
	token = "b".repeat(64),
	key = "c".repeat(64),
	ip = "[::ffff:c000:201]",
	now = 1800000000000;
const tool = "get_catalog_status";
const denied = { status: 503, exportGranted: false };
function setup(t: TestContext) {
	const saved = process.env;
	t.after(() => {
		process.env = saved;
	});
	process.env = {
		VERCEL: "1",
		VERCEL_ENV: "production",
		VERCEL_GIT_COMMIT_REF: "vercel-production",
		VERCEL_GIT_COMMIT_SHA: sha,
		ZEROCOST_FLEET: "operations-v1",
		ZEROCOST_FLEET_ORIGIN: "https://zerocost-fleet.tgoliveira11.workers.dev",
		ZEROCOST_FLEET_SHA: sha,
		ZEROCOST_FLEET_TOKEN: token,
		ZEROCOST_PEER_KEY: key,
		ZEROCOST_PEER_POLICY: "direct-vercel-v1",
	};
	const sent: { url: string; init: RequestInit }[] = [];
	const reply = {
		status: 204,
		echo: true,
		headers: {} as Record<string, string>,
	};
	t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
		sent.push({ url, init });
		const headers = new Headers(init.headers);
		return new Response(null, {
			status: reply.status,
			headers: {
				...(reply.echo
					? { "x-reservation-id": headers.get("x-reservation-id") ?? "" }
					: {}),
				...reply.headers,
			},
		});
	});
	return { sent, reply };
}

test("ZC-151 minute pseudonym uses a separate Vercel-only key and canonical network address", (t) => {
	setup(t);
	const peer = sharedPeer(ip, now);
	// Known-answer vector computed independently with Python hmac.digest.
	assert.deepEqual(peer, {
		window: 30000000,
		token: "212e1ca90e8174f5d676207945ce845c2c59eb7ddf6995db522b14ac6d558fb4",
	});
	process.env.VERCEL_GIT_COMMIT_SHA = "d".repeat(40);
	process.env.VERCEL_URL = "example.invalid";
	process.env.ZEROCOST_FLEET_TOKEN = "e".repeat(64);
	assert.deepEqual(sharedPeer(ip, now + 59999), peer);
	assert.notEqual(sharedPeer(ip, now + 60000)?.token, peer.token);
	assert.notEqual(sharedPeer("[2001:db8::1]", now)?.token, peer.token);
	for (const value of [
		"",
		"192.0.2.1",
		"::1",
		"[::ffff:192.0.2.1]",
		"[2001:0db8::1]",
		"[::1%zone]",
		"[::1]:80",
	])
		assert.equal(sharedPeer(value, now), undefined);
	for (const time of [-1, 1.5, Number.NaN, Infinity])
		assert.equal(sharedPeer(ip, time), undefined);
	for (const invalid of ["", key.toUpperCase(), "e".repeat(64), "0"]) {
		process.env.ZEROCOST_PEER_KEY = invalid;
		assert.equal(sharedPeer(ip, now), undefined);
	}
	delete process.env.ZEROCOST_PEER_KEY;
	assert.equal(sharedPeer(ip, now), undefined);
});

test("ZC-151 shared reservations require acknowledgments and distinguish minute from daily limits", async (t) => {
	const { sent, reply } = setup(t);
	const peer = sharedPeer(ip, now);
	assert(peer);
	const ack = { "x-peer-policy": "shared-v1" };
	reply.headers = { ...ack, "x-export-granted": "1" };
	assert.deepEqual(await reserveOperation(tool, true, peer), {
		status: 204,
		exportGranted: true,
	});
	const { url, init } = sent[0];
	assert.equal(
		url,
		`${process.env.ZEROCOST_FLEET_ORIGIN}/operations/reserve/${tool}`,
	);
	assert.equal(init.body, undefined);
	assert.equal(init.redirect, "error");
	assert.equal(init.method, "POST");
	const headers = new Headers(init.headers);
	const id = headers.get("x-reservation-id");
	assert.match(id ?? "", /^[a-f0-9]{32}$/);
	assert.deepEqual(Object.fromEntries(headers), {
		authorization: `Bearer ${token}`,
		"x-peer-token": peer.token,
		"x-peer-window": "30000000",
		"x-reservation-id": id,
		"x-release-sha": sha,
		"x-reserve-export": "1",
	});
	for (const status of [204, 429]) {
		reply.status = status;
		const malformed: Record<string, string>[] = [
			{},
			{ "x-peer-policy": "shared-v2" },
			{ ...ack, "x-peer-token": peer.token },
			{ ...ack, "x-peer-retry": "01" },
			{ ...ack, "x-export-granted": "1" },
			{ ...ack, "x-reservation-id": "stale" },
		];
		for (const extra of malformed) {
			reply.headers = extra;
			const count = sent.length;
			assert.deepEqual(await reserveOperation(tool, false, peer), denied);
			assert.equal(sent.length, count + 1);
		}
		reply.headers = ack;
		reply.echo = false;
		assert.deepEqual(await reserveOperation(tool, false, peer), denied);
		reply.echo = true;
	}
	assert.deepEqual(await reserveOperation(tool, false, peer), {
		status: 429,
		exportGranted: false,
	});
	for (const retry of [
		"",
		"0",
		"01",
		"1.5",
		"61",
		"1, 2",
		"-1",
		"1",
		"42",
		"60",
	]) {
		reply.headers = { ...ack, "x-peer-retry": retry };
		assert.deepEqual(
			await reserveOperation("control", false, peer),
			["1", "42", "60"].includes(retry)
				? { status: 429, exportGranted: false, peerRetry: Number(retry) }
				: denied,
		);
	}
	reply.status = 204;
	assert.deepEqual(await reserveOperation(tool, false, peer), denied);
	assert.deepEqual(await reserveOperation("export", false), denied);
});

test("ZC-151 pinned build enforces peer coverage on tools and control only", async (t) => {
	const { sent, reply } = setup(t);
	// Apply the build marker in memory without writing an artifact or making a network request.
	const source = readFileSync(
		new URL("../src/fleet.ts", import.meta.url),
		"utf8",
	)
		.replace("__ZEROCOST_PRODUCTION_REVISION__", sha)
		.replace(
			"./budgets.ts",
			new URL("../src/budgets.ts", import.meta.url).href,
		);
	const pinned: typeof import("../src/fleet.ts") = await import(
		`data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(source)).toString("base64")}`
	);
	const peer = sharedPeer(ip, now);
	assert(peer);
	for (const name of ["health", "export"])
		assert.deepEqual(await pinned.reserveOperation(name, false, peer), denied);
	for (const name of [tool, "control"]) {
		for (const bad of [
			undefined,
			{ ...peer, window: -1 },
			{ ...peer, window: 1.5 },
			{ ...peer, token: key },
			{ ...peer, token: "192.0.2.1" },
		])
			assert.deepEqual(await pinned.reserveOperation(name, false, bad), denied);
	}
	delete process.env.ZEROCOST_PEER_POLICY;
	assert.deepEqual(await pinned.reserveOperation(tool, false, peer), denied);
	process.env.ZEROCOST_PEER_POLICY = "direct-vercel-v1";
	process.env.ZEROCOST_PEER_KEY = token;
	assert.deepEqual(await pinned.reserveOperation(tool, false, peer), denied);
	process.env.ZEROCOST_PEER_KEY = key;
	assert.equal(sent.length, 0);
	for (const name of ["health", "export"]) {
		assert.equal((await pinned.reserveOperation(name, false)).status, 204);
		const headers = new Headers(sent.at(-1)?.init.headers);
		assert(!headers.has("x-peer-token") && !headers.has("x-peer-window"));
	}
	reply.headers = { "x-peer-policy": "shared-v1" };
	for (const name of [tool, "control"])
		assert.equal(
			(await pinned.reserveOperation(name, false, peer)).status,
			204,
		);
});

test("ZC-151 key collision prevents even unkeyed requests from leaving the process", async (t) => {
	const { sent } = setup(t);
	process.env.ZEROCOST_PEER_KEY = token;
	for (const name of ["health", "export"])
		assert.deepEqual(await reserveOperation(name, false), denied);
	assert.equal(sent.length, 0);
});
