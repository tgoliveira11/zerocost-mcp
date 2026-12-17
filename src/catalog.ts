import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import {
	compatible,
	disputes,
	fieldEvidence,
	unsupported,
} from "./field-evidence.ts";

export const slug = z
	.string()
	.max(80)
	.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const text = z
	.string()
	.min(1)
	.max(512)
	.refine((v) => v === v.trim());
const flag = z.enum(["yes", "no", "unknown"]);
const date = z.iso.date();
const tags = z
	.array(slug)
	.min(1)
	.max(50)
	.refine((a) => new Set(a).size === a.length);
export const Source = z
	.strictObject({
		url: z.url({ protocol: /^https$/ }).max(1024),
		locator: text,
		checkedAt: date,
		reviewDue: date,
		method: z.enum(["manual", "automatic"]),
		rights: z.enum(["pending", "synthetic"]),
		reviewer: z.null(),
	})
	.refine((s) => {
		const u = new URL(s.url);
		return (
			!u.username &&
			!u.password &&
			s.checkedAt < s.reviewDue &&
			(s.rights === "synthetic"
				? u.origin === "https://example.invalid"
				: !u.hostname.endsWith(".invalid"))
		);
	}, "Invalid provenance");
export function isRegionMarker(value: string) {
	return ["unknown", "automatic", "not-applicable"].includes(value);
}
export function calendarWindow(window: string) {
	return ["day", "week", "month", "year"].includes(window);
}
export const populationPolicy = z.strictObject({
	kind: z.enum(["monthly-active", "registered", "retained", "qualified"]),
	boundary: z.enum(["tenant", "application", "account", "organization"]),
});
const Rule = z
	.strictObject({
		id: slug,
		metric: slug,
		limit: z
			.string()
			.max(64)
			.regex(/^(0|[1-9][0-9]*)(\.[0-9]+)?$/),
		unit: z.enum([
			"count",
			"GB",
			"GiB",
			"MB",
			"ms",
			"minutes",
			"hours",
			"bytes",
			"MiB",
			"TB",
			"TiB",
			"seconds",
			"credits",
			"USD",
			"GB-hour",
			"GB-month",
			"GiB-month",
			"MB-month",
			"GB-second",
			"CU-hour",
		]),
		window: z.enum([
			"day",
			"month",
			"instant",
			"invocation",
			"hour",
			"lifetime",
			"week",
			"year",
			"second",
			"minute",
		]),
		scope: z.enum([
			"account",
			"project",
			"resource",
			"region",
			"organization",
			"user",
			"repository",
			"application",
			"workspace",
			"database",
			"service",
			"namespace",
			"team",
			"subscription",
			"tenant",
		]),
		condition: text,
		resetBasis: z
			.enum(["calendar-day", "calendar-month", "billing-cycle"])
			.optional(),
		resetAt: z.literal("first-day-midnight").optional(),
		fieldEvidence: fieldEvidence.optional(),
		disputes: disputes.optional(),
		termEvidence: z
			.strictObject({
				urls: z
					.array(z.url({ protocol: /^https$/ }).max(1024))
					.min(1)
					.max(8),
				fields: z
					.array(
						z.enum([
							"aggregation",
							"resetZone",
							"resetBasis",
							"resetAt",
							"limit",
						]),
					)
					.min(1)
					.max(5),
				checkedAt: date,
				reviewDue: date,
			})
			.refine((e) => e.checkedAt < e.reviewDue)
			.optional(),
		resetZone: z
			.string()
			.max(80)
			.refine((zone) => {
				if (zone === "unknown") return true;
				try {
					new Intl.DateTimeFormat("en", { timeZone: zone });
					return zone.length > 0;
				} catch {
					return false;
				}
			})
			.optional(),
		population: populationPolicy.optional(),
		aggregation: z
			.enum(["sum", "peak", "current", "per-event", "pending"])
			.optional(),
		effectiveFrom: date.optional(),
		effectiveTo: date.optional(),
	})
	.refine(
		(r) =>
			r.resetAt
				? r.window === "month" &&
					r.resetBasis === "calendar-month" &&
					!!r.resetZone &&
					r.resetZone !== "unknown" &&
					r.termEvidence?.fields.includes("resetAt") &&
					r.termEvidence.fields.includes("resetZone") &&
					r.termEvidence.fields.includes("resetBasis")
				: !r.termEvidence?.fields.includes("resetAt"),
		"Incomplete monthly reset evidence",
	)
	.refine(
		(r) =>
			(!r.effectiveTo ||
				(!!r.effectiveFrom && r.effectiveFrom < r.effectiveTo)) &&
			(!r.population ||
				(r.unit === "count" &&
					r.aggregation === "current" &&
					r.scope === r.population.boundary &&
					(r.population.kind !== "monthly-active" || r.window === "month"))),
		"Invalid effective interval",
	);
