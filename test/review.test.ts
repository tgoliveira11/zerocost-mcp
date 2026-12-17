import assert from "node:assert/strict";
import { test } from "node:test";
import {
	coverage,
	loadCatalog,
	parsePlans,
	planDigest,
	previewReview,
} from "../src/catalog.ts";

const example = loadCatalog().plans[0];
const candidates = Array.from({ length: 10 }, (_, i) => ({
	...example,
	id: `example-${i}`,
	provider: `Fixture ${i}`,
	source: {
		...example.source,
		url: "https://example.org/test",
		rights: "pending",
	},
	rules: [{ ...example.rules[0], id: `quota-${i}` }],
}));
const reviews = candidates.map((p) => ({
	planId: p.id,
	providerId: p.id,
	digest: planDigest(p),
	author: "fixture-author",
	reviewer: "fixture-reviewer",
	reviewedAt: "2026-12-01",
	decisionUrl: "https://example.org/decision",
	collectionBasis: "Test only",
	redistributionBasis: "Test only",
	conflict: false,
}));
const today = "2026-12-16";
test("AT-CAT-01 independent review preview counts distinct providers only", () => {
	assert.equal(previewReview(candidates, reviews, today).providerCount, 10);
	assert.equal(coverage(candidates, today), false);
	assert.equal(
		previewReview(candidates, reviews.slice(1), today).providerCount,
		9,
	);
	const repeated = structuredClone(reviews);
	repeated[0].providerId = repeated[1].providerId;
	assert.equal(previewReview(candidates, repeated, today).providerCount, 9);
	const altered = structuredClone(candidates);
	altered[0].rules[0].limit = "999";
	assert.deepEqual(previewReview(altered, reviews, today).excluded, [
		altered[0].id,
	]);
});
test("AT-CAT-02 conflict, incomplete rights, duplicate reviews and self-review fail closed", () => {
	for (const change of [
		{ reviewer: "fixture-author" },
		{ conflict: true },
		{ collectionBasis: "" },
		{ redistributionBasis: "" },
	]) {
		assert.throws(() =>
			previewReview(candidates, [{ ...reviews[0], ...change }], today),
		);
	}
	assert.throws(() =>
		previewReview(candidates, [...reviews, reviews[0]], today),
	);
	const rule = candidates[0].rules[0];
	assert.throws(() =>
		parsePlans([
			{ ...candidates[0], rules: [rule, { ...rule, id: "other", limit: "1" }] },
		]),
	);
	assert.equal(
		previewReview(candidates, reviews, "2026-11-30").providerCount,
		0,
	);
});
test("AT-CAT-03 reject overlapping definitions, accept adjacent intervals", () => {
	const p = candidates[0];
	const first = {
		...p.rules[0],
		effectiveFrom: "2026-01-01",
		effectiveTo: "2026-06-01",
	};
	const second = {
		...first,
		id: "replacement",
		limit: "8",
		effectiveFrom: "2026-05-01",
		effectiveTo: "2027-01-01",
	};
	assert.throws(() => parsePlans([{ ...p, rules: [first, second] }]));
	second.effectiveFrom = first.effectiveTo;
	parsePlans([{ ...p, rules: [first, second] }]);
});
