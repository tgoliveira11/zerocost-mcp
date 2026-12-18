import { lstatSync, readFileSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { z } from "zod";
import { parseReferenceCatalog } from "../src/release.ts";
import { dashboard, privateBatch } from "./dashboard.ts";

const count = z.int().nonnegative();
const source = z.strictObject({
	schema: z.literal("operator-day-v1"),
	date: z.iso.date(),
	snapshot: z.string().regex(/^[a-f0-9]{64}$/),
	estimated: z.boolean(),
	units: z.literal("UTC/ms/bytes/bp"),
	http: z
		.strictObject({
			attempts: count,
			accepted: count,
			limited429: count,
			unavailable503: count,
			errors: count,
			partial: z.boolean(),
			responseBytes: count,
			latencyMs: z.tuple([count, count, count]).optional(),
		})
		.optional(),
	quality: z
		.strictObject({
			eligible: count,
			determinate: count,
			unknown: count,
			evidenceGap: count,
		})
		.optional(),
	resources: z
		.strictObject({
			compute: count,
			requests: count,
			transfer: count,
			logging: count,
			telemetry: count,
			storage: count,
			automation: count,
			shared: count,
		})
		.optional(),
	monitor: z.record(z.string(), z.unknown()).optional(),
});
export function operatorPacket(path: string) {
	if (
		!isAbsolute(path) ||
		Object.keys(process.env).some(
			(key) => key === "VERCEL" || key.startsWith("VERCEL_"),
		) ||
		process.env.CI !== undefined
	)
		throw Error();
	const parent = lstatSync(dirname(path));
	if (
		!parent.isDirectory() ||
		!process.getuid ||
		parent.uid !== process.getuid() ||
		(parent.mode & 0o077) !== 0
	)
		throw Error();
	return privateBatch(path);
}
// Source trust is an operator decision outside the input. Never open a destination file.
export function importDay(path: string, expectedDay: string, asOf: string) {
	try {
		const d = source.parse(operatorPacket(path));
		const snapshot = parseReferenceCatalog(
			readFileSync(new URL("../data/references.json", import.meta.url)),
		).digest;
		if (d.date !== expectedDay || snapshot !== d.snapshot) throw Error();
		const h = d.http;
		if (
			h &&
			(h.attempts !== h.accepted + h.limited429 + h.unavailable503 + h.errors ||
				(!h.attempts && h.responseBytes))
		)
			throw Error();
		const batch = {
			date: d.date,
			estimated: d.estimated || h?.partial === true,
			...(h
				? {
						traffic: {
							requests: h.attempts,
							rejected: h.limited429 + h.unavailable503,
							errors: h.errors,
							responseBytes: h.responseBytes,
							latencyMs: h.latencyMs,
						},
					}
				: {}),
			quality: d.quality,
			resources: d.resources,
			monitor: d.monitor,
		};
		const report = dashboard(asOf, batch);
		return {
			source: d.schema,
			asOf,
			stale: d.date < asOf,
			recoveryAuthorized: false as const,
			snapshot,
			date: d.date,
			estimated: batch.estimated,
			report,
		};
	} catch {
		throw Error("PRIVATE_IMPORT_REJECTED");
	}
}
if (import.meta.main) {
	try {
		const [day, asOf, path, ...extra] = process.argv.slice(2);
		if (!path || extra.length) throw Error();
		const result = importDay(path, day, asOf);
		console.log(
			`Source ${result.source} · snapshot ${result.snapshot}\n\n${result.report}`,
		);
	} catch {
		console.error("Private aggregate input rejected.");
		process.exitCode = 1;
	}
}
