// Consume normalized, locally supplied records. No network or corrective action.
import { pathToFileURL } from "node:url";
import { candidate, release } from "./registry-candidate.mjs";

const {
	name,
	version,
	repository,
	remotes: [remote],
} = candidate(release);
export const expected = Object.freeze({
	name,
	version,
	repository: repository.url,
	transport: remote.type,
	endpoint: remote.url,
});
export function compare(snapshot) {
	const decision = (status, fields = []) => ({
		status,
		review: status !== "MATCH",
		fields,
		correction: false,
	});
	if (snapshot?.complete !== true || !Array.isArray(snapshot.records))
		return decision("UNKNOWN");
	const rows = snapshot.records;
	if (!rows.length) return decision("MISSING");
	const keys = Object.keys(expected);
	for (const row of rows) {
		if (
			!row ||
			typeof row !== "object" ||
			Object.keys(row).length !== keys.length ||
			keys.some(
				(k) =>
					!Object.hasOwn(row, k) ||
					typeof row[k] !== "string" ||
					!row[k].trim() ||
					row[k].length > 512,
			)
		)
			return decision("UNKNOWN");
	}
	if (rows.length > 1) return decision("DUPLICATE", ["ownership"]);
	const row = rows[0];
	const drift = keys.filter((k) => expected[k] !== row[k]);
	if (!drift.length) return decision("MATCH");
	if (drift.length === 1 && drift[0] === "version")
		return decision("VERSION_MISMATCH", drift);
	return decision("CONFLICT", drift);
}
if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	if (process.argv.length !== 2) throw Error("Local examples only");
	for (const records of [
		null,
		[],
		[{ ...expected, version: "1.8.0-rc.1" }],
		[{ ...expected, transport: "sse" }],
		[expected, expected],
		[expected],
	]) {
		console.log(
			JSON.stringify(compare({ complete: records !== null, records })),
		);
	}
}
