import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import queue from "../data/source-queue.json" with { type: "json" };
import { callTool } from "../src/discovery.ts";
import { estimates } from "../src/estimates.ts";
import { parseReferenceCatalog } from "../src/release.ts";

const bytes = readFileSync("data/references.json");
const catalog = parseReferenceCatalog(bytes);
test("merged references cover the full seed and add providers without a fixed count", () => {
	for (const q of queue)
		assert.ok(catalog.plans.some((p) => p.provider === q.name));
	const report = callTool(catalog, "get_catalog_status", {});
	assert.equal(report.synthetic, false);
	assert.match(report.warnings.join(" "), /licenses/);
	for (const p of catalog.plans) {
		assert.equal(p.source.rights, "pending");
		assert.equal(p.source.reviewer, null);
		const url = new URL(p.source.url);
		assert.equal(url.protocol, "https:");
		assert.ok(!url.hash && !url.username && !url.password);
	}
});
test("automatic references paginate all rows and match new providers without an allowlist", () => {
	const template = catalog.plans[0];
	const plans = Array.from({ length: 1100 }, (_, i) => ({
		...template,
		id: "generated-" + i,
		provider: "Generated " + i,
		rules: [{ ...template.rules[0], id: "rule-" + i }],
	}));
	const c = parseReferenceCatalog(
		Buffer.from(JSON.stringify({ version: "2026.1.1", plans })),
	);
	const r = plans[0].rules[0];
	const scenarios = [
		{
			provider: "Generated 1099",
			metric: r.metric,
			unit: r.unit,
			window: r.window,
			scope: r.scope,
			usage: "0",
		},
	];
	const first = estimates(c, { scenarios });
	assert.equal(first.providers[0].basis, "REFERENCE_ONLY");
	assert.equal(first.providers[0].reference_difference, r.limit);
	assert.ok(first.next_cursor);
	assert.throws(() => estimates(c, { cursor: first.next_cursor ?? undefined }));
	const seen = new Set<string>();
	let cursor: string | undefined;
	do {
		const result = callTool(c, "estimate_quota", { scenarios, cursor }).result;
		assert.ok("providers" in result);
		for (const row of result.providers) {
			assert.ok(!seen.has(row.provider));
			seen.add(row.provider);
		}
		cursor = result.next_cursor ?? undefined;
	} while (cursor);
	assert.equal(seen.size, plans.length);
});
