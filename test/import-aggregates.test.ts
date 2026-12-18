import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	chmodSync,
	linkSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { importDay } from "../scripts/import-aggregates.ts";
import { parseReferenceCatalog } from "../src/release.ts";

const date = "2026-12-17",
	snapshot = parseReferenceCatalog(readFileSync("data/references.json")).digest;
const input = {
	schema: "operator-day-v1",
	date,
	snapshot,
	estimated: false,
	units: "UTC/ms/bytes/bp",
	http: {
		attempts: 8,
		accepted: 2,
		limited429: 2,
		unavailable503: 1,
		errors: 3,
		partial: true,
		responseBytes: 2048,
		latencyMs: [1, 2, 4],
	},
	quality: { eligible: 3, determinate: 2, unknown: 1, evidenceGap: 1 },
};
test("ZC-251 private importer normalizes one UTC day and rejects sensitive or insecure sources", (t) => {
	const prior = { ...process.env };
	delete process.env.CI;
	for (const k of Object.keys(process.env))
		if (k === "VERCEL" || k.startsWith("VERCEL_")) delete process.env[k];
	const dir = mkdtempSync(join(tmpdir(), "daily-"));
	t.after(() => {
		process.env = prior;
		rmSync(dir, { recursive: true, force: true });
	});
	const file = join(dir, "source"),
		other = join(dir, "other");
	const write = (x: unknown) =>
		writeFileSync(other, JSON.stringify(x), { mode: 0o600 });
	writeFileSync(file, JSON.stringify(input), { mode: 0o600 });
	const r = importDay(file, date, date);
	assert.equal(r.estimated, true);
	assert.equal(r.snapshot, snapshot);
	for (const text of [
		"3/8 (37.50%)",
		"2048",
		"1 / 2 / 4",
		"2/3 (66.67%)",
		"budget band | unavailable",
	])
		assert.ok(r.report.includes(text));
	const rejects = () =>
		assert.throws(() => importDay(other, date, date), {
			message: "PRIVATE_IMPORT_REJECTED",
		});
	for (const change of [
		{ snapshot: "0".repeat(64) },
		{ date: "2026-12-16" },
		{ units: "seconds" },
		{ monitor: { token: "canary" } },
		{ secret: "canary" },
		{ http: { ...input.http, token: "canary" } },
		{ http: { ...input.http, latencyMs: [4, 1, 2] } },
		{ http: { ...input.http, responseBytes: 1.5 } },
		{ http: { ...input.http, accepted: 7 } },
		{ quality: { ...input.quality, eligible: 4 } },
	]) {
		write({ ...input, ...change });
		rejects();
	}
	write("x".repeat(65537));
	rejects();
	write({ ...input, http: undefined, quality: undefined });
	const missing = importDay(other, date, "2026-12-18");
	assert.match(missing.report, /stale/);
	assert.match(missing.report, /Requests . unavailable/);
	assert.equal(missing.stale, true);
	assert.equal(missing.recoveryAuthorized, false);
	const resources = {
		compute: 0,
		requests: 0,
		transfer: 0,
		logging: 0,
		telemetry: 0,
		storage: 0,
		automation: 0,
		shared: 200,
	};
	for (const estimated of [true, false]) {
		write({
			...input,
			estimated,
			http: { ...input.http, partial: false },
			resources,
		});
		const today = importDay(other, date, date);
		assert.equal(today.estimated, estimated);
		assert.equal(today.recoveryAuthorized, false);
		if (estimated) assert.match(today.report, /budget band \| unavailable/);
		assert.match(
			importDay(other, date, "2026-12-18").report,
			/budget band \| unavailable/,
		);
	}
	assert.throws(() => importDay(file, date, "2026-12-16"));
	const alias = join(dir, "alias");
	linkSync(other, alias);
	rejects();
	rmSync(alias);
	chmodSync(dir, 0o755);
	rejects();
	chmodSync(dir, 0o700);
	process.env.VERCEL_URL = "";
	rejects();
	delete process.env.VERCEL_URL;
	process.env.CI = "";
	rejects();
	delete process.env.CI;
	write({ ...input, secret: "CANARY" });
	const failed = spawnSync(
		process.execPath,
		["scripts/import-aggregates.ts", date, date, other],
		{ encoding: "utf8" },
	);
	assert.equal(failed.status, 1);
	assert.equal(failed.stdout, "");
	assert.equal(failed.stderr.trim(), "Private aggregate input rejected.");
	assert.equal(JSON.parse(readFileSync(other, "utf8")).secret, "CANARY");
	chmodSync(other, 0o644);
	rejects();
	const link = join(dir, "link");
	symlinkSync(file, link);
	assert.throws(() => importDay(link, date, date));
	process.env.VERCEL = "1";
	assert.throws(() => importDay(file, date, date));
	assert.equal(readFileSync(file, "utf8"), JSON.stringify(input));
});
