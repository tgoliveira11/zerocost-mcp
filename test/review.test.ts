import assert from "node:assert/strict";
import { test } from "node:test";
import {
	loadCatalog,
	parsePlans,
	planDigest,
	previewReview,
} from "../src/catalog.ts";

const example = loadCatalog().plans[0];
const candidates = Array.from({ length: 20 }, (_, i) => ({
	...example,
	trial: "no",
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
	mode: "licensed_source",
	sourceRevision: "fixture-revision",
	attribution: "Example author",
	changes: "Unit normalization",
	rightsEvidence: "https://example.org/license",
	providerId: p.id,
	organizationId: p.id,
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
	assert.equal(previewReview(candidates, reviews, today).providerCount, 20);
	assert.equal(previewReview(candidates, [], today).meetsTarget, false);
	assert.equal(
		previewReview(candidates, reviews.slice(1), today).providerCount,
		19,
	);
	const repeated = structuredClone(reviews);
	repeated[0].organizationId = repeated[1].organizationId;
	assert.equal(previewReview(candidates, repeated, today).meetsTarget, false);
	repeated[0].providerId = repeated[1].providerId;
	assert.equal(previewReview(candidates, repeated, today).providerCount, 19);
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

test("AT-CAT-01 require 20 independent recurring providers and retain reference exclusions", () => {
	const proposed = structuredClone(reviews);
	proposed[0].mode = "independent_factual_record";
	assert.equal(previewReview(candidates, proposed, today).meetsTarget, true);
	assert.equal(
		previewReview(candidates, proposed.slice(1), today).meetsTarget,
		false,
	);
	proposed[1].mode = "reference_only";
	const report = previewReview(candidates, proposed, today);
	assert.equal(report.meetsTarget, false);
	assert.deepEqual(report.excluded, [proposed[1].planId]);
	for (const trial of ["yes", "unknown"]) {
		const plans = structuredClone(candidates);
		plans[0].trial = trial;
		const decisions = structuredClone(reviews);
		decisions[0].digest = planDigest(plans[0]);
		assert.equal(previewReview(plans, decisions, today).meetsTarget, false);
	}
	for (const field of [
		"mode",
		"sourceRevision",
		"attribution",
		"changes",
		"rightsEvidence",
	]) {
		assert.throws(() =>
			previewReview(candidates, [{ ...reviews[0], [field]: undefined }], today),
		);
	}
});

test("AT-CAT-05 research pointers retain blocked providers outside the plan schema", async () => {
	const { default: queue } = await import("../data/source-queue.json", {
		with: { type: "json" },
	});
	assert.equal(new Set(queue.map((q) => q.name)).size, queue.length);
	assert.ok(queue.length >= 30);
	assert.deepEqual(
		queue
			.filter((q) => q.mode === "reference_only")
			.map((q) => q.name)
			.sort(),
		[
			"AWS",
			"Backblaze",
			"Deno",
			"Fastly",
			"IBM Cloud",
			"MongoDB",
			"Netlify",
			"Oracle Cloud",
			"Render",
			"Upstash",
		],
	);
	assert.deepEqual(
		queue
			.filter((q) => q.mode === "independent_factual_record")
			.map((q) => q.name)
			.sort(),
		[
			"Clerk",
			"Convex",
			"DigitalOcean",
			"Grafana Labs",
			"Honeycomb",
			"Koyeb",
			"Neon",
			"PostHog",
			"Resend",
			"Sentry",
			"Turso",
			"Vercel",
		],
	);
	assert.deepEqual(
		queue
			.filter((q) => q.status === "conditional")
			.map((q) => q.name)
			.sort(),
		[
			"Aiven",
			"Cockroach Labs",
			"Fly.io",
			"GitLab",
			"Microsoft Azure",
			"Supabase",
		],
	);
	assert.deepEqual(
		queue
			.filter((q) => q.status === "source_approved")
			.map((q) => q.name)
			.sort(),
		["Cloudflare", "Firebase", "GitHub"],
	);
	for (const entry of queue) {
		assert.equal(entry.mode === "licensed_source", entry.status !== "hold");
		assert.equal(new URL(entry.url).protocol, "https:");
		assert.deepEqual(Object.keys(entry).sort(), [
			"mode",
			"name",
			"status",
			"url",
		]);
	}
	assert.throws(() => parsePlans(queue));
});
