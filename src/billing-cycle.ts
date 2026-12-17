/// <reference lib="esnext.temporal" />
import { z } from "zod";
import type { Plan } from "./catalog.ts";

export const billingCycle = z.strictObject({
	anchor: z.iso.date().refine((d) => d >= "1900-01-01"),
	zone: z
		.string()
		.max(80)
		.regex(/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/)
		.refine((zone) => {
			try {
				new Intl.DateTimeFormat("en", { timeZone: zone });
				return true;
			} catch {
				return false;
			}
		}),
	reset: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
	duration: z.literal("month"),
});
export const cyclePeriod = z.strictObject({
	start: z.iso.datetime(),
	end: z.iso.datetime(),
	source: z.literal("caller"),
});

// Resolve wall-clock boundaries on the server without silently shifting gaps or folds.
function boundary(date: string, reset: string, zone: string) {
	return Temporal.ZonedDateTime.from(date + "T" + reset + "[" + zone + "]", {
		disambiguation: "reject",
	}).epochMilliseconds;
}

export function periodFor(
	rule: Plan["rules"][number],
	cycle: z.infer<typeof billingCycle> | undefined,
	start: number,
	last = start,
) {
	if (!cycle) return;
	const { anchor, zone, reset } = cycle;
	if (
		rule.resetBasis !== "billing-cycle" ||
		rule.window !== "month" ||
		rule.aggregation !== "sum" ||
		(rule.resetZone && rule.resetZone !== "unknown" && rule.resetZone !== zone)
	)
		throw new RangeError("INVALID_INPUT");
	const day = Number(anchor.slice(-2));
	try {
		const at = boundary(anchor, reset, zone);
		if (at > start) throw new RangeError("INVALID_INPUT");
		const local =
			Temporal.Instant.fromEpochMilliseconds(start).toZonedDateTimeISO(zone);
		const edge = (delta: number) => {
			const date = new Date(Date.UTC(local.year, local.month - 1 + delta, day));
			if (date.getUTCDate() !== day) return;
			return boundary(date.toISOString().slice(0, 10), reset, zone);
		};
		const pivot = edge(0);
		if (pivot === undefined) return;
		const left = pivot <= start ? pivot : edge(-1);
		const right = pivot <= start ? edge(1) : pivot;
		if (left === undefined || right === undefined || left < at || last >= right)
			return;
		return {
			start: new Date(left).toISOString(),
			end: new Date(right).toISOString(),
			source: "caller" as const,
		};
	} catch {
		throw new RangeError("INVALID_INPUT");
	}
}
