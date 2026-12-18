import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { check } from "../scripts/peer-check.mjs";

const sha = "a".repeat(40);
const minute = 1800000000000;
const at = minute + 40000;
function fixture(role, modify = () => {}) {
	let t = minute - 65000;
	const rows = [],
		requests = [];
	async function send(url, options) {
		requests.push({ url, options });
		const limited = requests.length > 10;
		const info = {
			status: limited ? 429 : 200,
			headers: {
				"x-quota-scope": "shared-v1",
				"x-quota-release": sha,
				...(limited
					? { "retry-after": String(Math.ceil((minute + 60000 - t) / 1000)) }
					: {}),
			},
			body: limited
				? { error: "RATE_LIMITED" }
				: { result: { data: "private" } },
		};
		t += 200;
		modify(info, requests.length);
		return Response.json(info.body, {
			status: info.status,
			headers: info.headers,
		});
	}
	const run = (when = String(at), revision = sha) =>
		check(
			role,
			when,
			revision,
			send,
			() => t,
			async (ms) => {
				t += ms;
			},
			(row) => rows.push(row),
		);
	return {
		run,
		rows,
		requests,
		at: (value) => {
			t = value;
		},
	};
}

test("ZC-151 two fixed origins bracket one independent design call within a single UTC minute", async () => {
	const a = fixture("--primary"),
		b = fixture("--independent");
	await a.run();
	await b.run();
	assert.equal(a.requests.length, 12);
	assert.equal(b.requests.length, 1);
	assert.equal(a.rows[0].start, minute + 3000);
	assert.equal(b.rows[0].start, minute + 40000);
	assert.equal(a.rows[11].start, minute + 48000);
	assert.ok(
		a.rows[10].end < b.rows[0].start && b.rows[0].end < a.rows[11].start,
	);
	assert.deepEqual(
		a.rows.slice(-2).map((r) => [r.status, r.retrySeconds]),
		[
			[429, 55],
			[429, 12],
		],
	);
	assert.equal(b.requests[0].url, "https://zerocost-mcp.vercel.app/v1/design");
	for (const [i, req] of a.requests.entries()) {
		assert.equal(
			req.url,
			i === 11
				? "https://zerocost-mcp.vercel.app/v1/design"
				: `https://zerocost.tgoliveira11.tech${i === 10 ? "/mcp" : "/v1/design"}`,
		);
		if (i === 10)
			assert.equal(
				JSON.parse(req.options.body).params.name,
				"design_zero_cost_stack",
			);
	}
	for (const { options } of [...a.requests, ...b.requests]) {
		assert.equal(options.method, "POST");
		assert.equal(options.redirect, "error");
		assert.deepEqual(
			Object.keys(options.headers).sort(),
			options.headers["x-disable-rate-limit"]
				? ["accept", "content-type", "x-disable-rate-limit"]
				: ["accept", "content-type"],
		);
	}
	for (const row of [...a.rows, ...b.rows]) assert.equal(row.failure, null);
});

test("ZC-151 missing scope or wrong release aborts on any response with sanitized evidence", async () => {
	for (const role of ["--primary", "--independent"]) {
		for (const index of role === "--primary" ? [1, 6, 11, 12] : [1]) {
			for (const field of ["scope", "release"]) {
				const f = fixture(role, (data, i) => {
					if (index !== i) return;
					if (field === "scope") delete data.headers["x-quota-scope"];
					else data.headers["x-quota-release"] = "b".repeat(40);
				});
				await assert.rejects(f.run());
				assert.equal(f.requests.length, index);
				const row = f.rows.at(-1);
				assert.equal(row.status, index > 10 ? 429 : 200);
				assert.equal(row.failure, field);
				assert.doesNotMatch(
					JSON.stringify(f.rows),
					/private|https?:|quota-|[ab]{40}/,
				);
			}
		}
	}
});

test("ZC-151 stops without retry on unrelated denial, bad retry boundary or network failure", async () => {
	for (const [failure, modify] of [
		[
			"network",
			() => {
				throw Error("private");
			},
		],
		[
			"status",
			(d) => {
				d.status = 503;
			},
		],
		[
			"retry",
			(d) => {
				delete d.headers["retry-after"];
			},
		],
		[
			"retry",
			(d) => {
				d.headers["retry-after"] = "60";
			},
		],
		[
			"payload",
			(d) => {
				d.body = { error: "CONCURRENCY_LIMITED" };
			},
		],
	]) {
		const f = fixture("--primary", (data, i) => {
			if (i === 11) modify(data);
		});
		await assert.rejects(f.run());
		assert.equal(f.requests.length, 11);
		assert.equal(f.rows.at(-1).failure, failure);
		assert.doesNotMatch(JSON.stringify(f.rows), /private|CONCURRENCY_LIMITED/);
	}
});

test("ZC-151 invalid clock slots, revision and role cannot initiate requests", async () => {
	for (const role of ["--primary", "--independent", "--other"]) {
		const f = fixture(role);
		await assert.rejects(f.run(String(at + 1)));
		await assert.rejects(f.run(String(at), sha.toUpperCase()));
		await assert.rejects(f.run(String(at + 60000)));
		f.at(at + 1);
		await assert.rejects(f.run());
		assert.equal(f.requests.length, 0);
	}
	const workflow = readFileSync(".github/workflows/peer-check.yml", "utf8");
	assert.match(workflow, /github\.sha == inputs\.approved_sha/);
	assert.match(workflow, /APPROVED_MAIN_SHA: \$\{\{ github\.sha \}\}/);
	assert.match(workflow, /github\.run_attempt == 1/);
	assert.doesNotMatch(
		workflow,
		/--primary|secrets|: write|workflow_run|workflow_call|schedule:/,
	);
});
