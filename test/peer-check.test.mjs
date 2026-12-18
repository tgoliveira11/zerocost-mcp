import assert from "node:assert/strict";
import test from "node:test";
import { check } from "../scripts/peer-check.mjs";

const at = 1800000000000;
async function run(role, observed = true, late = false) {
	let t = at - (late ? -5000 : 70000);
	const rows = [];
	const requests = [];
	await check(
		role,
		String(at),
		async (rpc, limited, first) => {
			requests.push({ rpc, limited, first });
			return Response.json(
				limited ? { error: "RATE_LIMITED" } : { result: {} },
				{
					status: limited ? 429 : 200,
					headers: {
						"retry-after": "60",
						"x-zc-observed": observed ? "yes" : "no",
					},
				},
			);
		},
		() => t,
		async (ms) => {
			t += ms;
		},
		(row) => rows.push(row),
	);
	return { rows, requests };
}
test("ZC-151 independent and primary maximum 13, no redirects or repeated attempts", async () => {
	const a = await run("--primary"),
		b = await run("--independent");
	assert.equal(a.requests.length, 12);
	assert.equal(b.requests.length, 1);
	assert.equal(a.requests[0].first, true);
	assert.equal(a.requests[10].rpc, true);
	assert.deepEqual(
		a.rows.slice(-2).map((r) => r.status),
		[429, 429],
	);
	assert.ok(
		a.rows[10].end < b.rows[0].start && b.rows[0].end < a.rows[11].start,
	);
	for (const role of ["--primary", "--independent"]) {
		await assert.rejects(run(role, false));
		await assert.rejects(run(role, true, true));
	}
});
