import assert from "node:assert/strict";
import { test } from "node:test";
import { admission } from "../src/admission.ts";
import { startHttp } from "../src/http.ts";
import { resourcePolicy } from "../src/resources.ts";

test("ZC-154 independent fixed windows do not imply a fleet limit", () => {
	let time = 0;
	const instances = Array.from({ length: 3 }, () => admission({}, () => time));
	for (const tick of [0, 60000]) {
		time = tick;
		let total = 0;
		for (const a of instances) {
			for (let i = 0; i < 60; i++) if (!a.request()) total++;
			assert.ok(a.request());
		}
		assert.equal(total, 180);
	}
});
const resources = {
	requests: 0,
	compute: 0,
	transfer: 0,
	logging: 0,
	storage: 0,
	telemetry: 0,
	automation: 0,
	shared: 0,
};
const sample = {
	observedAt: 1,
	expiresAt: 50,
	approved: true,
	measured: true,
	resources,
};
test("ZC-155 pressure thresholds, unavailable readings and manual recovery", () => {
	let time = 2;
	const current = structuredClone(sample);
	const policy = resourcePolicy(
		() => current,
		() => time,
		[1, 2, 3],
	);
	assert.equal(policy.state(), "normal");
	current.resources.shared = 1;
	assert.equal(policy.allows("validate_architecture"), false);
	assert.equal(policy.allows("estimate_quota"), true);
	current.resources.shared = 2;
	assert.equal(policy.allows("estimate_quota"), false);
	assert.equal(policy.allows("get_plan"), true);
	current.resources.shared = 3;
	assert.equal(policy.allows("get_plan"), false);
	assert.equal(policy.recover(), false);
	current.resources.shared = 0;
	assert.equal(policy.state(), "suspended");
	assert.equal(policy.recover(), false);
	assert.equal(policy.state(), "recovery");
	assert.equal(policy.allows("get_plan"), false);
	assert.equal(policy.recover(), true);
	assert.equal(policy.state(), "normal");
	time = 50;
	assert.equal(policy.state(), "suspended");
	for (const bad of [
		undefined,
		{ ...sample, approved: false },
		{ ...sample, measured: false },
		{ ...sample, resources: {} },
	])
		assert.equal(
			resourcePolicy(
				() => bad,
				() => 2,
			).state(),
			"suspended",
		);
	assert.throws(() =>
		resourcePolicy(
			() => sample,
			() => 2,
			[3, 2, 1],
		),
	);
});
test("ZC-155 rejected work has guidance and no calculation", async (t) => {
	const server = await startHttp(
		0,
		{},
		resourcePolicy(() => undefined),
	);
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	const a = server.address();
	assert.ok(a && typeof a !== "string");
	const r = await fetch(`http://127.0.0.1:${a.port}/v1/quota`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: "{}",
	});
	assert.equal(r.status, 503);
	assert.deepEqual(await r.json(), { error: "RESOURCE_LIMIT_USE_OFFLINE_CLI" });
});
