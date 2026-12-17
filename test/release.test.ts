import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCatalog, planDigest } from "../src/catalog.ts";
import { callTool } from "../src/discovery.ts";
import {
	loadActiveCatalog,
	outputPlan,
	prepareRelease,
	verifyRelease,
} from "../src/release.ts";

const today = "2026-12-16";
function fixtures() {
	const plans = Array.from({ length: 20 }, (_, i) => ({
		id: `mock-${i}`,
		provider: `Fixture ${i}`,
		name: "Example",
		trial: "no",
		card: "unknown",
		commercial: "unknown",
		overage: "unknown",
		regions: ["global"],
		capabilities: ["api"],
		source: {
			url: `https://example.org/${i}`,
			locator: "Fixture table",
			checkedAt: "2026-12-01",
			reviewDue: "2027-01-01",
			method: "manual",
			rights: "pending",
			reviewer: null,
		},
		rules: [
			{
				id: `rule-${i}`,
				metric: "requests",
				limit: "123",
				unit: "count",
				window: "day",
				scope: "account",
				condition: "Test only",
				aggregation: "sum",
				resetZone: "UTC",
			},
		],
	}));
	const reviews = plans.map((p, i) => ({
		decision: {
			planId: p.id,
			providerId: p.id,
			organizationId: p.id,
			digest: planDigest(p),
			author: "mock-author",
			reviewer: "mock-reviewer",
			reviewedAt: today,
			mode: i ? "licensed_source" : "independent_factual_record",
			sourceRevision: "fixture",
			attribution: p.provider,
			changes: "Mock",
			rightsEvidence: p.source.url,
			decisionUrl: "https://example.org/decision",
			collectionBasis: "Test",
			redistributionBasis: "Test",
			conflict: false,
		},
		fields: [
			"name",
			"regions",
			"capabilities",
			"trial",
			`rule.${p.rules[0].id}`,
		].map((field) => ({
			field,
			url: p.source.url,
			locator: "Fixture",
			revision: "v1",
			rightsUrl: p.source.url,
			attribution: "Example",
			changes: "Test",
			checkedAt: p.source.checkedAt,
			reviewDue: p.source.reviewDue,
		})),
	}));
	const policies = plans.map((p, i) => ({
		provider: p.provider,
		providerId: p.id,
		organizationId: p.id,
		mode: reviews[i].decision.mode,
		urls: [p.source.url],
	}));
	return { plans, reviews, policies, version: "1.0.0" };
}
test("AT-CAT-06 reviewed rehearsal is deterministic and cannot activate itself", () => {
	const data = fixtures();
	const { digest, payload } = prepareRelease(data, today);
	data.plans.reverse();
	data.reviews.reverse();
	data.policies.reverse();
	data.reviews[1].fields.reverse();
	assert.equal(prepareRelease(data, today).digest, digest);
	const catalog = verifyRelease(payload, digest, today);
	assert.equal(catalog.synthetic, false);
	for (const p of catalog.plans) {
		assert.equal(outputPlan.parse(p).source.rights, "approved");
		assert.ok("review" in p && p.review.decision.planId === p.id);
	}
	const status = callTool(catalog, "get_catalog_status", {});
	assert.deepEqual(status.result, { plan_count: 20, provider_count: 20 });
	assert.equal(
		callTool(catalog, "get_plan", { plan_id: "mock-1" }).status,
		"UNKNOWN",
	);
	const page = callTool(catalog, "find_free_services", { limit: 3 }).result;
	assert.ok("plans" in page && page.plans.length === 3 && page.next_cursor);
	assert.deepEqual(loadActiveCatalog(), loadCatalog());
	assert.throws(() => verifyRelease(payload, digest, "2027-01-01"));
	payload.reviews[0].fields[0].attribution = "Changed";
	assert.throws(
		() => verifyRelease(payload, digest, today),
		/INVALID_RELEASE_PIN/,
	);
});
test("AT-QA-01 incomplete, disputed or misbound evidence stops release", () => {
	const changes: ((d: ReturnType<typeof fixtures>) => void)[] = [
		(d) => d.reviews[0].fields.pop(),
		(d) => {
			d.reviews[0].fields[0].url = "https://example.org/other";
		},
		(d) => {
			d.reviews[0].fields[0].reviewDue = today;
		},
		(d) => {
			d.reviews[0].decision.conflict = true;
		},
		(d) => {
			d.reviews[0].decision.mode = "reference_only";
		},
		(d) => {
			d.policies[0].organizationId = "another";
		},
		(d) => {
			d.policies.shift();
		},
		(d) => {
			d.plans[0].rules[0].limit = "2";
		},
		(d) => {
			d.reviews.pop();
		},
		(d) => {
			d.plans[0].rules[0].resetZone = "";
		},
		(d) => {
			d.plans[0].regions = ["unknown"];
			d.reviews[0].decision.digest = planDigest(d.plans[0]);
		},
		(d) => {
			d.plans[0].card = "no";
			d.reviews[0].decision.digest = planDigest(d.plans[0]);
		},
	];
	for (const change of changes) {
		const data = fixtures();
		change(data);
		assert.throws(() => prepareRelease(data, today), String(change));
	}
});
