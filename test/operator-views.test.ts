import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { operatorViews, privateViews } from "../scripts/operator-views.ts";

const start = "2026-12-17T00:00:00.000Z",
	end = "2026-12-18T00:00:00.000Z";
const full = {
	eligible: 4,
	every: 1,
	selected: 4,
	completed: 4,
	pending: 0,
	dropped: 0,
};

test("ZC-252 offline interval labels and independent sample denominators", () => {
	const run = spawnSync(
		process.execPath,
		["scripts/operator-views.ts", start, end],
		{ encoding: "utf8" },
	);
	assert.equal(run.status, 0);
	const view = JSON.parse(run.stdout);
	assert.deepEqual(view.interval, { startInclusive: start, endExclusive: end });
	assert.equal(view.platform.requests, 8);
	assert.equal(view.platform.errors5xx, 1);
	assert.equal(view.admission.attempts, 4);
	assert.equal(view.admission.errorRatio, 0.25);
	assert.equal(view.admission.rejectionRatio, 0.5);
	assert.equal(view.application.coverage.partial, true);
	assert.deepEqual(view.application.latency, {
		unit: "ms",
		n: 4,
		p50: 4,
		p95: 16,
		p99: 16,
	});
	assert.deepEqual(view.application.responseSize, {
		unit: "bytes",
		n: 4,
		p50: 128,
		p95: 512,
		p99: 512,
	});
	assert.equal(view.quota, null);
});

test("ZC-252 missing measurements stay null and transport cannot enter latency", () => {
	const event = { protocol: "rest", tool: "get_plan", outcome: "success" };
	const r = operatorViews(start, end, {
		platform: { requests: 0, errors5xx: 0 },
		application: {
			coverage: full,
			rows: [
				event,
				{ ...event, durationMs: 0 },
				{ ...event, durationMs: 5 },
				{
					protocol: "rest",
					tool: "transport",
					status: 429,
					outcome: "limited",
				},
			],
		},
	});
	assert.equal(r.application?.latency.n, 2);
	assert.equal(r.application?.latency.p50, 0);
	assert.equal(r.application?.responseSize.p95, null);
	assert.equal(r.admission, null);
	assert.equal(r.platform?.requests, 0);
});

test("ZC-252 no hosted queries or leak of unapproved fields", () => {
	assert.throws(() => operatorViews(end, start), /INVALID_INTERVAL/);
	const v = operatorViews(start, end, {
		platform: { requests: 1, errors5xx: 0, token: "secret" },
		application: { rows: [{ raw: "secret" }], coverage: full },
		trustedPages: [],
	});
	assert.equal(v.hostedQueries, "disabled");
	assert.equal(v.platform, null);
	assert.equal(v.application, null);
	assert.equal(v.quota?.quality, null);
	assert.doesNotMatch(JSON.stringify(v), /secret|https?:/);
});

test("ZC-247 ZC-248 ZC-252 verified private window, isolated populations and invalid batch rejection", () => {
	const data = {
		start,
		end,
		terminal: {
			rows: [200, 429, 503, 400].map((status) => ({ status })),
			coverage: full,
		},
	};
	const view = privateViews(start, end, data);
	assert.equal(view.mode, "private-offline");
	assert.equal(view.admission?.limited429, 1);
	assert.equal(view.admission?.unavailable503, 1);
	assert.equal(view.application, null);
	assert.equal(view.quota, null);
	for (const bad of [
		{ ...data, start: end },
		{ ...data, ip: "private" },
		{ ...data, trustedPages: [{}] },
		{ ...data, terminal: { ...data.terminal, rows: [] } },
	])
		assert.throws(() => privateViews(start, end, bad));
});

test("ZC-252 private CLI refuses hosted, CI and public directories", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "zc-view-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const path = join(dir, "input.json");
	const packet = { start, end, platform: { requests: 12, errors5xx: 2 } };
	writeFileSync(path, JSON.stringify(packet), { mode: 0o600 });
	const run = (env: NodeJS.ProcessEnv, file = path) =>
		spawnSync(
			process.execPath,
			["scripts/operator-views.ts", start, end, "--private", file],
			{ encoding: "utf8", env },
		);
	const ok = run({});
	assert.equal(ok.status, 0);
	assert.equal(JSON.parse(ok.stdout).platform.requests, 12);
	const denied = [
		run({ CI: "" }),
		run({ VERCEL_URL: "x" }),
		run({}, "input.json"),
	];
	chmodSync(dir, 0o755);
	denied.push(run({}));
	for (const result of denied) {
		assert.equal(result.status, 1);
		assert.equal(result.stdout, "");
		assert.ok(!result.stderr.includes(path));
	}
	assert.throws(() => privateViews(start, end, { ...packet, canary: true }), {
		message: "INVALID_BATCH",
	});
});
