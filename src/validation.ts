import { z } from "zod";
import { billingCycle, cyclePeriod, periodFor } from "./billing-cycle.ts";
import { calendarWindow, populationPolicy, slug } from "./catalog.ts";
import { eligibility, requirements } from "./eligibility.ts";
import { activeDisputes, unsupported } from "./field-evidence.ts";
import {
	add,
	amount,
	compare,
	convert,
	floorRatio,
	multiply,
	subtract,
} from "./math.ts";
import type { DiscoveryCatalog } from "./release.ts";
import { distribution, windowBounds, windowProof } from "./windows.ts";

const count = z
	.string()
	.max(38)
	.regex(/^(0|[1-9][0-9]*)$/);
export const population = populationPolicy
	.extend({
		counts: z.array(count).min(1).max(2),
		overlap: count.optional(),
	})
	.refine(
		(p) =>
			p.overlap === undefined ||
			(p.counts.length === 2 &&
				p.counts.every((n) => compare(n, p.overlap ?? "0") >= 0)),
	);
export function distinct(p: z.infer<typeof population>) {
	const [a, b] = p.counts;
	if (b === undefined) return a;
	if (p.overlap === undefined) return;
	return subtract(add(a, b), p.overlap);
}

export const measurement = z.strictObject({
	population: population.optional(),
	metric: slug,
	unit: z.string().regex(/^[a-zA-Z][a-zA-Z0-9-]{0,31}$/),
	window: slug,
	pool: slug,
	base: amount,
	existing: amount.optional(),
	perUser: amount.optional(),
	scope: slug.optional(),
});
export const role = z.strictObject({
	id: slug,
	planId: slug,
	capabilities: z.array(slug).min(1).max(12),
	usage: z.array(measurement).max(32),
});
export const snapshot = z
	.string()
	.regex(/^[a-f0-9]{64}$/)
	.optional();
