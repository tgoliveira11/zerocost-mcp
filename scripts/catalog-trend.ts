import { readFileSync, readSync } from "node:fs";
import { z } from "zod";
import { catalogCoverage } from "../src/coverage.ts";
import { parseReferenceCatalog } from "../src/release.ts";

type Point = ReturnType<typeof catalogCoverage>;
export function compareCoverage(a: Point, b: Point) {
	const snapshotChanged = a.snapshot !== b.snapshot;
	const methodologyChanged = a.methodology !== b.methodology;
	if (methodologyChanged)
		return { snapshotChanged, methodologyChanged, alerts: null };
	const alerts: string[] = [];
	if (b.catalogOnly < a.catalogOnly) alerts.push("catalog-only-decreased");
	if (b.currentUnresolved > a.currentUnresolved)
		alerts.push("unresolved-increased");
	if (b.referenceOnly > a.referenceOnly)
		alerts.push("reference-only-increased");
	if (b.indicators.expired > a.indicators.expired)
		alerts.push("expired-increased");
	if (b.indicators.disputed > a.indicators.disputed)
		alerts.push("disputes-increased");
	return { snapshotChanged, methodologyChanged, alerts };
}

export function catalogTrend(
	start: string,
	end: string,
	batches: readonly { date: string; snapshot: Buffer }[],
) {
	const first = Date.parse(z.iso.date().parse(start));
	const last = Date.parse(z.iso.date().parse(end));
	const length = (last - first) / 86400000 + 1;
	if (!(length >= 1 && length <= 366) || batches.length > 732)
		throw Error("INVALID_RANGE");
	const points = new Map<string, Point>();
	for (const { date, snapshot } of batches) {
		if (
			!z.iso.date().safeParse(date).success ||
			date < start ||
			date > end ||
			snapshot.length > 4 * 1024 * 1024
		)
			throw Error("INVALID_BATCH");
		const current = catalogCoverage(parseReferenceCatalog(snapshot), {
			as_of: date,
		});
		const prior = points.get(date);
		if (prior && prior.snapshot !== current.snapshot)
			throw Error("CONFLICTING_SNAPSHOT");
		points.set(date, current);
	}
	let prior: Point | null = null;
	return Array.from({ length }, (_, i) => {
		const date = new Date(first + i * 86400000).toISOString().slice(0, 10);
		const coverage = points.get(date) ?? null;
		const comparison =
			prior && coverage ? compareCoverage(prior, coverage) : null;
		prior = coverage;
		return { date, coverage, comparison };
	});
}

// A moving current/previous pair must never silently replace the review fixture.
export function replayBaseline(snapshot: Buffer) {
	const days = Array.from({ length: 15 }, (_, index) => ({
		date: `2026-12-${17 + index}`,
		snapshot,
	}));
	const result = catalogTrend("2026-12-17", "2026-12-31", days);
	if (
		result[0].coverage?.snapshot !==
		"c2e038e70c369cdcd2334ebeb69ac8769dbb047c01bf1b3055847898506e9672"
	)
		throw Error("UNEXPECTED_BASELINE");
	return result;
}
function readSnapshot() {
	const bytes = Buffer.alloc(4194305);
	let used = 0;
	while (used < bytes.length) {
		const n = readSync(0, bytes, used, bytes.length - used, null);
		if (n === 0) return bytes.subarray(0, used);
		used += n;
	}
	throw Error("OVERSIZED_SNAPSHOT");
}
if (import.meta.main) {
	try {
		const [start, end, ...items] = process.argv.slice(2);
		if (start === "--replay" && end === undefined) {
			console.log(JSON.stringify(replayBaseline(readSnapshot())));
		} else {
			if (items.length > 732) throw Error();
			const current = readFileSync(
				new URL("../data/references.json", import.meta.url),
			);
			const previous = readFileSync(
				new URL("../data/references-previous.json", import.meta.url),
			);
			console.log(
				JSON.stringify(
					catalogTrend(
						start,
						end,
						items.map((item) => {
							const [date, kind, ...extra] = item.split("=");
							if (extra.length || !["previous", "current"].includes(kind))
								throw Error();
							return {
								date,
								snapshot: kind === "current" ? current : previous,
							};
						}),
					),
				),
			);
		}
	} catch {
		console.error("Invalid offline catalog trend input.");
		process.exitCode = 1;
	}
}
