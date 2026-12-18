import { readSync } from "node:fs";
import { z } from "zod";

const day = z.iso.date();
const count = z.int().min(0).max(1000000).nullable();
const summary = z
	.strictObject({
		date: day,
		health: z.enum(["unobserved", "failed", "degraded", "healthy"]),
		inspected: count,
		updated: count,
		unchanged: count,
		unsupported: count,
		failed: count,
		quarantined: count,
		discovered: z.int().nonnegative().nullable(),
		proposal: z.enum(["none", "candidate", "failed", "blocked"]).nullable(),
		durationMs: z.int().nonnegative().nullable(),
		expiredRules: z.int().nonnegative(),
		lastSuccessfulExecution: day.nullable(),
		lastSuccessfulObservation: day.nullable(),
	})
	.refine((r) => {
		const outcomes = [
			r.updated,
			r.unchanged,
			r.unsupported,
			r.failed,
			r.quarantined,
		];
		if (r.inspected === null)
			return (
				outcomes.every((n) => n === null) &&
				r.proposal === null &&
				r.lastSuccessfulExecution === null &&
				r.lastSuccessfulObservation === null &&
				(r.health === "failed" || r.health === "unobserved")
			);
		if (
			outcomes.includes(null) ||
			r.proposal === null ||
			outcomes.reduce<number>((a, n) => a + (n ?? 0), 0) !== r.inspected
		)
			return false;
		const usable = !!(r.updated || r.unchanged);
		if (
			(r.health === "unobserved" && r.inspected !== 0) ||
			r.discovered === null
		)
			return false;
		if ((r.health === "healthy" || r.health === "degraded") && !usable)
			return false;
		if (
			r.health === "healthy" &&
			(r.failed ||
				r.unsupported ||
				r.quarantined ||
				r.proposal === "failed" ||
				r.proposal === "blocked")
		)
			return false;
		return (
			r.lastSuccessfulExecution === (r.health === "healthy" ? r.date : null) &&
			r.lastSuccessfulObservation ===
				(usable && r.health !== "failed" ? r.date : null)
		);
	});

const scheduled = (date: string) => Date.parse(`${day.parse(date)}T03:17:00Z`);
const interval = 86400000;
export function monitorTrend(
	start: string,
	end: string,
	asOf: string,
	reports: unknown,
) {
	const first = scheduled(start),
		last = scheduled(end),
		now = Date.parse(z.iso.datetime().parse(asOf));
	const length = (last - first) / interval + 1;
	if (
		!(length >= 1 && length <= 366) ||
		!Array.isArray(reports) ||
		reports.length > 732
	)
		throw Error("INVALID_WINDOW");
	const runs = new Map<string, z.infer<typeof summary>>();
	for (const raw of reports) {
		const r = summary.safeParse(raw);
		if (!r.success) throw Error("INVALID_SUMMARY");
		const m = r.data;
		if (m.date < start || m.date > end || scheduled(m.date) > now)
			throw Error("OUTSIDE_WINDOW");
		const prior = runs.get(m.date);
		if (prior && JSON.stringify(prior) !== JSON.stringify(m))
			throw Error("CONFLICTING_RUN");
		runs.set(m.date, m);
	}
	const counts = {
		healthy: 0,
		degraded: 0,
		failed: 0,
		missing: 0,
		pending: 0,
		proposalFailures: 0,
		blockedProposals: 0,
	};
	const points = Array.from({ length }, (_, i) => {
		const at = first + i * interval;
		const date = new Date(at).toISOString().slice(0, 10);
		const m = runs.get(date);
		const health =
			!m || m.health === "unobserved"
				? now >= at + interval
					? "missing"
					: "pending"
				: m.health;
		counts[health]++;
		if (m?.proposal === "failed") counts.proposalFailures++;
		if (m?.proposal === "blocked") counts.blockedProposals++;
		return { date, health, summary: m ?? null };
	});
	return { asOf, counts, points };
}

const scheduledRun = z.strictObject({
	event: z.literal("schedule"),
	runId: z.string().regex(/^[1-9][0-9]{0,19}$/),
	completedAt: z.iso.datetime({ precision: 3 }),
	summary,
});
export function scheduledTrend(
	start: string,
	end: string,
	asOf: string,
	reports: unknown,
) {
	const now = Date.parse(z.iso.datetime().parse(asOf));
	const rows = z.array(scheduledRun).max(732).parse(reports);
	const runs = new Map<string, string>();
	const days = new Set<string>();
	const late: string[] = [];
	const observed = [];
	for (const row of rows) {
		const text = JSON.stringify(row);
		const prior = runs.get(row.runId);
		if (prior === text) continue;
		const date = row.summary.date;
		const at = scheduled(date),
			completed = Date.parse(row.completedAt);
		if (
			prior ||
			days.has(date) ||
			date < start ||
			date > end ||
			completed < at ||
			completed > now
		)
			throw Error("CONFLICTING_RUN");
		runs.set(row.runId, text);
		days.add(date);
		if (completed >= at + interval) late.push(date);
		else observed.push(row.summary);
	}
	return { ...monitorTrend(start, end, asOf, observed), lateDays: late.sort() };
}
function readBatch() {
	const data = Buffer.alloc(1048577);
	let length = 0;
	while (length < data.length) {
		const n = readSync(0, data, length, data.length - length, null);
		if (!n) return JSON.parse(data.toString("utf8", 0, length));
		length += n;
	}
	throw Error("OVERSIZED_BATCH");
}

if (import.meta.main) {
	try {
		const [start, end, asOf, mode, ...extra] = process.argv.slice(2);
		if (extra.length || (mode !== undefined && mode !== "--scheduled"))
			throw Error();
		const render = mode === "--scheduled" ? scheduledTrend : monitorTrend;
		console.log(JSON.stringify(render(start, end, asOf, readBatch())));
	} catch {
		console.error("Invalid offline monitor trend input.");
		process.exitCode = 1;
	}
}
