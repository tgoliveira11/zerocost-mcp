// No network, environment input, credentials, workflow hooks or persistent writes.

import { pathToFileURL } from "node:url";
import { isDeepStrictEqual as same } from "node:util";
import { candidate, release } from "./registry-candidate.mjs";

export function fixture() {
	return {
		simulation: true,
		event: "manual-after-release",
		approval: {
			action: "simulate-listing",
			sha: release.sha,
			version: release.version,
		},
		gates: {
			privacy: true,
			rel08: true,
			cost: true,
			security: true,
			clients: true,
			identity: true,
		},
		github: { ...release, tag: "v" + release.version, draft: false },
		production: {
			primary: release.sha,
			alias: release.sha,
			phase: "confirmed",
		},
		manifest: candidate(release),
	};
}
export function rehearse(input, snapshot) {
	const result = (decision, records = []) => ({
		simulation: true,
		live: "HOLD",
		decision,
		records,
	});
	if (!same(input, fixture())) return result("BLOCKED");
	if (!Array.isArray(snapshot)) return result("UNKNOWN");
	if (snapshot.length === 0)
		return result("WOULD_CREATE", [candidate(release)]);
	if (snapshot.length === 1 && same(snapshot[0], candidate(release)))
		return result("ALREADY_PRESENT");
	return result("CONFLICT");
}
if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	if (process.argv.length !== 2) throw Error("Offline examples only");
	const sample = fixture();
	const first = rehearse(sample, []);
	console.log(
		JSON.stringify(
			{
				first,
				retry: rehearse(sample, first.records),
				interrupted: rehearse(sample, null),
				conflict: rehearse(sample, [{}]),
				push: rehearse({ ...sample, event: "push" }, []),
			},
			null,
			2,
		),
	);
}
