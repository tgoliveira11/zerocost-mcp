// ZC-161. Operator shell only. No service route, network calls or persisted report.
import {
	closeSync,
	constants,
	fstatSync,
	openSync,
	readFileSync,
	readSync,
} from "node:fs";
import { z } from "zod";
import { parseReferenceCatalog } from "../src/release.ts";

import { coverage, monitorStatus } from "./coverage.ts";

const count = z.int().nonnegative();
const date = z.iso.date();
const traffic = z
	.strictObject({
		requests: count,
		errors: count,
		rejected: count,
		responseBytes: count,
		latencyMs: z.tuple([count, count, count]).optional(),
	})
	.refine(
		(t) =>
			t.errors + t.rejected <= t.requests &&
			(!t.latencyMs ||
				(t.requests > 0 &&
					t.latencyMs[0] <= t.latencyMs[1] &&
					t.latencyMs[1] <= t.latencyMs[2])),
	);
const quality = z
	.strictObject({
		eligible: count,
		determinate: count,
		unknown: count,
		evidenceGap: count,
	})
	.refine(
		(q) =>
			q.determinate + q.unknown === q.eligible && q.evidenceGap <= q.unknown,
	);
const batch = z.strictObject({
	date,
	estimated: z.boolean(),
	traffic: traffic.optional(),
	quality: quality.optional(),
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
	monitor: z
		.record(z.string(), z.unknown())
		.refine((v) => !Object.hasOwn(v, "temporalInputs"))
		.optional(),
});
const load = (suffix: string) =>
	parseReferenceCatalog(
		readFileSync(new URL(`../data/references${suffix}.json`, import.meta.url)),
	);
const unavailable = "unavailable";
function ratio(n: number, d: number) {
	return d === 0 ? unavailable : `${n}/${d} (${((n / d) * 100).toFixed(2)}%)`;
}

export function dashboard(asOf: string, input?: unknown) {
	const valid = date.safeParse(asOf);
	const parsed = batch.optional().safeParse(input);
	if (!valid.success || !parsed.success) throw Error("INVALID_REPORT");
	const b = parsed.data;
	if (b && b.date > asOf) throw Error("FUTURE_REPORT");
	const current = load(""),
		prior = load("-previous");
	const c = coverage(current, prior, asOf);
	const run =
		b?.monitor === undefined
			? c.monitor
			: coverage(current, prior, b.date, b.monitor).monitor;
	const stale = b && b.date < asOf;
	const t = b?.traffic,
		q = b?.quality;
	const pressure = b?.resources;
	// Display-only default bands from ZC-155. Never assert approval or drive recovery.
	const peak = pressure && Math.max(...Object.values(pressure));
	const mode =
		peak === undefined || stale || b?.estimated
			? unavailable
			: peak >= 9500
				? "suspended"
				: peak >= 8500
					? "restricted"
					: peak >= 7000
						? "alert"
						: "normal";
	const row = (label: string, value: number | string | undefined | null) =>
		`| ${label} | ${value ?? unavailable} |`;
	return [
		"# Private operator snapshot",
		"",
		`Catalog evaluated ${asOf} UTC. Offline only. No live service or account verification.`,
		"",
		"| Catalog | Value |",
		"|---|---|",
		row("Providers", c.providers),
		row("Catalog-only rules", ratio(c.catalogOnly, c.total)),
		row("Unresolved rules", c.currentUnresolved),
		row("Expired rules", c.monitor.expiredRules),
		"",
		`## Operational batch · ${b ? `${b.date} UTC · ${stale ? "stale" : "same day"} · ${b.estimated ? "estimated" : "reported"}` : unavailable}`,
		"",
		"| Indicator | Value |",
		"|---|---|",
		row("Requests", t?.requests),
		row("Errors", t && ratio(t.errors, t.requests)),
		row("Rejections", t && ratio(t.rejected, t.requests)),
		row("Latency P50 / P95 / P99 (ms)", t?.latencyMs?.join(" / ")),
		row("Response bytes", t?.responseBytes),
		row("Eligible scenarios", q?.eligible),
		row("Determinate", q && ratio(q.determinate, q.eligible)),
		row("Unknown", q && ratio(q.unknown, q.eligible)),
		row("Evidence gaps", q && ratio(q.evidenceGap, q.eligible)),
		row("Monitor", monitorStatus(run, asOf)),
		row("Inspected", run.inspected),
		row("Updated", run.updated),
		row("Peak allocation used (basis points)", peak),
		row("Illustrative budget band", mode),
		"",
		"Illustrative bands are display only. No report can authorize service operation or recovery. Unobserved means no monitor observations.",
	].join("\n");
}

// Validate the opened descriptor before reading. No symlinks, pipes or group access.
export function privateBatch(path: string): unknown {
	if (!process.getuid || !constants.O_NOFOLLOW)
		throw Error("PRIVATE_INPUT_REQUIRED");
	const fd = openSync(
		path,
		constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
	);
	try {
		const st = fstatSync(fd);
		if (
			!st.isFile() ||
			st.uid !== process.getuid() ||
			st.nlink !== 1 ||
			(st.mode & 0o077) !== 0 ||
			st.size > 65536
		)
			throw Error("PRIVATE_INPUT_REQUIRED");
		const buf = Buffer.alloc(st.size + 1);
		if (readSync(fd, buf) !== st.size) throw Error("INVALID_REPORT");
		const after = fstatSync(fd);
		if (
			after.size !== st.size ||
			after.ctimeMs !== st.ctimeMs ||
			after.mtimeMs !== st.mtimeMs
		)
			throw Error("INVALID_REPORT");
		const text = new TextDecoder("utf-8", { fatal: true }).decode(
			buf.subarray(0, st.size),
		);
		// JSON.parse collapses duplicate keys, including equivalent Unicode escapes.
		// Every object member contributes one colon outside strings. Count the
		// surviving members across all objects and compare after syntax validation.
		let members = 0;
		const parsed = JSON.parse(text, (key, value) => {
			if (key === "__proto__" || key === "prototype" || key === "constructor")
				throw Error("INVALID_REPORT");
			if (value !== null && typeof value === "object" && !Array.isArray(value))
				members += Object.keys(value).length;
			return value;
		});
		for (const token of text.matchAll(/"(?:[^"\\]|\\.)*"|:/g))
			if (token[0] === ":") members--;
		if (members !== 0) throw Error("INVALID_REPORT");
		return parsed;
	} catch {
		// Native JSON errors can quote the private source text.
		throw Error("INVALID_REPORT");
	} finally {
		closeSync(fd);
	}
}

if (import.meta.main) {
	try {
		const [day, path, ...extra] = process.argv.slice(2);
		if (extra.length || process.env.VERCEL || process.env.CI)
			throw Error("LOCAL_ONLY");
		console.log(
			dashboard(day, path === undefined ? undefined : privateBatch(path)),
		);
	} catch {
		console.error("Private operator report unavailable.");
		process.exitCode = 1;
	}
}
