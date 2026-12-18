import assert from "node:assert/strict";
import test from "node:test";
import { fixture, rehearse } from "../scripts/registry-rehearsal.mjs";

test("ZC-211 exact fixture produces one synthetic record, retries reconcile without writing", () => {
	const input = fixture();
	const first = rehearse(input, []);
	assert.equal(first.live, "HOLD");
	assert.equal(first.decision, "WOULD_CREATE");
	assert.deepEqual(first.records, [input.manifest]);
	const snapshot = structuredClone(first.records);
	for (const state of [null, undefined])
		assert.equal(rehearse(input, state).decision, "UNKNOWN");
	assert.equal(rehearse(input, snapshot).decision, "ALREADY_PRESENT");
	assert.deepEqual(rehearse(input, snapshot).records, []);
	assert.deepEqual(snapshot, first.records);
	for (const seen of [
		[{ ...input.manifest, version: "1.0.0" }],
		[{}],
		[...snapshot, ...snapshot],
	]) {
		const result = rehearse(input, seen);
		assert.equal(result.decision, "CONFLICT");
		assert.deepEqual(result.records, []);
	}
});
test("ZC-211 no draft, ordinary trigger, drift, failed gate or replay under changed scope", () => {
	for (const change of [
		...["push", "tag", "prepare", "pull_request", "failed"].map(
			(event) => (v) => (v.event = event),
		),
		(v) => (v.approval.sha = "other"),
		(v) => (v.approval.action = "publish"),
		(v) => (v.production.phase = "failed"),
		(v) => (v.production.alias = "other"),
		(v) => (v.manifest.remotes[0].url += ".invalid"),
		(v) => (v.github.draft = true),
		...Object.keys(fixture().github).map((key) => (v) => delete v.github[key]),
		...Object.keys(fixture().gates).map((key) => (v) => (v.gates[key] = false)),
	]) {
		const input = fixture();
		change(input);
		const result = rehearse(input, []);
		assert.equal(result.decision, "BLOCKED");
		assert.equal(result.live, "HOLD");
		assert.deepEqual(result.records, []);
	}
});