export const workload = z.strictObject({
	distributions: z.array(distribution).min(1).max(4).optional(),
	cycles: z
		.array(
			z.strictObject({
				planId: slug,
				ruleId: slug,
				pool: slug,
				cycle: billingCycle,
			}),
		)
		.min(1)
		.max(20)
		.optional(),
	snapshot,
	roles: z.array(role).min(1).max(20),
	needs: requirements.optional(),
	users: z
		.string()
		.max(40)
		.regex(/^(0|[1-9][0-9]*)$/),
	horizonDays: z.int().min(1).max(3650).optional(),
});
export type Workload = z.infer<typeof workload>;
export const verdict = z.enum([
	"INCOMPATIBLE",
	"EXCEEDS_LIMIT",
	"UNKNOWN",
	"CONDITIONAL",
	"VERIFIED_WITHIN_LIMITS",
	"TRUNCATED",
]);
const nullable = z.string().nullable();
const proof = z.strictObject({
	windowPeak: windowProof.optional(),
	period: cyclePeriod.optional(),
	key: z.string(),
	roles: z.array(slug),
	source: z.string(),
	condition: z.string(),
	metric: slug,
	unit: z.string(),
	scope: slug,
	window: slug,
	pool: slug,
	usage: nullable,
	existing: nullable,
	limit: z.string(),
	slack: nullable,
	capacity: nullable,
	firstExcess: nullable,
	consequence: z.enum(["POSSIBLE_CHARGE", "NO_OVERAGE", "UNKNOWN"]),
	price: nullable,
	status: verdict,
});
export const evaluation = z.strictObject({
	status: verdict,
	proofs: z.array(proof),
	capacity: nullable,
	bottlenecks: z.array(z.string()),
	unknown: z.array(z.string()),
	incompatible: z.array(z.string()),
	conditional: z.array(z.string()),
	assumptions: z.array(z.string()),
	asOf: z.string(),
	users: z.string(),
});
export const today = () => new Date().toISOString().slice(0, 10);
const unique = (a: string[]) => [...new Set(a)].sort();
type Item = DiscoveryCatalog["plans"][number];
type Pool = {
	p: Item;
	r: Item["rules"][number];
	pool: string;
	ids: string[];
	fixed: string;
	slope: string;
	existing?: string;
	incomplete: boolean;
};
export function evaluate(
	catalog: DiscoveryCatalog,
	w: Workload,
	asOf = today(),
): z.infer<typeof evaluation> {
	const unknown: string[] = [],
		incompatible: string[] = [],
		conditional: string[] = [],
		assumptions: string[] = [];
	const missing = new Set<string>();
	const series = new Map<string, z.infer<typeof distribution>>();
	for (const input of w.distributions ?? []) {
		const k = [input.planId, input.ruleId, input.pool].join("/");
		if (series.has(k)) throw new RangeError("INVALID_INPUT");
		series.set(k, input);
	}
	const pools = new Map<string, Pool>();
	const ids = new Set<string>();
	const horizon = new Date(
		Date.parse(asOf) + (w.horizonDays ?? 1) * 86400000 - 1,
	)
		.toISOString()
		.slice(0, 10);
	if ("reference" in catalog)
		unknown.push("reference-only-confirm-provider-information");
	if (catalog.synthetic) conditional.push("synthetic-only");
	if (w.snapshot && w.snapshot !== catalog.digest)
		throw new RangeError("SNAPSHOT_NOT_FOUND");
	if (!/^\d+$/.test(w.users)) throw new RangeError("INVALID_INPUT");
	for (const component of [...w.roles].sort((a, b) =>
		a.id.localeCompare(b.id),
	)) {
		const { id, planId, usage } = component;
		if (ids.has(id)) throw new RangeError("INVALID_INPUT");
		ids.add(id);
		const p = catalog.plans.find((x) => x.id === planId);
		if (!p) {
			unknown.push(`${id}:missing-plan`);
			continue;
		}
		const check = eligibility(
			p,
			w.needs ?? {},
			component.capabilities,
			horizon,
		);
		for (const [k, values] of Object.entries(check)) {
			const target =
				k === "incompatible"
					? incompatible
					: k === "conditional"
						? conditional
						: unknown;
			for (const reason of values) target.push(`${id}:${reason}`);
		}
		const matched = new Set<number>();
		for (const r of p.rules) {
			const label = `${id}:${r.id}`;
			const disputed = activeDisputes(r, asOf, horizon);
			if (disputed.length) {
				unknown.push(
					`${label}:disputed:${disputed.map((d) => d.field).join(",")}`,
				);
				continue;
			}
			const gaps = unsupported(r, asOf, horizon);
			if (gaps.length) {
				unknown.push(`${label}:insufficient-evidence:${gaps.join(",")}`);
				continue;
			}
			if (
				p.source.checkedAt > asOf ||
				p.source.reviewDue <= horizon ||
				(r.termEvidence &&
					(r.termEvidence.checkedAt > asOf ||
						r.termEvidence.reviewDue <= horizon)) ||
				(r.effectiveFrom && r.effectiveFrom > asOf) ||
				(r.effectiveTo && r.effectiveTo <= horizon) ||
				("review" in p && p.review.decision.conflict !== false)
			) {
				unknown.push(`${label}:stale-or-conflict`);
				continue;
			}
			const ms = usage.filter((m, i) => {
				if (
					m.metric !== r.metric ||
					m.window !== r.window ||
					(m.scope && m.scope !== r.scope)
				)
					return false;
				matched.add(i);
				return true;
			});
			if (ms.length > 1) throw new RangeError("AMBIGUOUS_USAGE");
			const m = ms[0];
			if (!m) {
				missing.add(r.id);
				unknown.push(`${label}:missing-${r.window}`);
				continue;
			}
			const key = [p.provider, p.id, r.id, r.scope, m.pool].join("/");
			const b: Pool = pools.get(key) ?? {
				p,
				r,
				pool: m.pool,
				ids: [],
				fixed: "0",
				slope: "0",
				incomplete: false,
			};
			pools.set(key, b);
			b.ids.push(id);
			if (
				!series.has([p.id, r.id, m.pool].join("/")) &&
				(r.aggregation === "pending" ||
					(r.resetBasis !== "billing-cycle" && r.resetZone === "unknown") ||
					(!catalog.synthetic &&
						(!r.aggregation ||
							(calendarWindow(r.window) &&
								!r.resetZone &&
								r.resetBasis !== "billing-cycle"))))
			) {
				unknown.push(`${label}:unresolved-rule`);
				b.incomplete = true;
			}
			if (r.aggregation === "per-event" && b.ids.length > 1) {
				unknown.push(`${label}:event-distribution`);
				b.incomplete = true;
			}
			if (r.aggregation === "peak" && b.ids.length > 1) {
				unknown.push(`${key}:unconfirmed-peak-alignment`);
				b.incomplete = true;
			}
			if (!catalog.synthetic && w.needs?.prerequisitesMet !== true)
				unknown.push(`${label}:confirm-conditions`);
			if (m.population || r.population) {
				const x = m.population;
				if (
					!x ||
					!r.population ||
					b.ids.length !== 1 ||
					x.kind !== r.population.kind ||
					x.boundary !== r.population.boundary ||
					m.scope !== x.boundary ||
					m.unit !== "count" ||
					m.base !== "0" ||
					m.existing !== "0" ||
					(m.perUser ?? "0") !== "0"
				) {
					b.incomplete = true;
					unknown.push(label + ":incompatible-population");
					continue;
				}
				const total = distinct(x);
				if (total === undefined) {
					b.incomplete = true;
					unknown.push(label + ":unknown-overlap");
					continue;
				}
				b.fixed = total;
				b.existing = "0";
				conditional.push(label + ":caller-population");
				assumptions.push(
					[label, m.pool, x.kind, x.boundary, "inclusive-total", total].join(
						"|",
					),
				);
				continue;
			}
			const norm = (v: string) => convert(v, m.unit, r.unit);
			b.fixed = add(b.fixed, norm(m.base));
			b.slope = add(b.slope, norm(m.perUser ?? "0"));
			if (m.existing !== undefined) {
				const existing = norm(m.existing);
				if (b.existing !== undefined && compare(b.existing, existing) !== 0)
					throw new RangeError("CONFLICTING_EXISTING");
				b.existing = existing;
			}
			assumptions.push(
				[
					label,
					m.pool,
					m.base,
					m.perUser ?? "0",
					m.existing ?? "?",
					m.unit,
					m.window,
				].join("|"),
			);
		}
		if (usage.some((_, i) => !matched.has(i)))
			unknown.push(`${id}:unmatched-input`);
	}
	const proofs: z.infer<typeof proof>[] = [];
	const cycles = new Map<string, z.infer<typeof billingCycle>>();
	for (const c of w.cycles ?? []) {
		const k = [c.planId, c.ruleId, c.pool].join("/");
		if (cycles.has(k)) throw new RangeError("INVALID_INPUT");
		cycles.set(k, c.cycle);
	}
	for (const [key, b] of [...pools].sort(([a], [b]) => a.localeCompare(b))) {
		const { p, r } = b;
		const cycleKey = [p.id, r.id, b.pool].join("/");
		const d = series.get(cycleKey);
		series.delete(cycleKey);
		const bounds = d
			? windowBounds(
					r,
					d,
					b,
					w.users,
					Date.parse(asOf),
					Date.parse(horizon) + 86400000,
				)
			: undefined;
		if (d) {
			if (!bounds) {
				unknown.push(key + ":insufficient-distribution");
				b.incomplete = true;
			} else {
				conditional.push(key + ":caller-window");
				assumptions.push(key + "|caller|" + JSON.stringify(d.policy));
			}
		}
		const cycle = cycles.get(cycleKey);
		cycles.delete(cycleKey);
		const period = periodFor(
			r,
			cycle,
			Date.parse(asOf),
			Date.parse(horizon) + 86400000 - 1,
		);
		if (r.resetBasis === "billing-cycle") {
			if (!period) {
				b.incomplete = true;
				unknown.push(key + ":billing-cycle-required-or-crossed");
			} else {
				conditional.push(key + ":caller-billing-cycle");
				assumptions.push(key + "|caller|" + JSON.stringify(cycle));
			}
		}
		if (b.existing === undefined) unknown.push(`${key}:missing-existing`);
		const fixed = add(b.fixed, b.existing ?? "0");
		const minimum = bounds?.peak ?? add(fixed, multiply(w.users, b.slope));
		const known =
			!missing.has(r.id) && !b.incomplete && b.existing !== undefined;
		const exceed = !b.incomplete && compare(minimum, r.limit) > 0;
		const room = subtract(r.limit, fixed);
		const capacity = bounds
			? known
				? bounds.capacity
				: null
			: known && compare(b.slope, "0") > 0
				? compare(room, "0") < 0
					? "0"
					: floorRatio(room, b.slope)
				: null;
		proofs.push({
			...(bounds ? { windowPeak: bounds.detail } : {}),
			...(period ? { period } : {}),
			key,
			roles: b.ids,
			metric: r.metric,
			unit: r.unit,
			window: r.window,
			scope: r.scope,
			pool: b.pool,
			source: p.source.url,
			condition: r.condition,
			existing: b.existing ?? null,
			limit: r.limit,
			usage: known ? minimum : null,
			slack: known ? subtract(r.limit, minimum) : null,
			capacity,
			firstExcess:
				known && (bounds ? bounds.over : compare(room, "0") < 0)
					? "0"
					: capacity === null
						? null
						: add(capacity, "1"),
			status: exceed
				? "EXCEEDS_LIMIT"
				: (period || bounds || r.population) && known
					? "CONDITIONAL"
					: known && !("reference" in catalog)
						? "VERIFIED_WITHIN_LIMITS"
						: "UNKNOWN",
			consequence:
				p.overage === "yes"
					? "POSSIBLE_CHARGE"
					: p.overage === "no"
						? "NO_OVERAGE"
						: "UNKNOWN",
			price: null,
		});
	}
	if (series.size) unknown.push("unmatched-distribution");
	if (cycles.size) unknown.push("unmatched-billing-cycle");
	const ranked = proofs
		.filter((p) => p.capacity !== null)
		.sort(
			(a, b) =>
				compare(a.capacity ?? "0", b.capacity ?? "0") ||
				a.key.localeCompare(b.key),
		);
	const status = incompatible.length
		? "INCOMPATIBLE"
		: proofs.some((x) => x.status === "EXCEEDS_LIMIT")
			? "EXCEEDS_LIMIT"
			: unknown.length || !proofs.length
				? "UNKNOWN"
				: conditional.length
					? "CONDITIONAL"
					: "VERIFIED_WITHIN_LIMITS";
	return {
		status,
		asOf,
		users: w.users,
		proofs,
		unknown: unique(unknown),
		incompatible: unique(incompatible),
		conditional: unique(conditional),
		assumptions: unique(assumptions),
		capacity:
			unknown.length ||
			incompatible.length ||
			proofs.some((x) => x.firstExcess === "0")
				? null
				: (ranked[0]?.capacity ?? null),
		bottlenecks: ranked.map((x) => x.key),
	};
}
