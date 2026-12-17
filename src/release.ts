import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import {
	calendarWindow,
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
import { compatible } from "./field-evidence.ts";

const link = z
	.url({ protocol: /^https$/ })
	.max(1024)
	.refine((v) => {
		const u = new URL(v);
		return (
			!u.username &&
			!u.password &&
			!u.hostname.endsWith(".invalid") &&
			!u.search &&
			!u.hash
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
const admission = policy.extend({
	reviewers: z.array(slug).nonempty(),
	evidenceUrls: z.array(link).nonempty(),
});
const queueItem = z.strictObject({
	name: text,
	url: z.url({ protocol: /^https$/ }),
	status: text,
	mode: text.nullable(),
});
function readPolicy(file: string) {
	return JSON.parse(
		readFileSync(new URL(`../data/${file}.json`, import.meta.url), "utf8"),
	);
}
const published = z
	.strictObject({
		...PlanSchema.shape,
		source: z.strictObject({
			...Source.shape,
			rights: z.literal("approved"),
			reviewer: slug,
		}),
		review: entry,
	})
	.refine(compatible);
export const outputPlan = z.union([PlanSchema, published]);
type ReferenceCatalog = {
	synthetic: false;
	reference: true;
	digest: string;
	version: string;
	plans: z.infer<typeof PlanSchema>[];
};
export type DiscoveryCatalog =
	| ReferenceCatalog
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
		if (
			p.rules.some(
				(r) => !r.aggregation || (calendarWindow(r.window) && !r.resetZone),
			)
		)
			throw new Error("MISSING_RULE_SEMANTICS");
		review.fields.sort((a, b) => byName(a.field, b.field));
		const expected = requiredFields(p);
		if (
			p.rules.some((r) =>
				r.fieldEvidence?.citations.some(
					(c) =>
						!approved.urls.includes(c.url) ||
						c.observed > d.reviewedAt ||
						!review.fields.some(
							(f) => f.url === c.url && f.field === `rule.${r.id}`,
						),
				),
			) ||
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
): Exclude<DiscoveryCatalog, ReferenceCatalog> {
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
	const queue = z.array(queueItem).parse(readPolicy("source-queue"));
	const grants = z.array(admission).parse(readPolicy("admissions"));
	if (
		new Set(queue.map((q) => q.name)).size !== queue.length ||
		new Set(grants.map((g) => g.provider)).size !== grants.length
	)
		throw new Error("AMBIGUOUS_POLICY");
	for (const p of result.plans) {
		const grant = grants.find((g) => g.provider === p.provider);
		const { decision: d, fields } = p.review;
		if (
			!grant ||
			grant.mode !== d.mode ||
			grant.organizationId !== d.organizationId ||
			grant.providerId !== d.providerId ||
			!grant.reviewers.includes(d.reviewer) ||
			!grant.urls.includes(p.source.url) ||
			!grant.evidenceUrls.includes(d.decisionUrl) ||
			!grant.evidenceUrls.includes(d.rightsEvidence) ||
			fields.some(
				(f) =>
					!grant.urls.includes(f.url) ||
					!grant.evidenceUrls.includes(f.rightsUrl),
			)
		)
			throw new Error("MISSING_ADMISSION");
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
export function parseReferenceCatalog(bytes: Buffer): ReferenceCatalog {
	const raw = z
		.strictObject({ version: versionSchema, plans: z.array(PlanSchema) })
		.parse(JSON.parse(bytes.toString("utf8")));
	const plans = canonical(raw.plans);
	const names = new Set(plans.map((p) => p.provider.toLowerCase()));
	if (
		names.size !== plans.length ||
		plans.some((p) => p.source.rights === "synthetic") ||
		["0.1.0", "0.1.1"].includes(raw.version)
	)
		throw new Error("INVALID_REFERENCE_SET");
	return {
		synthetic: false,
		reference: true,
		digest: createHash("sha256").update(bytes).digest("hex"),
		version: raw.version,
		plans,
	};
}
// The remote process can only select the public snapshot from this build.
let publicSnapshot: ReferenceCatalog | undefined;
export function publicCatalog(): ReferenceCatalog {
	publicSnapshot ??= parseReferenceCatalog(
		readFileSync(new URL("../data/references.json", import.meta.url)),
	);
	return publicSnapshot;
}
let local: ReferenceCatalog | undefined;
export function parseLocalCatalog(
	bytes: Buffer,
	digest: string,
): ReferenceCatalog {
	if (
		bytes.length > 1048576 ||
		createHash("sha256").update(bytes).digest("hex") !== digest
	)
		throw new Error("LOCAL_DIGEST_MISMATCH");
	const { version, plans: raw } = z
		.strictObject({ version: versionSchema, plans: z.array(PlanSchema) })
		.parse(JSON.parse(bytes.toString("utf8")));
	const plans = canonical(raw);
	const providers = new Set(plans.map((p) => p.provider));
	const queue = z.array(queueItem).parse(readPolicy("source-queue"));
	if (
		providers.size !== plans.length ||
		queue.length !== plans.length ||
		queue.some((q) => !providers.has(q.name)) ||
		plans.some((p) => p.source.rights !== "pending") ||
		["0.1.0", "0.1.1"].includes(version)
	)
		throw new Error("INVALID_LOCAL_CATALOG");
	return { synthetic: false, reference: true, digest, version, plans };
}
export function useLocalCatalog(bytes: Buffer, digest: string) {
	if (active || local) throw new Error("CATALOG_ALREADY_ACTIVE");
	local = parseLocalCatalog(bytes, digest);
}
export function loadActiveCatalog(): DiscoveryCatalog {
	if (local) return local;
	if (process.env.ZEROCOST_CATALOG === "references" && !active) {
		const bytes = readFileSync(
			new URL("../data/references.json", import.meta.url),
		);
		local = parseReferenceCatalog(bytes);
		return local;
	}
	return readActive(active);
}
