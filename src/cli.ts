#!/usr/bin/env node
import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { loadCatalog } from "./catalog.ts";
import { callTool, DiscoveryError, inputs } from "./discovery.ts";
import { loadActiveCatalog } from "./release.ts";
import { observe } from "./telemetry.ts";
import { today } from "./validation.ts";

const aliases = new Map(
	Object.entries({
		"catalog status": "get_catalog_status",
		"catalog get": "get_plan",
		"catalog list": "find_free_services",
		"snapshot verify": "get_catalog_status",
		quota: "estimate_quota",
		validate: "validate_architecture",
		capacity: "estimate_free_capacity",
		bottlenecks: "find_bottlenecks",
		threshold: "estimate_cost_threshold",
		design: "design_zero_cost_stack",
		compare: "compare_architectures",
		changes: "get_plan_changes",
		impact: "assess_change_impact",
		"deploy-plan": "generate_deployment_plan",
		inspect: "inspect_repository",
	}),
);
function invalid(): never {
	throw new DiscoveryError("INVALID_INPUT");
}
function inputFile(path: string) {
	const fd = openSync(
		path,
		constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
	);
	try {
		const stat = fstatSync(fd);
		if (!stat.isFile() || stat.size > 65536) invalid();
		const buf = Buffer.alloc(stat.size + 1);
		if (readSync(fd, buf, 0, buf.length, 0) !== stat.size) invalid();
		return new TextDecoder("utf-8", { fatal: true }).decode(
			buf.subarray(0, stat.size),
		);
	} finally {
		closeSync(fd);
	}
}
async function main(args: string[]) {
	const offline = args.includes("--offline");
	const rest = args.filter((x) => x !== "--offline" && x !== "--json");
	const command = rest.shift() ?? invalid();
	if (command === "mcp" && rest.length === 1 && rest[0] === "--stdio")
		return (await import("./mcp.ts")).startStdio();
	const raw = Object.hasOwn(inputs, command);
	const key = ["catalog", "snapshot"].includes(command)
		? command + " " + rest.shift()
		: command;
	const name = raw ? command : (aliases.get(key) ?? invalid());
	function option(flag: string) {
		const i = rest.indexOf(flag);
		if (i < 0) return;
		const value = rest.splice(i, 2)[1];
		if (!value || value.startsWith("--") || rest.includes(flag)) invalid();
		return value;
	}
	const version = option("--snapshot");
	const date = option("--as-of");
	if (date && date !== today()) throw new DiscoveryError("UNSUPPORTED");
	const catalog =
		version === "0.1.0" || version === "0.1.1"
			? loadCatalog(version)
			: loadActiveCatalog();
	if (version && version !== catalog.version && version !== catalog.digest)
		throw new DiscoveryError("SNAPSHOT_NOT_FOUND");
	if (
		name === "generate_deployment_plan" &&
		catalog.digest !== loadActiveCatalog().digest
	)
		invalid();
	const file = option("--input");
	let input: unknown;
	const selected = key === "inspect" && !file;
	try {
		if (selected) {
			const { readLocal, readPublic } = await import("./repo-local.ts");
			const [mode, root, ref, ...paths] = rest;
			if (!root || !ref) invalid();
			input = {
				files:
					mode === "--root"
						? readLocal(root, [ref, ...paths])
						: mode === "--github" && !offline
							? await readPublic(root, ref, paths)
							: invalid(),
			};
		} else if (key === "catalog get" && !file && rest.length === 1)
			input = { plan_id: rest[0] };
		else {
			const json = file
				? inputFile(file)
				: raw
					? (rest.shift() ?? invalid())
					: "{}";
			if (rest.length || Buffer.byteLength(json) > 65536) invalid();
			input = JSON.parse(json);
		}
		if (Buffer.byteLength(JSON.stringify(input)) > 65536) invalid();
	} catch {
		invalid();
	}
	const result = observe("cli", name, () => callTool(catalog, name, input));
	console.log(JSON.stringify(result));
	if (
		!raw &&
		!selected &&
		!key.startsWith("catalog ") &&
		key !== "snapshot verify"
	) {
		process.exitCode = ["INCOMPATIBLE", "EXCEEDS_LIMIT"].includes(result.status)
			? 3
			: result.status === "VERIFIED_WITHIN_LIMITS"
				? 0
				: 2;
	}
}
try {
	await main(process.argv.slice(2));
} catch (error) {
	const known = error instanceof DiscoveryError;
	console.error(
		JSON.stringify({ error: known ? error.message : "SERVICE_UNAVAILABLE" }),
	);
	process.exitCode = known ? 4 : 5;
}