const PlanBase = z.strictObject({
	id: slug,
	provider: text,
	name: text,
	capabilities: tags,
	regions: tags.refine(
		(values) => values.length === 1 || !values.some(isRegionMarker),
		"Region markers must stand alone",
	),
	commercial: flag,
	card: flag,
	overage: flag,
	trial: flag,
	source: Source,
	rules: z
		.array(Rule)
		.min(1)
		.max(100)
		.refine((rules) => {
			return rules.every((a, i) =>
				rules
					.slice(i + 1)
					.every(
						(b) =>
							a.metric !== b.metric ||
							a.scope !== b.scope ||
							a.window !== b.window ||
							a.condition !== b.condition ||
							(!!a.effectiveTo &&
								!!b.effectiveFrom &&
								a.effectiveTo <= b.effectiveFrom) ||
							(!!b.effectiveTo &&
								!!a.effectiveFrom &&
								b.effectiveTo <= a.effectiveFrom),
					),
			);
		}, "Conflicting rule definitions"),
});
export const PlanSchema = PlanBase.refine(
	compatible,
	"Incompatible field evidence",
);
export type Plan = z.infer<typeof PlanBase>;
const Plans = z
	.array(PlanSchema)
	.min(1)
	.refine((plans) => {
		const ids = plans.flatMap((p) => [p.id, ...p.rules.map((r) => r.id)]);
		return ids.length === new Set(ids).size;
	}, "Duplicate plan or rule ID");
export function parsePlans(input: unknown): Plan[] {
	return Plans.parse(input);
}
export const versionSchema = z
	.string()
	.max(40)
	.regex(/^\d+\.\d+\.\d+$/);
