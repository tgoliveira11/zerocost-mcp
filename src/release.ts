import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import queue from "../data/source-queue.json" with { type: "json" };
import {
	canonical,
	Decision,
	loadCatalog,
	PlanSchema,
	previewReview,
	Source,
	slug,
	text,
	versionSchema,
} from "./catalog.ts";

const link = z
	.url({ protocol: /^https$/ })
	.max(1024)
	.refine((v) => {
		const u = new URL(v);
		return (
			!u.username &&
			!u.password &&
			!u.hostname.endsWith(".invalid") &&
			!u.searchParams.has("token")
		);
	});
const evidence = z.strictObject({
	field: text,
	url: link,
	locator: text,
	revision: text,
	rightsUrl: link,
	attribution: text,
	changes: text,
	checkedAt: z.iso.date(),
	reviewDue: z.iso.date(),
});
const entry = z.strictObject({
	decision: Decision,
	fields: z.array(evidence).min(1).max(110),
});
const policy = z.strictObject({
	provider: text,
	providerId: slug,
	organizationId: slug,
	mode: z.enum(["licensed_source", "independent_factual_record"]),
	urls: z.array(link).min(1).max(120),
});
const published = PlanSchema.extend({
	source: z.strictObject({
		...Source.shape,
		rights: z.literal("approved"),
		reviewer: slug,
	}),
	review: entry,
});
export const outputPlan = z.union([PlanSchema, published]);
export type DiscoveryCatalog =
	| ReturnType<typeof loadCatalog>
	| {
			synthetic: false;
			digest: string;
			version: string;
			plans: z.infer<typeof published>[];
	  };
function byName(a: string, b: string) {
	return a < b ? -1 : a > b ? 1 : 0;
}
export function requiredFields(plan: z.infer<typeof PlanSchema>) {
	return [
		"name",
		"capabilities",
		"regions",
		"trial",
		...(["commercial", "card", "overage"] as const).filter(
			(f) => plan[f] !== "unknown",
		),
		...plan.rules.map((r) => `rule.${r.id}`),
	].sort(byName);
}
// Offline preparation only. The serving path independently pins the entire
// reviewed bundle and checks the current source queue on every load.
export function prepareRelease(input: unknown, asOf: string) {
	const {
		version,
		plans: raw,
		reviews,
		policies,
	} = z
		.strictObject({
			version: versionSchema,
			plans: z.unknown(),
			reviews: z.array(entry).min(1).max(1000),
			policies: z.array(policy).min(1).max(1000),
		})
		.parse(input);
	const plans = canonical(raw);
	const result = previewReview(
		plans,
		reviews.map((r) => r.decision),
		asOf,
	);
	if (!result.meetsTarget || result.excluded.length)
		throw new Error("INCOMPLETE_REVIEW");
	const registry = new Map(policies.map((p) => [p.provider, p]));
	const byId = new Map(reviews.map((r) => [r.decision.planId, r]));
	if (
		registry.size !== policies.length ||
		registry.size !== new Set(plans.map((p) => p.provider)).size
	)
		throw new Error("INVALID_REGISTRY");
	for (const p of plans) {
		const approved = registry.get(p.provider);
		const review = byId.get(p.id);
		if (!approved || !review) throw new Error("MISSING_POLICY");
		const d = review.decision;
		if (
			approved.providerId !== d.providerId ||
			approved.organizationId !== d.organizationId ||
			approved.mode !== d.mode ||
			!approved.urls.includes(p.source.url)
		)
			throw new Error("POLICY_MISMATCH");
		link.parse(d.decisionUrl);
		link.parse(d.rightsEvidence);
		if (p.regions.includes("unknown")) throw new Error("UNKNOWN_REGION");
		if (
			p.rules.some(
				(r) =>
					!r.aggregation ||
					(["day", "month", "week", "year"].includes(r.window) && !r.resetZone),
			)
		)
			throw new Error("MISSING_RULE_SEMANTICS");
		review.fields.sort((a, b) => byName(a.field, b.field));
		const expected = requiredFields(p);
		if (
			review.fields.length !== expected.length ||
			review.fields.some(
				(item, i) =>
					item.field !== expected[i] ||
					!approved.urls.includes(item.url) ||
					item.checkedAt > d.reviewedAt ||
					item.reviewDue <= asOf ||
					item.reviewDue < p.source.reviewDue,
			)
		)
			throw new Error("INVALID_FIELD_EVIDENCE");
	}
	reviews.sort((a, b) => byName(a.decision.planId, b.decision.planId));
	policies.sort((a, b) => byName(a.provider, b.provider));
	for (const p of policies) p.urls.sort(byName);
	const payload = { version, plans, reviews, policies };
	const digest = createHash("sha256")
		.update(JSON.stringify(payload))
		.digest("hex");
	return { payload, digest };
}
export function verifyRelease(
	input: unknown,
	pin: string,
	asOf: string,
): DiscoveryCatalog {
	const { payload, digest } = prepareRelease(input, asOf);
	if (pin !== digest) throw new Error("INVALID_RELEASE_PIN");
	const plans = payload.plans.map((p, i) =>
		published.parse({
			...p,
			source: {
				...p.source,
				rights: "approved",
				reviewer: payload.reviews[i].decision.reviewer,
			},
			review: payload.reviews[i],
		}),
	);
	return { version: payload.version, plans, digest, synthetic: false };
}
// Activation requires a human-reviewed change to this file. Never read paths,
// approval records or pins from CLI arguments, environment or MCP requests.
type Pin = { version: string; digest: string };
const active: Pin | null = null;
function readActive(pin: Pin | null): DiscoveryCatalog {
	if (!pin) return loadCatalog();
	const version = versionSchema.parse(pin.version);
	const file = new URL(`../data/release-${version}.json`, import.meta.url);
	const result = verifyRelease(
		JSON.parse(readFileSync(file, "utf8")),
		pin.digest,
		new Date().toISOString().slice(0, 10),
	);
	if (result.version !== version || result.synthetic)
		throw new Error("WRONG_RELEASE");
	for (const p of result.plans) {
		const source = queue.find((q) => q.name === p.provider);
		if (
			source?.status !== "source_approved" ||
			source.mode !== p.review.decision.mode ||
			p.source.url !== source.url
		)
			throw new Error("SOURCE_NOT_ADMITTED");
	}
	return result;
}
export function loadActiveCatalog() {
	return readActive(active);
}
