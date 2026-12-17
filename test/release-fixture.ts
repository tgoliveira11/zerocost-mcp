// Offline mock only. No admission or pin is written.
import { planDigest } from "../src/catalog.ts";

const today = "2026-12-16";
export function fixtures() {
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
