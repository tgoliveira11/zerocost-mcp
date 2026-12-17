import { z } from "zod";
import type { Plan } from "./catalog.ts";

const id = z
	.string()
	.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
	.max(80);
const label = z
	.string()
	.min(1)
	.max(160)
	.refine(
		(s) =>
			s.trim() === s && Array.from(s).every((ch) => ch.charCodeAt(0) >= 32),
	);
const day = z.iso.date();
const fields = [
	"limit",
	"unit",
	"scope",
	"aggregation",
	"resetBasis",
	"resetZone",
	"eligibility",
] as const;
const citation = z
	.strictObject({
		provider: label,
		product: id,
		edition: id,
		plan: id,
		rule: id,
		meter: id,
		window: id,
		unit: label,
		scope: id,
		field: z.enum(fields),
		value: z.string().min(1).max(512),
		kind: z.enum(["direct", "inference", "secondary", "caller"]),
		url: z
			.url({ protocol: /^https$/ })
			.max(512)
			.refine((s) => {
				if (!URL.canParse(s)) return false;
				const u = new URL(s);
				return !u.username && !u.password && !u.search && !u.hash;
			}),
		locator: label,
		normalization: label,
		uncertainty: z.enum(["none", "unknown", "conditional"]),
		observed: day,
		reviewDue: day,
		from: day.nullable(),
		until: day.nullable(),
	})
	.refine(
		(c) =>
			c.observed < c.reviewDue && (!c.until || (!!c.from && c.from < c.until)),
	);
export const fieldEvidence = z.strictObject({
	product: id,
	edition: id,
	citations: z.array(citation).max(21),
});
type Rule = Plan["rules"][number];
export function compatible(p: Pick<Plan, "id" | "provider" | "rules">) {
	return p.rules.every((r) => {
		const e = r.fieldEvidence;
		if (!e) return true;
		if (
			(r.resetBasis === "calendar-day" && r.window !== "day") ||
			(r.resetBasis === "calendar-month" && r.window !== "month")
		)
			return false;
		let start = r.effectiveFrom ?? "",
			end = r.effectiveTo ?? "~";
		for (const c of e.citations) {
			if (
				c.provider !== p.provider ||
				c.plan !== p.id ||
				c.product !== e.product ||
				c.edition !== e.edition ||
				c.meter !== r.metric ||
				c.rule !== r.id ||
				c.window !== r.window ||
				c.unit !== r.unit ||
				c.scope !== r.scope ||
				c.value !== (c.field === "eligibility" ? r.condition : r[c.field])
			)
				return false;
			if (c.from && c.from > start) start = c.from;
			if (c.until && c.until < end) end = c.until;
		}
		return start < end;
	});
}
export const gaps = z.array(z.enum(fields));
export function unsupported(r: Rule, asOf: string, horizon = asOf) {
	const evidence = r.fieldEvidence;
	if (!evidence) return [];
	return fields.filter((field) => {
		if (
			(field === "resetBasis" || field === "resetZone") &&
			r.window === "instant" &&
			r[field] === undefined
		)
			return false;
		return !evidence.citations.some(
			(c) =>
				c.field === field &&
				c.kind === "direct" &&
				c.uncertainty === "none" &&
				c.observed <= asOf &&
				c.reviewDue > horizon &&
				c.from !== null &&
				c.from <= asOf &&
				(!c.until || c.until > horizon) &&
				!["unknown", "pending"].includes(c.value),
		);
	});
}

// Claims remain quarantined and can never act as supporting citations.
const claim = z.strictObject({
	value: z
		.string()
		.min(1)
		.max(512)
		.refine((s) => Array.from(s).every((c) => c.charCodeAt(0) >= 32)),
	url: citation.shape.url,
});
export const disputes = z
	.array(
		z
			.strictObject({
				field: z.enum(fields),
				from: day.nullable(),
				until: day.nullable(),
				claims: z.array(claim).length(2),
			})
			.refine(
				(d) =>
					(!d.from || !d.until || d.from < d.until) &&
					d.claims.length === 2 &&
					d.claims[0].value !== d.claims[1].value,
			),
	)
	.min(1)
	.max(32);
export function activeDisputes(r: Rule, asOf: string, horizon = asOf) {
	return (r.disputes ?? []).filter(
		(d) => (!d.from || d.from <= horizon) && (!d.until || d.until > asOf),
	);
}
