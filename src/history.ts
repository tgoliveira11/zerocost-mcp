import { readFileSync } from "node:fs";
import { z } from "zod";
import queue from "../data/source-queue.json" with { type: "json" };
import { loadCatalog, type Plan, slug } from "./catalog.ts";
import { compare } from "./math.ts";
import { type DiscoveryCatalog, parseReferenceCatalog } from "./release.ts";
import {
	evaluate,
	evaluation,
	snapshot,
	today,
	verdict,
	workload,
} from "./validation.ts";

const version = z.enum(["0.1.0", "0.1.1", "previous", "current"]);
export const historyInput = z.strictObject({
	from: version,
	to: version,
	planId: slug.optional(),
	snapshot,
});
export const impactInput = historyInput
	.omit({ planId: true })
	.extend({ workload });
const change = z.strictObject({
	planId: slug,
	ruleId: slug.nullable(),
	kind: z.enum([
		"addition",
		"removal",
		"expansion",
		"restriction",
		"conflict",
		"change",
	]),
	effectiveFrom: z.string().nullable(),
	observedAt: z.string(),
	source: z.string(),
	quarantine: z.boolean(),
	fields: z.array(z.string()),
	before: z.string().nullable(),
	after: z.string().nullable(),
});
type Change = z.infer<typeof change>;
type Rule = Plan["rules"][number];
function clean(v: unknown) {
	return typeof v === "string"
		? v.trim().replace(/\s+/g, " ")
		: Array.isArray(v)
			? [...v].sort()
			: v;
}
function changed<T extends object>(a: T, b: T, fields: (keyof T)[]) {
	return fields
		.filter((k) => JSON.stringify(clean(a[k])) !== JSON.stringify(clean(b[k])))
		.map(String);
}
export function diffPlans(before: Plan[], after: Plan[]): Change[] {
	const out: Change[] = [];
	const all = (a: { id: string }[], b: { id: string }[]) =>
		[...new Set([...a, ...b].map((x) => x.id))].sort();
	for (const id of all(before, after)) {
		const a = before.find((p) => p.id === id),
			b = after.find((p) => p.id === id),
			p = b ?? a;
		if (!p) continue;
		const emit = (
			kind: Change["kind"],
			fields: string[],
			x?: Rule,
			y?: Rule,
		) => {
			out.push({
				planId: id,
				ruleId: y?.id ?? x?.id ?? null,
				kind,
				fields,
				effectiveFrom: y?.effectiveFrom ?? null,
				observedAt: p.source.checkedAt,
				source: p.source.url,
				quarantine: kind !== "expansion",
				before: x?.limit ?? null,
				after: y?.limit ?? null,
			});
		};
		if (!a || !b) {
			emit(a ? "removal" : "addition", ["plan"]);
			continue;
		}
		const flags = changed(a, b, [
			"provider",
			"name",
			"capabilities",
			"regions",
			"trial",
			"card",
			"overage",
			"commercial",
		]);
		const provenance = changed(a.source, b.source, ["url", "rights", "method"]);
		if (provenance.length || flags.includes("provider"))
			emit("conflict", [...flags, ...provenance]);
		else if (flags.length) emit("change", flags);
		for (const key of all(a.rules, b.rules)) {
			const x = a.rules.find((r) => r.id === key),
				y = b.rules.find((r) => r.id === key);
			if (!x || !y) {
				emit(x ? "removal" : "addition", ["rule"], x, y);
				continue;
			}
			const attrs = changed(x, y, [
				"scope",
				"unit",
				"window",
				"metric",
				"population",
				"aggregation",
				"resetZone",
				"resetBasis",
				"resetAt",
				"condition",
				"effectiveFrom",
				"effectiveTo",
			]);
			const delta = compare(y.limit, x.limit);
			const inconsistent = attrs.some((f) =>
				[
					"unit",
					"window",
					"metric",
					"scope",
					"population",
					"aggregation",
					"resetZone",
					"resetBasis",
					"resetAt",
				].includes(f),
			);
			if (delta || attrs.length)
				emit(
					inconsistent
						? "conflict"
						: attrs.some((k) => k === "condition") || !delta
							? "change"
							: delta > 0
								? "expansion"
								: "restriction",
					delta ? [...attrs, "limit"] : attrs,
					x,
					y,
				);
		}
	}
	return out;
}
const historyCore = z.strictObject({
	status: verdict,
	from: version,
	to: version,
	fromDigest: z.string(),
	toDigest: z.string(),
	changes: z.array(change),
	historical: z.literal(true),
	asOf: z.string(),
	scheduler: z.enum(["disabled", "external"]),
	lastSuccess: z.null(),
	blocked: z.array(z.string()),
	overdue: z.array(z.string()),
	pendingReviews: z.array(z.string()),
});
export const historyOutput = historyCore;
export const impactOutput = historyCore.extend({
	before: evaluation,
	after: evaluation,
	affected: z.array(z.string()),
});
function pair(catalog: DiscoveryCatalog, input: z.infer<typeof historyInput>) {
	if (input.snapshot && input.snapshot !== catalog.digest)
		throw new RangeError("HISTORY_UNAVAILABLE");
	// Resolve both aliases from bundled files. Never replay an injected local packet.
	function resolve(label: z.infer<typeof version>) {
		if (label === "previous" || label === "current") {
			if (!("reference" in catalog))
				throw new RangeError("HISTORY_UNAVAILABLE");
			const current = parseReferenceCatalog(
				readFileSync(new URL("../data/references.json", import.meta.url)),
			);
			if (current.digest !== catalog.digest)
				throw new RangeError("HISTORY_UNAVAILABLE");
			return label === "current"
				? current
				: parseReferenceCatalog(
						readFileSync(
							new URL("../data/references-previous.json", import.meta.url),
						),
					);
		}
		if (!catalog.synthetic) throw new RangeError("HISTORY_UNAVAILABLE");
		return loadCatalog(label);
	}
	const a = resolve(input.from),
		b = resolve(input.to);
	const changes = diffPlans(a.plans, b.plans).filter(
		(x) => !input.planId || x.planId === input.planId,
	);
	if (
		input.planId &&
		![...a.plans, ...b.plans].some((x) => x.id === input.planId)
	)
		throw new RangeError("UNKNOWN_PLAN");
	const date = today();
	return {
		a,
		b,
		summary: historyCore.parse({
			status: "UNKNOWN",
			historical: true,
			from: input.from,
			to: input.to,
			fromDigest: a.digest,
			toDigest: b.digest,
			changes,
			asOf: date,
			scheduler: catalog.synthetic ? "disabled" : "external",
			lastSuccess: null,
			blocked: !catalog.synthetic
				? []
				: queue
						.filter((x) => x.status !== "source_approved")
						.map((x) => x.name)
						.sort(),
			overdue: b.plans
				.filter(
					(x) =>
						x.source.reviewDue <= date ||
						x.rules.some(
							(r) => r.termEvidence && r.termEvidence.reviewDue <= date,
						),
				)
				.map((x) => x.id),
			pendingReviews: !catalog.synthetic
				? []
				: queue
						.filter((x) => x.mode !== "reference_only")
						.map((x) => x.name)
						.sort(),
		}),
	};
}
export function history(
	catalog: DiscoveryCatalog,
	input: z.infer<typeof historyInput>,
) {
	return pair(catalog, input).summary;
}
export function assessImpact(
	catalog: DiscoveryCatalog,
	input: z.infer<typeof impactInput>,
) {
	const { a, b, summary } = pair(catalog, input);
	if (input.workload.snapshot && input.workload.snapshot !== a.digest)
		throw new RangeError("INVALID_REPLAY");
	const w = { ...input.workload, snapshot: undefined };
	const before = evaluate(a, w, summary.asOf),
		after = evaluate(b, w, summary.asOf);
	const affected = summary.changes
		.filter((c) => w.roles.some((r) => r.planId === c.planId))
		.map((c) => c.planId + "/" + (c.ruleId ?? "*"));
	return { ...summary, before, after, affected };
}
