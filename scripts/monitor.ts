import { spawnSync } from "node:child_process";
import queue from "../data/source-queue.json" with { type: "json" };
import { loadCatalog } from "../src/catalog.ts";
import { history } from "../src/history.ts";
import { today } from "../src/validation.ts";

// Only an independently prepared, already pushed review branch can be proposed.
// This path is manual and separate from read-only checks. It cannot merge.
export function proposal(branch: string) {
	if (!/^codex\/catalog-review-[a-f0-9]{64}$/.test(branch))
		throw new RangeError("Invalid branch");
	return [
		"pr",
		"create",
		"--draft",
		"--repo",
		"tgoliveira11/zerocost-mcp",
		"--head",
		branch,
		"--base",
		"main",
		"--title",
		"Catalog evidence review " + branch.slice(-12),
		"--body",
		"Review independently. Check attribution, dates, canonical ownership, scope, source permissions, tests and rollback. No activation or merge.",
	];
}
export function monitor(cadence: string) {
	const period =
		(
			{
				"17 3 * * *": "daily",
				"37 4 * * 2": "weekly",
				"47 5 1 * *": "monthly",
			} as Record<string, string>
		)[cadence] ?? "manual";
	const report = history(loadCatalog(), { from: "0.1.0", to: "0.1.1" });
	return {
		period,
		checkedAt: today(),
		lastProviderSuccess: null,
		collection: "disabled",
		pending: report.pendingReviews,
		blocked: report.blocked,
		overdue: report.overdue,
		fixtureChanges: report.changes.length,
		reviewQueue: queue
			.filter(
				(q) =>
					period === "manual" ||
					period === "monthly" ||
					(q.mode !== "reference_only" &&
						(period === "weekly" || q.mode === "licensed_source")),
			)
			.map((q) => q.name),
	};
}
if (import.meta.main) {
	if (process.argv[2] === "propose") {
		const outcome = spawnSync("gh", proposal(process.argv[3] ?? ""), {
			stdio: "inherit",
			timeout: 30000,
		});
		process.exitCode = outcome.status ?? 1;
	} else console.log(JSON.stringify(monitor(process.env.CADENCE ?? "")));
}
