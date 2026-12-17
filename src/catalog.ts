import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";

const slug = z
	.string()
	.max(80)
	.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const text = z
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
const Source = z
	.strictObject({
		url: z.url({ protocol: /^https$/ }).max(1024),
		locator: text,
		checkedAt: date,
		reviewDue: date,
		method: z.literal("manual"),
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
		]),
		window: z.enum([
			"day",
			"month",
			"instant",
			"invocation",
			"hour",
			"lifetime",
		]),
		scope: z.enum([
			"account",
			"project",
			"resource",
			"region",
			"organization",
			"user",
		]),
		condition: text,
		effectiveFrom: date.optional(),
		effectiveTo: date.optional(),
	})
	.refine(
		(r) =>
			!r.effectiveTo || (!!r.effectiveFrom && r.effectiveFrom < r.effectiveTo),
		"Invalid effective interval",
	);
export const PlanSchema = z.strictObject({
	id: slug,
	provider: text,
	name: text,
	capabilities: tags,
	regions: tags,
	commercial: flag,
	card: flag,
	overage: flag,
	trial: flag,
	source: Source,
	rules: z.array(Rule).min(1).max(100),
});
export type Plan = z.infer<typeof PlanSchema>;
const Plans = z
	.array(PlanSchema)
	.min(1)
	.max(1000)
	.refine((plans) => {
		const ids = plans.flatMap((p) => [p.id, ...p.rules.map((r) => r.id)]);
		return ids.length === new Set(ids).size;
	}, "Duplicate plan or rule ID");
export function parsePlans(input: unknown): Plan[] {
	return Plans.parse(input);
}
const versionSchema = z
	.string()
	.max(40)
	.regex(/^\d+\.\d+\.\d+$/);
const snapshotSchema = z.strictObject({
	version: versionSchema,
	digest: z.hash("sha256"),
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
function canonical(input: unknown) {
	return parsePlans(input)
		.sort(compare)
		.map((p) => ({
			...p,
			regions: p.regions.sort(),
			capabilities: p.capabilities.sort(),
			rules: p.rules.sort(compare),
		}));
}
function current(p: Plan, asOf: string) {
	return (
		p.source.checkedAt <= asOf &&
		asOf < p.source.reviewDue &&
		p.rules.every(
			(r) =>
				(!r.effectiveFrom || r.effectiveFrom <= asOf) &&
				(!r.effectiveTo || asOf < r.effectiveTo),
		)
	);
}
// Entries require a separately reviewed change to this trust root. The digest
// binds each decision to the complete normalized plan, including evidence.
type Approval = {
	digest: string;
	reviewer: string;
	decisionUrl: string;
	providerId: string;
};
const approvals: readonly Approval[] = [];
export function coverage(input: unknown, asOf: string) {
	date.parse(asOf);
	const providers = new Set<string>();
	for (const p of canonical(input)) {
		if (p.source.rights === "synthetic" || !current(p, asOf)) continue;
		const a = approvals.find((a) => a.digest === hash(p));
		if (a?.reviewer && a.decisionUrl && a.providerId)
			providers.add(a.providerId);
	}
	return providers.size >= 10;
}
export function buildSnapshot(input: unknown, version: string): Catalog {
	const plans = canonical(input);
	if (plans.some((p) => p.source.rights !== "synthetic"))
		throw new Error("UNAPPROVED_SOURCE");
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
