/** Offline preflight. Read only the named local review packet. No promotion. */
import { readFileSync } from "node:fs";
import queue from "../data/source-queue.json" with { type: "json" };
import { canonical, planDigest, requiredProviders } from "../src/catalog.ts";
import { prepareRelease, requiredFields } from "../src/release.ts";

function read(name: string) {
	return JSON.parse(
		readFileSync(
			new URL(`../private-evidence/${name}.json`, import.meta.url),
			"utf8",
		),
	);
}
function run() {
	const asOf = new Date().toISOString().slice(0, 10);
	if (process.argv[2] === "release") {
		const { digest, payload } = prepareRelease(read("release-proposal"), asOf);
		console.log(
			JSON.stringify({
				state: "preview-only",
				version: payload.version,
				digest,
			}),
		);
		return;
	}
	const plans = canonical(read("g1-research"));
	const rows = plans.map((p) => {
		const pointer = queue.find((q) => q.name === p.provider);
		if (
			!pointer ||
			pointer.mode === "reference_only" ||
			pointer.url !== p.source.url ||
			p.source.rights !== "pending"
		)
			throw new Error("Invalid source route");
		const gaps: string[] = ["independent-review", "field-attribution"];
		if (pointer.status !== "source_approved") gaps.push("rights");
		if (p.source.checkedAt > asOf || p.source.reviewDue <= asOf)
			gaps.push("stale");
		if (p.trial !== "no") gaps.push("recurrence");
		if (p.regions.includes("unknown")) gaps.push("region");
		if (p.rules.some((r) => !r.aggregation)) gaps.push("aggregation");
		if (
			p.rules.some(
				(r) =>
					["day", "month", "week", "year"].includes(r.window) && !r.resetZone,
			)
		)
			gaps.push("reset-zone");
		return { id: p.id, digest: planDigest(p), fields: requiredFields(p), gaps };
	});
	console.log(
		JSON.stringify(
			{
				state: "research-only",
				asOf,
				requiredProviders,
				count: rows.length,
				rows,
			},
			null,
			2,
		),
	);
}
try {
	run();
} catch {
	console.error(
		"Review preflight failed. Check the private input, source routing, review dates and decisions.",
	);
	process.exitCode = 1;
}
