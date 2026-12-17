import { callTool, DiscoveryError } from "./discovery.ts";
import { loadActiveCatalog } from "./release.ts";

try {
	let [name, json, ...extra] = process.argv.slice(2);
	if (name === "inspect") {
		const { readLocal, readPublic } = await import("./repo-local.ts");
		const [root, ref, ...paths] = extra;
		if (!root || !ref) throw new DiscoveryError("INVALID_INPUT");
		try {
			const files =
				json === "--root"
					? readLocal(root, [ref, ...paths])
					: json === "--github"
						? await readPublic(root, ref, paths)
						: null;
			if (!files) throw new DiscoveryError("INVALID_INPUT");
			json = JSON.stringify({ files });
			name = "inspect_repository";
			extra = [];
		} catch {
			throw new DiscoveryError("INVALID_INPUT");
		}
	}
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
