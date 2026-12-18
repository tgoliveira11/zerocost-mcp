import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { endpoint } from "../examples/public-base.mjs";
import {
	candidate,
	release,
	validate,
} from "../scripts/registry-candidate.mjs";

test("ZC-208 exact release maps to a remote-only offline review fixture", () => {
	const value = JSON.parse(
		readFileSync(new URL("../docs/distribution/server.json", import.meta.url)),
	);
	assert.deepEqual(value, candidate(release));
	assert.equal(validate(value), true);
	assert.equal(value.version, "1.9.0-rc.1");
	assert.equal(value.remotes[0].url, endpoint);
	assert.equal("packages" in value, false);
	assert.throws(() => validate(value, Buffer.from("{}")), /schema/);
});
test("ZC-208 reject unreviewed identity, transport, fields or release", () => {
	for (const mutation of [
		(v) => (v.name = "io.github.another/zerocost-mcp"),
		(v) => (v.version = "latest"),
		(v) => (v.$schema = "https://example.org/latest"),
		(v) => (v.remotes[0].type = "sse"),
		(v) => (v.remotes[0].url += "?token=example"),
		(v) => (v.remotes[0].headers = []),
		(v) => (v.repository.url += ".invalid"),
		(v) => (v.packages = []),
	]) {
		const v = candidate(release);
		mutation(v);
		assert.throws(() => validate(v));
	}
	for (const k of Object.keys(release))
		assert.throws(() => candidate({ ...release, [k]: null }));
});
