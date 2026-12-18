import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadCatalog } from "../src/catalog.ts";
import { callTool } from "../src/discovery.ts";

const read = (file) =>
	readFileSync(
		new URL("../docs/distribution/" + file, import.meta.url),
		"utf8",
	);
test("ZC-215 captions equal transcript and retain the demonstrated limits and uncertainty", () => {
	const cues = read("demo.vtt");
	const transcript = read("demo.md")
		.split("## Text alternative and transcript")[1]
		.split("##")[0];
	for (const value of [cues, transcript]) {
		assert.ok(Buffer.byteLength(value) < 8192);
		assert.doesNotMatch(value, /https?:|@|Bearer|\/Users\/|\d+\.\d+\.\d+\.\d+/);
	}
	const spoken = cues
		.split("\n")
		.filter((line) => line !== "WEBVTT" && !line.includes("-->"))
		.join(" ")
		.trim()
		.replace(/\s+/g, " ");
	assert.equal(spoken, transcript.trim().replace(/\s+/g, " "));
	const args = JSON.parse(
		read("clients.md").split("```json\n")[1].split("\n")[0],
	);
	assert.ok(read("first-use.md").includes(JSON.stringify(args)));
	const v = callTool(loadCatalog(), "estimate_quota", args);
	assert.equal(v.synthetic, true);
	const result = v.result.providers.find((row) => row.provider === "Render");
	assert.equal(result.validation_required, true);
	for (const token of [
		result.limit,
		result.scenario.usage,
		result.remaining,
		result.basis,
		v.status,
		"Validate",
		"18 tools",
		"estimate_quota",
	]) {
		assert.ok(spoken.includes(token));
	}
});
