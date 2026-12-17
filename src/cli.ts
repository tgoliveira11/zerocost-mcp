import { callTool, DiscoveryError } from "./discovery.ts";
import { loadActiveCatalog } from "./release.ts";

try {
	const [name, json, ...extra] = process.argv.slice(2);
	if (!name || !json || extra.length || Buffer.byteLength(json) > 65536)
		throw new DiscoveryError("INVALID_INPUT");
	let input: unknown;
	try {
		input = JSON.parse(json);
	} catch {
		throw new DiscoveryError("INVALID_INPUT");
	}
	console.log(JSON.stringify(callTool(loadActiveCatalog(), name, input)));
} catch (error) {
	const invalid = error instanceof DiscoveryError;
	console.error(
		JSON.stringify({ error: invalid ? error.message : "SERVICE_UNAVAILABLE" }),
	);
	process.exitCode = invalid ? 4 : 5;
}
