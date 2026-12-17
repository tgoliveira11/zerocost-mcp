import { z } from "zod";
import { calendarWindow, slug } from "./catalog.ts";
import { unsupported } from "./field-evidence.ts";
import { providerIndex } from "./providers.ts";
import type { DiscoveryCatalog } from "./release.ts";
import { snapshot, today } from "./validation.ts";

type Item = DiscoveryCatalog["plans"][number];
type Row = { p: Item; r: Item["rules"][number] };
const disputeSchema = z.array(
	z.object({
		field: slug.or(z.enum(["resetZone", "resetBasis"])),
		from: z.iso.date().nullable(),
		until: z.iso.date().nullable(),
	}),
);

// Omit conditional only to model potential customer-period requirements.
// The offline historical report instead supplies a set of validated input IDs.
export function coverageStats(
	current: ReadonlyMap<string, Row>,
	date: string,
	conditional?: ReadonlySet<string>,
) {
	z.iso.date().parse(date);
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
			(!conditional || conditional.has(id)) &&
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
	const total = rows.length,
		projectable = rows.filter((r) => r.historical).length;

	return {
		rows,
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
	};
}
export const coverageInput = z.strictObject({
	snapshot,
	as_of: z.iso.date().optional(),
});
const count = z.int().nonnegative();
export const coverageOutput = z.strictObject({
	status: z.literal("UNKNOWN"),
	snapshot: z.string().regex(/^[a-f0-9]{64}$/),
	as_of: z.iso.date(),
	methodology: z.literal("account-anchor-v1"),
	provider_count: count,
	plan_count: count,
	rule_count: count,
	catalogOnly: count,
	currentUnresolved: count,
	customerPeriod: count,
	dashboardOnly: count,
	referenceOnly: count,
	historical: z.strictObject({ projectable: count, unresolved: count }),
	indicators: z.strictObject({
		accountAnchorRequired: count,
		dashboard: count,
		missingAggregation: count,
		missingReset: count,
		eligibilityGap: count,
		eligibilityConflict: count,
		expired: count,
		disputed: count,
	}),
});
export function catalogCoverage(
	catalog: DiscoveryCatalog,
	args: z.infer<typeof coverageInput>,
) {
	if (args.snapshot !== undefined && args.snapshot !== catalog.digest)
		throw Error("SNAPSHOT_NOT_FOUND");
	const as_of = args.as_of ?? today();
	const current = new Map<string, Row>();
	for (const p of catalog.plans)
		for (const r of p.rules) {
			if (current.has(r.id)) throw Error("DUPLICATE_RULE");
			current.set(r.id, { p, r });
		}
	const stats = coverageStats(current, as_of);
	return coverageOutput.parse({
		status: "UNKNOWN",
		snapshot: catalog.digest,
		as_of,
		methodology: "account-anchor-v1",
		provider_count: providerIndex(catalog).length,
		plan_count: catalog.plans.length,
		rule_count: stats.total,
		historical: {
			projectable: stats.projectable,
			unresolved: stats.unresolved,
		},
		catalogOnly: stats.catalogOnly,
		currentUnresolved: stats.currentUnresolved,
		customerPeriod: stats.customerPeriod,
		dashboardOnly: stats.dashboardOnly,
		referenceOnly: stats.referenceOnly,
		indicators: stats.indicators,
	});
}
