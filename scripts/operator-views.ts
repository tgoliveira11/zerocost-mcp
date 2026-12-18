// Private offline reference views. No query engine, collector or URL input.
import { z } from "zod";
import { telemetryAttributes } from "../src/telemetry-policy.ts";
import { admissionReport } from "./admission-report.ts";
import { operatorPacket } from "./import-aggregates.ts";
import { quotaReport } from "./quota-report.ts";
import { toolReport } from "./tool-report.ts";

type Batch = { rows: readonly unknown[]; coverage: unknown };
type Fixtures = {
	platform?: unknown;
	terminal?: Batch;
	application?: Batch;
	trustedPages?: readonly unknown[];
};
const platform = z
	.strictObject({
		requests: z.int().nonnegative(),
		errors5xx: z.int().nonnegative(),
	})
	.refine((x) => x.errors5xx <= x.requests);
const instant = z.iso.datetime({ precision: 3 });
function distribution(values: number[], unit: "ms" | "bytes") {
	values.sort((a, b) => a - b);
	const n = values.length;
	const rank = (p: number) => (n ? values[Math.ceil((p * n) / 100) - 1] : null);
	return { unit, n, p50: rank(50), p95: rank(95), p99: rank(99) };
}

export function operatorViews(
	start: string,
	end: string,
	fixtures: Fixtures = {},
) {
	if (
		!instant.safeParse(start).success ||
		!instant.safeParse(end).success ||
		start >= end
	)
		throw Error("INVALID_INTERVAL");
	const host = platform.safeParse(fixtures.platform);
	const terminal =
		fixtures.terminal &&
		admissionReport(fixtures.terminal.rows, fixtures.terminal.coverage);
	const app = fixtures.application;
	const tools = app && toolReport(app.rows, app.coverage);
	const latency: number[] = [],
		bytes: number[] = [];
	if (app && tools) {
		for (const item of app.rows) {
			const event = telemetryAttributes(item);
			if (!event || event.tool === "transport") continue;
			if (event.durationMs !== undefined) latency.push(event.durationMs);
			if (event.responseBytes !== undefined) bytes.push(event.responseBytes);
		}
	}
	return {
		mode: "offline-fixtures",
		interval: { startInclusive: start, endExclusive: end },
		hostedQueries: "disabled",
		platform: host.success
			? { population: "platform requests", unit: "requests", ...host.data }
			: null,
		admission: terminal
			? {
					population: "observed terminal responses",
					unit: "attempts",
					...terminal,
					errorRatio: terminal.errors / terminal.attempts,
				}
			: null,
		application: tools
			? {
					population: "observed application events",
					unit: "events",
					...tools,
					latency: distribution(latency, "ms"),
					responseSize: distribution(bytes, "bytes"),
				}
			: null,
		quota: fixtures.trustedPages
			? {
					population: "trusted requested scenarios",
					unit: "scenarios",
					...quotaReport(fixtures.trustedPages),
				}
			: null,
	};
}

// The operator attests the source and interval outside the payload.
const group = z.strictObject({
	rows: z.array(z.unknown()).min(1),
	coverage: z.unknown(),
});
const packet = z.strictObject({
	start: instant,
	end: instant,
	platform: platform.optional(),
	terminal: group.optional(),
	application: group.optional(),
	trustedPages: z.array(z.unknown()).max(256).optional(),
});
export function privateViews(start: string, end: string, input: unknown) {
	const parsed = packet.safeParse(input);
	if (!parsed.success) throw Error("INVALID_BATCH");
	const data = parsed.data;
	if (data.start !== start || data.end !== end || Object.keys(data).length < 3)
		throw Error("WRONG_WINDOW");
	const views = operatorViews(start, end, data);
	if (
		(data.terminal && !views.admission) ||
		(data.application && !views.application) ||
		views.quota?.reason === "invalid-batch"
	)
		throw Error("INVALID_BATCH");
	return { ...views, mode: "private-offline" };
}

if (import.meta.main) {
	try {
		const [start, end, ...extra] = process.argv.slice(2);
		if (extra.length === 2 && extra[0] === "--private") {
			const result = privateViews(start, end, operatorPacket(extra[1]));
			console.log(JSON.stringify(result));
		} else {
			if (extra.length) throw Error();
			const full = {
				eligible: 4,
				selected: 4,
				completed: 4,
				dropped: 0,
				pending: 0,
				every: 1,
			};
			console.log(
				JSON.stringify(
					operatorViews(start, end, {
						platform: { requests: 8, errors5xx: 1 },
						terminal: {
							rows: [200, 429, 503, 500].map((status) => ({ status })),
							coverage: full,
						},
						application: {
							rows: [2, 4, 8, 16].map((durationMs) => ({
								durationMs,
								responseBytes: durationMs * 32,
								protocol: "mcp",
								tool: "get_plan",
								outcome: "success",
							})),
							coverage: { ...full, every: 2, eligible: 8 },
						},
					}),
					null,
					2,
				),
			);
		}
	} catch {
		console.error("Invalid operator interval or private input.");
		process.exitCode = 1;
	}
}
