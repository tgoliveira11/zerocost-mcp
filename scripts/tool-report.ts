import { z } from "zod";
import { rejectionOutcome } from "../src/telemetry.ts";
import {
	type TelemetryAttributes,
	telemetryAttributes,
} from "../src/telemetry-policy.ts";

const count = z.int().nonnegative();
const counters = z.strictObject({
	every: z.int().min(1).max(10000),
	eligible: count,
	selected: count,
	completed: count,
	dropped: count,
	pending: count,
	selectionRate: z.number().min(0).max(1).nullable().optional(),
	billingExact: z.literal(false).optional(),
	partial: z.boolean().optional(),
});

// One reset-to-snapshot local counter interval, never a difference of snapshots.
export function observationCoverage(raw: unknown, size: number) {
	const parsed = counters.safeParse(raw);
	if (!parsed.success || size < 1 || size > 100000) return null;
	const {
		every,
		eligible,
		selected,
		completed,
		dropped,
		pending,
		selectionRate,
		partial,
	} = parsed.data;
	if (
		completed !== size ||
		Math.floor(eligible / every) !== selected ||
		completed + dropped + pending !== selected ||
		(selectionRate !== undefined && selectionRate !== selected / eligible)
	)
		return null;
	return {
		every,
		eligible,
		selected,
		completed,
		dropped,
		pending,
		partial: partial === true || every > 1 || dropped > 0 || pending > 0,
	};
}

type Bucket = Pick<TelemetryAttributes, "protocol" | "tool" | "outcome"> & {
	count: number;
};

export function toolReport(events: unknown, raw: unknown) {
	try {
		if (!Array.isArray(events)) return null;
		const coverage = observationCoverage(raw, events.length);
		if (!coverage) return null;
		const groups = new Map<string, Bucket>();
		for (const item of events) {
			const event = telemetryAttributes(item);
			if (!event || (event.protocol !== "mcp" && event.protocol !== "rest"))
				return null;
			const { protocol, tool, outcome } = event;
			if (
				tool === "transport"
					? event.status === undefined ||
						event.status < 400 ||
						outcome !== rejectionOutcome(event.status) ||
						event.durationMs !== undefined ||
						event.responseBytes !== undefined
					: event.status !== undefined || outcome === "limited"
			)
				return null;
			const key = [protocol, tool, outcome].join("/");
			const row = groups.get(key);
			if (row) row.count++;
			else groups.set(key, { protocol, tool, outcome, count: 1 });
		}
		const tools: Bucket[] = [];
		const transport: Omit<Bucket, "tool">[] = [];
		for (const key of [...groups.keys()].sort()) {
			const row = groups.get(key);
			if (!row) return null;
			if (row.tool === "transport")
				transport.push({
					protocol: row.protocol,
					outcome: row.outcome,
					count: row.count,
				});
			else tools.push(row);
		}
		return { coverage, observed: events.length, tools, transport };
	} catch {
		return null;
	}
}