const snapshotSchema = z.strictObject({
	version: versionSchema,
	digest: z.string().regex(/^[a-f0-9]{64}$/),
	synthetic: z.literal(true),
	plans: Plans,
});
export type Catalog = z.infer<typeof snapshotSchema>;
function compare(a: { id: string }, b: { id: string }) {
	return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
function hash(value: unknown) {
	return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
export function canonical(input: unknown) {
	return parsePlans(input)
		.sort(compare)
		.map((p) => ({
			...p,
			regions: p.regions.sort(),
			capabilities: p.capabilities.sort(),
			rules: p.rules.sort(compare).map((r) => {
				r.fieldEvidence?.citations.sort((a, b) => {
					const x = JSON.stringify(a),
						y = JSON.stringify(b);
					return x < y ? -1 : x > y ? 1 : 0;
				});
				return r;
			}),
		}));
}
function current(p: Plan, asOf: string) {
	return (
		p.source.checkedAt <= asOf &&
		asOf < p.source.reviewDue &&
		p.rules.every(
			(r) =>
				!r.disputes &&
				unsupported(r, asOf).length === 0 &&
				(!r.effectiveFrom || r.effectiveFrom <= asOf) &&
				(!r.effectiveTo || asOf < r.effectiveTo),
		)
	);
}
// Review is offline only. Never accept approval records in discovery requests.
export const requiredProviders = 20;

// G1-B01 confirms shared ownership. Other identities still require manual review.
export function researchGroup(name: string) {
	const key = name.normalize("NFKC").trim().toLowerCase();
	return ["github", "microsoft azure"].includes(key) ? "microsoft" : key;
}
export function candidateCoverage(
	queue: { name: string; mode: string | null }[],
	plans: { provider: string }[],
) {
	const groups = new Set<string>();
	const names = new Set<string>();
	const expected = new Set<string>();
	for (const q of queue) {
		const key = q.name.normalize("NFKC").trim().toLowerCase();
		if (!key || names.has(key)) throw new Error("AMBIGUOUS_QUEUE");
		names.add(key);
		if (q.mode && q.mode !== "reference_only") expected.add(q.name);
	}
	const seen = new Set<string>();
	for (const p of plans) {
		if (!expected.has(p.provider)) throw new Error("INVALID_RESEARCH_SOURCE");
		seen.add(p.provider);
		groups.add(researchGroup(p.provider));
	}
	if (seen.size !== expected.size) throw new Error("MISSING_CANDIDATE");
	return { candidateProviders: seen.size, maximumOrganizations: groups.size };
}
export const acquisitionMode = z.enum([
	"licensed_source",
	"independent_factual_record",
	"reference_only",
]);
export const Decision = z
	.strictObject({
		planId: slug,
		mode: acquisitionMode,
		sourceRevision: text,
		attribution: text,
		changes: text,
		rightsEvidence: z.url({ protocol: /^https$/ }),
		digest: z.string().regex(/^[a-f0-9]{64}$/),
		providerId: slug,
		organizationId: slug,
		author: slug,
		reviewer: slug,
		reviewedAt: date,
		decisionUrl: z.url({ protocol: /^https$/ }),
		collectionBasis: text,
		redistributionBasis: text,
		conflict: z.literal(false),
	})
	.refine((d) => d.author !== d.reviewer, "Independent reviewer required");
export function planDigest(input: unknown) {
	return hash(canonical([input])[0]);
}
// Used by review tests and maintainers to preview the impact of a proposed
// decision list. The release loader checks independent admissions.
export function previewReview(
	input: unknown,
	decisions: unknown,
	asOf: string,
) {
	date.parse(asOf);
	const plans = canonical(input);
	const records = z.array(Decision).max(1000).parse(decisions);
	const byId = new Map(records.map((r) => [r.planId, r]));
	if (
		byId.size !== records.length ||
		records.some((r) => !plans.some((p) => p.id === r.planId))
	)
		throw new Error("CONFLICTING_OR_ORPHAN_REVIEW");
	const providers = new Set<string>();
	const identities = new Map<string, string>();
	const owners = new Map<string, string>();
	const organizationByGroup = new Map<string, string>();
	const accepted: string[] = [];
	const excluded: string[] = [];
	for (const p of plans) {
		const d = byId.get(p.id);
		if (
			!d ||
			d.mode === "reference_only" ||
			p.trial !== "no" ||
			p.source.rights === "synthetic" ||
			!current(p, asOf) ||
			d.reviewedAt < p.source.checkedAt ||
			d.reviewedAt > asOf ||
			d.digest !== hash(p)
		) {
			excluded.push(p.id);
			continue;
		}
		const provider = p.provider.normalize("NFKC").toLowerCase();
		if (identities.has(provider) && identities.get(provider) !== d.providerId)
			throw new Error("CONFLICTING_PROVIDER");
		identities.set(provider, d.providerId);
		const group = researchGroup(provider);
		if (
			organizationByGroup.has(group) &&
			organizationByGroup.get(group) !== d.organizationId
		)
			throw new Error("CONFLICTING_ORGANIZATION");
		organizationByGroup.set(group, d.organizationId);
		if (
			owners.has(d.providerId) &&
			owners.get(d.providerId) !== d.organizationId
		)
			throw new Error("CONFLICTING_ORGANIZATION");
		owners.set(d.providerId, d.organizationId);
		providers.add(d.organizationId);
		accepted.push(p.id);
	}
	return {
		accepted,
		excluded,
		providerCount: providers.size,
		meetsTarget: providers.size >= requiredProviders,
	};
}
export function buildSnapshot(input: unknown, version: string): Catalog {
	const plans = canonical(input);
	if (plans.some((p) => p.source.rights !== "synthetic"))
		throw new Error("UNAPPROVED_SOURCE");
	// Snapshots represent a single point in time. Adjacent history belongs
	// in separate generations. Reject any set with no common valid date.
	const start = plans.reduce(
		(day, p) =>
			[day, p.source.checkedAt, ...p.rules.map((r) => r.effectiveFrom ?? "")]
				.sort()
				.at(-1) ?? day,
		"",
	);
	if (!plans.every((p) => current(p, start)))
		throw new Error("NO_SHARED_INTERVAL");
	const payload = {
		version: versionSchema.parse(version),
		synthetic: true as const,
		plans,
	};
	return { ...payload, digest: hash(payload) };
}
export function verifySnapshot(
	snapshot: unknown,
	expectedDigest: string,
	asOf: string,
): Catalog {
	date.parse(asOf);
	const parsed = snapshotSchema.parse(snapshot);
	const rebuilt = buildSnapshot(parsed.plans, parsed.version);
	if (rebuilt.digest !== expectedDigest || parsed.digest !== expectedDigest)
		throw new Error("INVALID_DIGEST");
	if (!rebuilt.plans.every((p) => current(p, asOf)))
		throw new Error("STALE_EVIDENCE");
	return rebuilt;
}
const trusted = {
	"0.1.0": "2e58b950b2656225a5d56bc1ac7e9f34f4a7b8ec06e371ca4612e31b6cd860f8",
	"0.1.1": "d98edf5b672c99c7961b5e1f9cdaa377086c1911b2844183dbd92b3e261cabc7",
};
export function loadCatalog(version: keyof typeof trusted = "0.1.1"): Catalog {
	if (!Object.hasOwn(trusted, version)) throw new Error("SNAPSHOT_NOT_FOUND");
	const file = new URL(`../data/synthetic-${version}.json`, import.meta.url);
	return verifySnapshot(
		JSON.parse(readFileSync(file, "utf8")),
		trusted[version],
		new Date().toISOString().slice(0, 10),
	);
}
