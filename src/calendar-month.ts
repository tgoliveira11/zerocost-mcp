/// <reference lib="esnext.temporal" />
import { z } from "zod";
import type { Plan } from "./catalog.ts";
import { activeDisputes, unsupported } from "./field-evidence.ts";
import { add, amount } from "./math.ts";

const events = z
	.array(
		z.strictObject({ at: z.iso.datetime({ precision: 3 }), quantity: amount }),
	)
	.min(1)
	.max(4096);

// Only already normalized, instantaneous increments for the same meter and pool.
// A partial event stream never implies a balance.
export function allocateMonths(
	plan: Plan,
	ruleId: string,
	input: unknown,
	asOf: string,
) {
	const data = events.parse(input).sort((a, b) => a.at.localeCompare(b.at));
	z.iso.date().parse(asOf);
	const r = plan.rules.find((x) => x.id === ruleId);
	const t = r?.termEvidence;
	const first = data[0].at.slice(0, 10),
		last = data[data.length - 1].at.slice(0, 10);
	const through = last > asOf ? last : asOf;
	if (
		!r ||
		!t ||
		r.resetAt !== "first-day-midnight" ||
		r.resetBasis !== "calendar-month" ||
		r.window !== "month" ||
		!r.resetZone ||
		r.resetZone === "unknown" ||
		r.aggregation !== "sum" ||
		!t.fields.includes("resetBasis") ||
		!t.fields.includes("resetZone") ||
		!t.fields.includes("resetAt") ||
		!t.fields.includes("aggregation") ||
		[plan.source, t].some(
			(s) =>
				s.checkedAt > asOf || s.checkedAt > first || s.reviewDue <= through,
		) ||
		(r.effectiveFrom && first < r.effectiveFrom) ||
		(r.effectiveTo && last >= r.effectiveTo) ||
		activeDisputes(r, first, last).length ||
		unsupported(r, first < asOf ? first : asOf, through).length
	)
		return { status: "UNKNOWN" as const, periods: [] };
	const periods = new Map<
		string,
		{ start: string; end: string; usage: string }
	>();
	try {
		for (const event of data) {
			const local = Temporal.Instant.from(event.at).toZonedDateTimeISO(
				r.resetZone,
			);
			const date = local.toPlainDate().with({ day: 1 });
			function midnight(d: Temporal.PlainDate) {
				return Temporal.ZonedDateTime.from(`${d}T00:00[${local.timeZoneId}]`, {
					disambiguation: "reject",
				})
					.toInstant()
					.toString({ fractionalSecondDigits: 3 });
			}
			const start = midnight(date);
			const period = periods.get(start) ?? {
				start,
				end: midnight(date.add({ months: 1 })),
				usage: "0",
			};
			period.usage = add(period.usage, event.quantity);
			periods.set(start, period);
		}
	} catch {
		return { status: "UNKNOWN" as const, periods: [] };
	}
	return {
		status: "REFERENCE_ONLY" as const,
		condition: r.condition,
		periods: [...periods.values()],
	};
}
