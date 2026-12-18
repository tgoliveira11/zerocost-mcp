import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { hostedResourcePolicy } from "../src/hosted-resources.ts";
import { createHostedHandler } from "../src/http.ts";

function fixture(epoch = 1, shared = 0) {
	return {
		scope: "fleet",
		epoch,
		approved: true,
		measured: true,
		observedAt: epoch,
		expiresAt: 50,
		resources: {
			shared,
			automation: 0,
			storage: 0,
			telemetry: 0,
			logging: 0,
			requests: 0,
			compute: 0,
			transfer: 0,
		},
	};
}
test("ZC-155 invalid fleet evidence closes work before dispatch", () => {
	for (const patch of [
		{ scope: "instance" },
		{ scope: undefined },
		{ approved: false },
		{ measured: false },
		{ expiresAt: 10 },
		{ expiresAt: 300_002 },
		{ observedAt: 11 },
		{ resources: {} },
		{ epoch: 0 },
		{ extra: true },
	]) {
		const policy = hostedResourcePolicy(
			() => ({ ...fixture(), ...patch }),
			() => 10,
		);
		assert.equal(policy.state(), "suspended");
		assert.equal(policy.allows("get_catalog_status"), false);
	}
	for (const source of [
		() => undefined,
		() => {
			throw Error("unavailable");
		},
	]) {
		assert.equal(hostedResourcePolicy(source, () => 10).state(), "suspended");
	}
	const p = hostedResourcePolicy(
		() => ({ ...fixture(), expiresAt: 300_001 }),
		() => 300_000,
	);
	assert.equal(p.state(), "normal");
});
test("ZC-155 alert preserves normal admission and restriction admits discovery only", () => {
	for (const key of Object.keys(fixture().resources)) {
		let current = fixture();
		const p = hostedResourcePolicy(
			() => current,
			() => current.epoch,
		);
		for (const [i, amount] of [6999, 7000, 8499, 8500, 9499, 9500].entries()) {
			current = fixture(i + 1);
			Object.assign(current.resources, { [key]: amount });
			assert.equal(
				p.state(),
				["normal", "alert", "alert", "restricted", "restricted", "suspended"][
					i
				],
			);
			assert.equal(p.allows("get_catalog_status"), i < 5);
			for (const op of [
				"estimate_quota",
				"validate_architecture",
				"design_zero_cost_stack",
				"unknown",
			])
				assert.equal(p.allows(op), i < 3);
		}
		current = fixture(7);
		assert.equal(p.recover(), false);
		current = fixture(8);
		assert.equal(p.recover(), false);
		assert.equal(p.state(), "suspended");
	}
});
test("ZC-155 recovery requires two fresh increasing readings after the last fault and specific owner authorization", () => {
	let current = fixture(1, 9500),
		time = 1;
	const pairs: number[][] = [];
	const p = hostedResourcePolicy(
		() => current,
		() => time,
		(a, b) => {
			pairs.push([a, b]);
			return a === 6 && b === 7;
		},
	);
	assert.equal(p.state(), "suspended");
	current = fixture(1);
	assert.equal(p.recover(), false);
	time = 2;
	current = { ...fixture(2), expiresAt: 3 };
	assert.equal(p.recover(), false);
	time = 3;
	current = fixture(3);
	assert.equal(p.recover(), false);
	current = { ...fixture(4), observedAt: 3 };
	assert.equal(p.recover(), false);
	time = 5;
	current = fixture(5);
	assert.equal(p.recover(), false);
	time = 6;
	current = fixture(6);
	assert.equal(p.recover(), false);
	time = 7;
	current = fixture(7);
	assert.equal(p.allows("get_catalog_status"), false);
	assert.deepEqual(pairs, [[3, 5]]);
	assert.equal(p.recover(), true);
	assert.equal(p.state(), "normal");
	time = 6;
	assert.equal(p.state(), "suspended");
});
test("ZC-155 two hosted loopback handlers share suspension and require two authorized epochs", async (t) => {
	let sample: ReturnType<typeof fixture> | undefined = fixture(1, 9500);
	let clock = 1;
	const guard = hostedResourcePolicy(
		() => sample,
		() => clock,
		(a, b) => a === 4 && b === 5,
	);
	const key = "VERCEL_URL",
		saved = process.env[key];
	t.after(() => {
		if (saved === undefined) delete process.env[key];
		else process.env[key] = saved;
	});
	const hosts = [];
	for (let i = 0; i < 2; i++) {
		const handler = createHostedHandler({ guard });
		const server = createServer(handler.serve);
		server.listen(0, "127.0.0.1");
		await once(server, "listening");
		t.after(async () => {
			server.closeAllConnections();
			server.close();
			await handler.close();
		});
		const address = server.address();
		assert.ok(address && typeof address !== "string");
		hosts.push(`127.0.0.1:${address.port}`);
	}
	async function check(host: string, expected: number, post = false) {
		process.env[key] = host;
		const response = await fetch(
			`http://${host}/v1/${post ? "quota" : "catalog/status"}`,
			{
				...(post
					? {
							method: "POST",
							headers: { "content-type": "application/json" },
							body: "{}",
						}
					: {}),
				signal: AbortSignal.timeout(3000),
			},
		);
		assert.equal(response.status, expected);
		if (expected === 503)
			assert.deepEqual(await response.json(), {
				error: "RESOURCE_LIMIT_USE_OFFLINE_CLI",
			});
		else await response.arrayBuffer();
	}
	await check(hosts[0], 503);
	clock = 2;
	sample = fixture(2);
	await check(hosts[1], 503);
	assert.equal(guard.recover(), false);
	clock = 3;
	sample = fixture(3);
	assert.equal(guard.recover(), false);
	await check(hosts[0], 503);
	clock = 4;
	sample = fixture(4);
	assert.equal(guard.recover(), false);
	clock = 5;
	sample = fixture(5);
	assert.equal(guard.recover(), true);
	for (const host of hosts) await check(host, 200);
	clock = 6;
	sample = fixture(6, 8500);
	for (const host of hosts) {
		await check(host, 200);
		await check(host, 503, true);
	}
	clock = 50;
	await check(hosts[0], 503, true);
	sample = undefined;
	await check(hosts[1], 503);
	sample = { ...fixture(7), observedAt: 50, expiresAt: 60_050 };
	for (const host of hosts) await check(host, 503, true);
});

test("ZC-155 observations must postdate missing, revoked, inconsistent or unsafe evidence", () => {
	for (const fault of [
		undefined,
		{ ...fixture(1), approved: false },
		fixture(1, 9500),
		fixture(1, 8500),
	]) {
		let clock = 100;
		let current = fault && { ...fault, expiresAt: 300 };
		const approved: number[][] = [];
		const p = hostedResourcePolicy(
			() => current,
			() => clock,
			(a, b) => {
				approved.push([a, b]);
				return true;
			},
		);
		assert.notEqual(p.state(), "normal");
		for (const epoch of [1, 2, 100]) {
			current = { ...fixture(epoch), expiresAt: 300 };
			assert.equal(p.recover(), false);
		}
		assert.deepEqual(approved, []);
		clock = 101;
		current = { ...fixture(101), expiresAt: 300 };
		assert.equal(p.recover(), false);
		clock = 105;
		current = { ...fixture(101, 500), expiresAt: 300 };
		assert.equal(p.state(), "suspended");
		for (const epoch of [102, 103, 105, 106, 107]) {
			clock = Math.max(clock, epoch);
			current = { ...fixture(epoch), expiresAt: 300 };
			assert.equal(p.recover(), epoch === 107);
		}
		assert.deepEqual(approved, [[106, 107]]);
	}
});
