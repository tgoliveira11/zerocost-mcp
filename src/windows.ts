import { z } from "zod";
import { billingCycle } from "./billing-cycle.ts";
import { type Plan, slug } from "./catalog.ts";
import {
	add,
	amount,
	compare,
	floorRatio,
	multiply,
	subtract,
} from "./math.ts";

const instant = z.iso.datetime({ precision: 3 });
const day = 86400000;
const durations = new Map([
	["second", 1000],
	["minute", 60000],
	["hour", 3600000],
	["day", day],
	["week", 7 * day],
]);
export const distribution = z.strictObject({
	version: z.literal(1),
	planId: slug,
	ruleId: slug,
	pool: slug,
	policy: z.discriminatedUnion("kind", [
		z.strictObject({ kind: z.literal("fixed"), anchor: instant }),
		z.strictObject({ kind: z.literal("rolling") }),
		z.strictObject({
			kind: z.literal("calendar"),
			zone: billingCycle.shape.zone,
		}),
	]),
	completeFrom: instant,
	throughExclusive: instant,
	buckets: z
		.array(
			z.strictObject({ at: instant, base: amount, perUser: amount.optional() }),
		)
		.max(128),
});
type Input = z.infer<typeof distribution>;
type Rule = Plan["rules"][number];
type Totals = { fixed: string; slope: string; existing?: string };
export const windowProof = z.strictObject({
	kind: z.enum(["fixed", "rolling", "calendar"]),
	at: instant,
	source: z.literal("caller"),
});

function invalid(): never {
	throw new RangeError("INVALID_INPUT");
}

function windowStart(rule: Rule, policy: Input["policy"]) {
	if (rule.aggregation !== "sum") return invalid();
	if (policy.kind === "calendar") {
		if (
			!(rule.window === "day" || rule.window === "month") ||
			(rule.resetBasis && rule.resetBasis !== "calendar-" + rule.window) ||
			(rule.resetZone &&
				rule.resetZone !== "unknown" &&
				rule.resetZone !== policy.zone)
		)
			return invalid();
		return (at: number) => {
			const local = Temporal.Instant.fromEpochMilliseconds(
				at,
			).toZonedDateTimeISO(policy.zone);
			return (
				rule.window === "day" ? local : local.with({ day: 1 })
			).startOfDay().epochMilliseconds;
		};
	}
	const duration = durations.get(rule.window);
	if (!duration || rule.resetBasis) return invalid();
	if (policy.kind === "rolling") return (at: number) => at - duration + 1;
	const anchor = Date.parse(policy.anchor);
	return (at: number) =>
		anchor + Math.floor((at - anchor) / duration) * duration;
}

// Nonnegative point aggregates: maxima can occur only at the horizon start or a new timestamp.
export function windowBounds(
	rule: Rule,
	input: Input,
	totals: Totals,
	users: string,
	start: number,
	end: number,
) {
	const begin = windowStart(rule, input.policy);
	const from = Date.parse(input.completeFrom),
		until = Date.parse(input.throughExclusive);
	if (until <= from) return invalid();
	const initial = begin(start);
	if (
		from > initial ||
		until < end ||
		end - start > 366 * day ||
		totals.existing === undefined
	)
		return;
	const entries = input.buckets
		.map((b) => ({
			at: Date.parse(b.at),
			fixed: b.base,
			slope: b.perUser ?? "0",
		}))
		.sort((a, b) => a.at - b.at);
	let existing = "0",
		base = "0",
		rate = "0";
	for (const b of entries) {
		if (b.at < from || b.at >= end) return invalid();
		if (b.at < initial) continue;
		if (b.at < start) {
			if (compare(b.slope, "0")) return invalid();
			existing = add(existing, b.fixed);
		} else {
			base = add(base, b.fixed);
			rate = add(rate, b.slope);
		}
	}
	if (
		compare(existing, totals.existing) ||
		compare(base, totals.fixed) ||
		compare(rate, totals.slope)
	)
		return invalid();
	let left = 0,
		right = 0,
		fixed = "0",
		slope = "0",
		peak = "0",
		peakAt = start,
		capacity: string | null = null,
		over = false;
	const times = new Set([
		start,
		...entries.filter((b) => b.at >= start).map((b) => b.at),
	]);
	for (const at of times) {
		while (right < entries.length && entries[right].at <= at) {
			const b = entries[right++];
			fixed = add(fixed, b.fixed);
			slope = add(slope, b.slope);
		}
		const edge = begin(at);
		while (left < right && entries[left].at < edge) {
			const b = entries[left++];
			fixed = subtract(fixed, b.fixed);
			slope = subtract(slope, b.slope);
		}
		const use = add(fixed, multiply(users, slope));
		if (compare(use, peak) > 0) {
			peak = use;
			peakAt = at;
		}
		const room = subtract(rule.limit, fixed);
		if (compare(room, "0") < 0) {
			over = true;
			capacity = "0";
		} else if (compare(slope, "0") > 0) {
			const bound = floorRatio(room, slope);
			if (capacity === null || compare(bound, capacity) < 0) capacity = bound;
		}
	}
	return {
		peak,
		capacity,
		over,
		detail: {
			kind: input.policy.kind,
			at: new Date(peakAt).toISOString(),
			source: "caller" as const,
		},
	};
}
