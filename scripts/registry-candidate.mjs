// Historical local review only. No publisher, remote client or workflow hook.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

export const release = Object.freeze({
	version: "1.9.0-rc.1",
	sha: "2ad3e41ee94141f600fd2d6d631ece30bcd0a213",
	id: 487258298,
	artifact: "zerocost-mcp-1.9.0-rc.1.tgz",
	sha256: "002bd37983c42d8082984c215ea09caa107830e540b82865d941bc2947216049",
	url: "https://zerocost.tgoliveira11.tech/mcp",
});
const schema =
	"https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json";
const digest =
	"3fba09590c99f61735d234822279f4223fab9e300c0a81e81c91ab62a4114de0";
export function candidate(record) {
	if (!isDeepStrictEqual(record, release)) throw Error("Unreviewed release");
	return {
		$schema: schema,
		name: "io.github.tgoliveira11/zerocost-mcp",
		description:
			"Compare cloud free tiers and estimate workload quotas from a reference catalog.",
		version: record.version,
		repository: {
			url: "https://github.com/tgoliveira11/zerocost-mcp",
			source: "github",
		},
		remotes: [{ type: "streamable-http", url: record.url }],
	};
}
export function validate(value, bytes) {
	if (!isDeepStrictEqual(value, candidate(release)))
		throw Error("Manifest differs from reviewed remote profile");
	if (bytes !== undefined) {
		if (createHash("sha256").update(bytes).digest("hex") !== digest)
			throw Error("Unreviewed schema");
		const pinned = JSON.parse(bytes);
		// Zod cannot translate the package-only 'not' assertion. Strict equality above forbids packages.
		delete pinned.definitions.ServerDetail.properties.packages;
		z.fromJSONSchema(pinned).parse(value);
	}
	return true;
}
if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	const [file, extra] = process.argv.slice(2);
	if (extra !== undefined)
		throw Error("Expected at most one local schema path");
	const value = candidate(release);
	validate(value, file === undefined ? undefined : readFileSync(file));
	console.log(JSON.stringify(value, null, 2));
}
