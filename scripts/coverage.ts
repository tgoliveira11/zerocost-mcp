import { readFileSync } from "node:fs";
import { z } from "zod";
import { calendarWindow, type Plan, slug } from "../src/catalog.ts";
import { unsupported } from "../src/field-evidence.ts";
import { compare } from "../src/math.ts";
import { parseReferenceCatalog } from "../src/release.ts";

type Snapshot = ReturnType<typeof parseReferenceCatalog>;
type Rule = Plan["rules"][number];
const tally = z.int().min(0).max(1000000);
const operations = z
	.strictObject({
		inspected: tally,
		updated: tally,
		unchanged: tally,
		failed: tally,
		unsupported: tally,
		quarantined: tally,
		proposal: z.enum(["none", "candidate", "blocked", "failed"]),
	})
	.refine(
		(s) =>
			s.inspected ===
			s.updated + s.unchanged + s.failed + s.unsupported + s.quarantined,
	);
const runSchema = z.strictObject({
	operations: operations.optional(),
	durationMs: z.int().nonnegative().nullable(),
	failed: z.boolean(),
	failures: z.int().nonnegative(),
	termFailures: z.int().nonnegative(),
	discovered: z.int().nonnegative(),
	temporalInputs: z.array(slug).max(10000).default([]),
});
const disputeSchema = z.array(
	z.object({
		field: slug.or(z.enum(["resetZone", "resetBasis"])),
		from: z.iso.date().nullable(),
		until: z.iso.date().nullable(),
	}),
);
function monitorReport(
	run: z.infer<typeof runSchema> | null,
	date: string,
	expiredRules: number,
	providers: number,
) {
	const op = run?.operations;
	if (op && providers !== op.inspected)
		throw Error("MONITOR_POPULATION_MISMATCH");
	const usable = !!op && op.updated + op.unchanged > 0;
	const health = !run
		? "unobserved"
		: run.failed
			? "failed"
			: !op?.inspected
				? "unobserved"
				: !usable
					? "failed"
					: op.failed ||
							op.unsupported ||
							op.quarantined ||
							run.failures ||
							run.termFailures ||
							op.proposal === "failed" ||
							op.proposal === "blocked"
						? "degraded"
						: "healthy";
	return {
		date,
		health,
		inspected: op?.inspected ?? null,
		updated: op?.updated ?? null,
		unchanged: op?.unchanged ?? null,
		unsupported: op?.unsupported ?? null,
		failed: op?.failed ?? null,
		quarantined: op?.quarantined ?? null,
		discovered: run?.discovered ?? null,
		proposal: op?.proposal ?? null,
		durationMs: run?.durationMs ?? null,
		expiredRules,
		lastSuccessfulObservation: usable && !run?.failed ? date : null,
		lastSuccessfulExecution: health === "healthy" ? date : null,
	};
}
export function monitorStatus(
	m: ReturnType<typeof monitorReport>,
	asOf: string,
) {
	z.iso.date().parse(asOf);
	if (m.date > asOf) throw Error("FUTURE_MONITOR_REPORT");
	return m.date < asOf && m.health !== "unobserved" ? "stale" : m.health;
}
function index(snapshot: Snapshot) {
	return new Map(
		snapshot.plans.flatMap((p) =>
			p.rules.map((r) => [r.id, { p, r }] as const),
		),
	);
}
function changed(a: Rule, b: Rule) {
	const { limit: x, termEvidence: tx, fieldEvidence: fx, ...s } = a;
	const { limit: y, termEvidence: ty, fieldEvidence: fy, ...t } = b;
	return compare(x, y) !== 0 || JSON.stringify(s) !== JSON.stringify(t);
}
export function coverage(
	now: Snapshot,
	previous: Snapshot,
	date: string,
	raw?: unknown,
) {
	z.iso.date().parse(date);
	const run = raw === undefined ? null : runSchema.parse(raw);
	const old = index(previous),
		current = index(now);
	const conditional = new Set(run?.temporalInputs);
	for (const id of conditional)
		if (!current.has(id)) throw new Error("UNKNOWN_RULE");
	const rows = Array.from(current, ([id, { p, r }]) => {
		const terms = [p.source, ...(r.termEvidence ? [r.termEvidence] : [])];
		const gaps = unsupported(r, date);
		const expired =
			terms.some((t) => t.reviewDue <= date) ||
			!!r.fieldEvidence?.citations.some((c) => c.reviewDue <= date);
		const inactive =
			terms.some((t) => t.checkedAt > date || t.reviewDue <= date) ||
			!!(r.effectiveTo && r.effectiveTo <= date) ||
			!!(r.effectiveFrom && r.effectiveFrom > date);
		const disputes = disputeSchema
			.parse(Reflect.get(r, "disputes") ?? [])
			.filter(
				(d) => (!d.from || d.from <= date) && (!d.until || date < d.until),
			);
		const missingAggregation =
			!r.aggregation ||
			r.aggregation === "pending" ||
			gaps.includes("aggregation");
		const missingReset =
			r.resetZone === "unknown" ||
			(calendarWindow(r.window) && !r.resetZone) ||
			gaps.includes("resetZone") ||
			gaps.includes("resetBasis");
		const eligibilityGap =
			[p.trial, p.card, p.commercial, p.overage].includes("unknown") ||
			gaps.includes("eligibility");
		const eligibilityConflict = disputes.some((d) => d.field === "eligibility");
		const dashboard = !inactive && !disputes.length && !gaps.length;
		const historical = dashboard && !missingAggregation && !missingReset;
		const projection = historical && r.resetBasis !== "billing-cycle";
		const customer =
			dashboard &&
			!projection &&
			conditional.has(id) &&
			r.window === "month" &&
			r.aggregation === "sum" &&
			!missingAggregation &&
			r.resetBasis === "billing-cycle";
		const category = projection
			? "catalog"
			: customer
				? "customer-period"
				: dashboard
					? "dashboard-only"
					: "reference-only";
		return {
			id,
			historical,
			accountAnchorRequired: r.resetBasis === "billing-cycle",
			category,
			dashboard,
			missingAggregation,
			missingReset,
			eligibilityGap,
			eligibilityConflict,
			expired,
			disputed: !!disputes.length,
			gaps,
		};
	}).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
	const count = (category: string) =>
		rows.filter((r) => r.category === category).length;
	const providers = (s: Snapshot) => new Set(s.plans.map((p) => p.provider));
	const known = providers(previous);
	const total = rows.length,
		projectable = rows.filter((r) => r.historical).length;
	const ids = [...current.keys()].sort();
	const prior = (id: string) => old.get(id);
	const health = run
		? run.failed
			? "failed"
			: run.failures || run.termFailures
				? "degraded"
				: "healthy"
		: "unobserved";
	return {
		date,
		snapshot: now.digest,
		version: now.version,
		previous: previous.digest,
		previousVersion: previous.version,
		providers: providers(now).size,
		monitor: monitorReport(
			run,
			date,
			rows.filter((r) => r.expired).length,
			providers(now).size,
		),
		total,
		projectable,
		unresolved: total - projectable,
		ratio: total ? projectable / total : null,
		catalogOnly: count("catalog"),
		currentUnresolved: total - count("catalog"),
		customerPeriod: count("customer-period"),
		dashboardOnly: count("dashboard-only"),
		referenceOnly: count("reference-only"),
		indicators: Object.fromEntries(
			(
				[
					"accountAnchorRequired",
					"dashboard",
					"missingAggregation",
					"missingReset",
					"eligibilityGap",
					"eligibilityConflict",
					"expired",
					"disputed",
				] as const
			).map((k) => [k, rows.filter((r) => r[k]).length]),
		),
		health,
		durationMs: run?.durationMs ?? null,
		failures: run?.failures ?? null,
		termFailures: run?.termFailures ?? null,
		discovered: run?.discovered ?? null,
		delta: {
			newProviders: [...providers(now)].filter((p) => !known.has(p)).sort(),
			added: ids.filter((id) => !old.has(id)),
			removed: [...old.keys()].filter((id) => !current.has(id)).sort(),
			corrected: ids.filter((id) => {
				const a = prior(id),
					b = current.get(id);
				return (
					a &&
					b &&
					(a.p.id !== b.p.id ||
						a.p.provider !== b.p.provider ||
						(["commercial", "trial", "overage", "card", "name"] as const).some(
							(k) => a.p[k] !== b.p[k],
						) ||
						changed(a.r, b.r))
				);
			}),
			evidenceChanged: ids.filter((id) => {
				const a = prior(id),
					b = current.get(id);
				return (
					a &&
					b &&
					JSON.stringify([a.p.source, a.r.termEvidence, a.r.fieldEvidence]) !==
						JSON.stringify([b.p.source, b.r.termEvidence, b.r.fieldEvidence])
				);
			}),
		},
		rows,
	};
}
export function markdown(r: ReturnType<typeof coverage>) {
	return [
		"### Accepted catalog coverage",
		"",
		...Object.entries(r)
			.filter(([k]) => k !== "rows")
			.map(
				([k, v]) =>
					`- **${k}** ${typeof v === "object" && v !== null ? JSON.stringify(v).replaceAll(/[^a-zA-Z0-9.,:{}"_ -]/g, "?") : (v ?? "unobserved")}`,
			),
	].join("\n");
}
if (import.meta.main) {
	const [day, format] = process.argv.slice(2);
	const load = (suffix: string) =>
		parseReferenceCatalog(
			readFileSync(
				new URL(`../data/references${suffix}.json`, import.meta.url),
			),
		);
	const report = coverage(
		load(""),
		load("-previous"),
		day,
		format === "monitor" ? JSON.parse(readFileSync(0, "utf8")) : undefined,
	);
	console.log(format === "json" ? JSON.stringify(report) : markdown(report));
}
