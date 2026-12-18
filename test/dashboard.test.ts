import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	chmodSync,
	mkdtempSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { dashboard, privateBatch } from "../scripts/dashboard.ts";

const date = "2026-12-17";
const traffic = {
	requests: 20,
	errors: 2,
	rejected: 3,
	latencyMs: [10, 30, 90],
	responseBytes: 2048,
};
const sample = {
	date,
	estimated: false,
	traffic,
	quality: { eligible: 5, determinate: 2, unknown: 3, evidenceGap: 1 },
	resources: {
		compute: 0,
		transfer: 200,
		storage: 0,
		requests: 0,
		shared: 8500,
		automation: 0,
		logging: 0,
		telemetry: 0,
	},
	monitor: {
		failed: true,
		durationMs: 25,
		failures: 1,
		termFailures: 0,
		discovered: 0,
	},
};
test("ZC-161 reconcile trusted aggregates, percentages and independent budget bands", () => {
	const output = dashboard(date, sample);
	for (const value of [
		"20 |",
		"2/20 (10.00%)",
		"3/20 (15.00%)",
		"10 / 30 / 90",
		"2048",
		"2/5 (40.00%)",
		"3/5 (60.00%)",
		"1/5 (20.00%)",
		"8500",
		"budget band | restricted",
		"Monitor | failed",
	])
		assert.ok(output.includes(value), value);
	for (const [shared, expected] of [
		[6999, "normal"],
		[7000, "alert"],
		[8499, "alert"],
		[8500, "restricted"],
		[9499, "restricted"],
		[9500, "suspended"],
	] as const) {
		assert.ok(
			dashboard(date, {
				...sample,
				resources: { ...sample.resources, shared },
			}).includes(`budget band | ${expected}`),
		);
	}
});
test("ZC-161 offline coverage and absent, stale, estimated and zero measurements", () => {
	const absent = dashboard(date);
	assert.match(absent, /Catalog-only rules \| \d+\/\d+/);
	assert.match(absent, /Requests \| unavailable/);
	assert.match(absent, /Monitor \| unobserved/);
	const zero = dashboard(date, {
		date,
		estimated: false,
		traffic: { requests: 0, responseBytes: 0, errors: 0, rejected: 0 },
	});
	assert.match(zero, /Requests \| 0/);
	assert.match(zero, /Errors \| unavailable/);
	const stale = dashboard("2026-12-18", sample);
	assert.match(stale, /Monitor \| stale/);
	assert.match(stale, /budget band \| unavailable/);
	const projected = dashboard(date, { ...sample, estimated: true });
	assert.match(projected, /same day · estimated/);
	assert.match(projected, /budget band \| unavailable/);
	assert.throws(() => dashboard("2026-12-16", sample));
	assert.throws(() =>
		dashboard(date, { ...sample, traffic: { ...traffic, errors: 20 } }),
	);
	assert.throws(() =>
		dashboard(date, { ...sample, quality: { ...sample.quality, unknown: 0 } }),
	);
	assert.throws(() => dashboard(date, { ...sample, secret: "canary" }));
});
test("ZC-161 private owner-only file, generic diagnostics and no hosted CLI", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "operator-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const path = join(dir, "canary");
	writeFileSync(path, JSON.stringify(sample), { mode: 0o600 });
	assert.deepEqual(privateBatch(path), sample);
	const link = join(dir, "link");
	symlinkSync(path, link);
	assert.throws(() => privateBatch(link));
	const run = (hosted: string) =>
		spawnSync(process.execPath, ["scripts/dashboard.ts", date, path], {
			encoding: "utf8",
			env: { VERCEL: hosted },
		});
	assert.match(run("").stdout, /2\/5/);
	assert.equal(run("1").status, 1);
	chmodSync(path, 0o644);
	assert.throws(() => privateBatch(path));
	const rejected = run("");
	assert.equal(rejected.stdout, "");
	assert.equal(rejected.stderr.trim(), "Private operator report unavailable.");
});

test("ZC-251 private input rejects duplicate members and escaped aliases at every depth", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "operator-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const path = join(dir, "batch");
	const write = (text: string) => writeFileSync(path, text, { mode: 0o600 });
	for (const text of [
		'{"estimated":true,"estimated":false}',
		String.raw`{"estimated":true,"\u0065stimated":false}`,
		String.raw`{"http":{"partial":true,"pa\u0072tial":false}}`,
		'{"groups":[{"key":{"hidden":"CANARY"},"key":0}]}',
		'{"CANARY":invalid}',
	]) {
		write(text);
		assert.throws(() => privateBatch(path), { message: "INVALID_REPORT" });
	}
	const batch = {
		"key:with:colons": [{ same: 'escape " : \\ : {}' }, { same: "12:30:00" }],
		nested: { "": null, same: "a:b" },
	};
	write(JSON.stringify(batch));
	assert.deepEqual(privateBatch(path), batch);
});
