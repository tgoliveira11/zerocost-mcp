// ZC-246 / ZC-251 / ZC-252. Local report only. Never connect to Vercel.
import { z } from "zod";
import { telemetryAttributes } from "../src/telemetry-policy.ts";
import { privateBatch } from "./dashboard.ts";

const utc = z.iso.datetime({ precision: 3 });
const metric = z.literal("zerocost.calls");
const aggregation = z.literal("sum");
const labels = z.enum(["protocol", "tool", "outcome"]);
const fields = {
	protocol: z.enum(["rest", "mcp"]),
	tool: z.string().max(32).optional(),
	outcome: z.string().max(32).optional(),
	zerocost_calls_sum: z.int().nonnegative(),
};
const input = z.strictObject({
	query: z.strictObject({
		metric,
		aggregation,
		groupBy: z.array(labels).min(1).max(3),
		filter: z.string().max(256),
		startTime: utc,
		endTime: utc,
		granularity: z.strictObject({ minutes: z.int().min(1).max(60) }),
		orderBy: z.enum(["count", "value"]),
		orderDirection: z.enum(["asc", "desc"]),
	}),
	summary: z.array(z.strictObject(fields)).min(1).max(342),
	data: z
		.array(z.strictObject({ ...fields, timestamp: utc }))
		.min(1)
		.max(1024),
	orderBy: z.enum(["count", "value"]),
	orderDirection: z.enum(["asc", "desc"]),
	queryId: z.string().regex(/^observability-api-[a-f0-9-]{36}$/i),
	meta: z.strictObject({
		outputs: z.strictObject({
			zerocost_calls_sum: z.strictObject({
				kind: z.literal("metric"),
				metric,
				aggregation,
				unit: z.literal("count"),
			}),
		}),
		effectiveTimeRange: z.strictObject({ start: utc, end: utc }),
	}),
});

function requireValid(condition: unknown): asserts condition {
	if (!condition) throw Error("INVALID_AGGREGATE");
}

export function productionReport(value: unknown, now = Date.now()) {
	const parsed = input.safeParse(value);
	requireValid(parsed.success);
	const {
		query: q,
		summary,
		data,
		meta,
		orderBy,
		orderDirection,
	} = parsed.data;
	const start = Date.parse(q.startTime),
		end = Date.parse(q.endTime);
	const step = q.granularity.minutes * 60000;
	const buckets = (end - start) / step;
	requireValid(
		q.startTime === meta.effectiveTimeRange.start &&
			q.endTime === meta.effectiveTimeRange.end &&
			q.orderBy === orderBy &&
			q.orderDirection === orderDirection &&
			end <= now &&
			start % step === 0 &&
			Number.isInteger(buckets) &&
			buckets > 0 &&
			buckets <= 60 &&
			end - start <= 3600000,
	);
	const dimensions = q.groupBy.toSorted().join(",");
	const full = dimensions === "outcome,protocol,tool";
	requireValid(full || dimensions === "protocol");
	// A reviewed filter narrows the population. Never echo its deployment identifier.
	const filter = q.filter;
	const match =
		/^\(deploymentId:"dpl_[a-zA-Z0-9]+"\) AND \(tool:([a-z_]+)\)$/.exec(filter);
	requireValid(
		match ||
			/^deploymentId:"dpl_[a-zA-Z0-9]+"$/.test(filter) ||
			/^\(deploymentId:"dpl_[a-zA-Z0-9]+"\)$/.test(filter),
	);
	const selectedTool = match?.[1];
	if (selectedTool)
		requireValid(
			telemetryAttributes({
				tool: selectedTool,
				protocol: "rest",
				outcome: "success",
			}),
		);
	function key(row: z.infer<typeof input>["summary"][number]) {
		const { protocol, tool, outcome } = row;
		if (!full) {
			requireValid(tool === undefined && outcome === undefined);
			return protocol;
		}
		requireValid(
			telemetryAttributes({ protocol, tool, outcome }) &&
				(tool === "transport"
					? ["invalid", "oversized", "timeout", "limited", "error"].includes(
							outcome ?? "",
						)
					: outcome !== "limited") &&
				(!selectedTool || tool === selectedTool),
		);
		return [protocol, tool, outcome].join(" | ");
	}
	const groups = new Map<
		string,
		{ expected: number; total: number; seen: Set<number> }
	>();
	const totals = { mcp: 0, rest: 0 };
	let total = 0;
	for (const row of summary) {
		const name = key(row);
		requireValid(!groups.has(name));
		groups.set(name, {
			expected: row.zerocost_calls_sum,
			total: 0,
			seen: new Set(),
		});
		total += row.zerocost_calls_sum;
		requireValid(Number.isSafeInteger(total));
		totals[row.protocol] += row.zerocost_calls_sum;
	}
	const series = Array<number>(buckets).fill(0);
	for (const row of data) {
		const group = groups.get(key(row));
		const index = (Date.parse(row.timestamp) - start) / step;
		requireValid(
			group &&
				Number.isInteger(index) &&
				index >= 0 &&
				index < buckets &&
				!group.seen.has(index),
		);
		group.seen.add(index);
		group.total += row.zerocost_calls_sum;
		requireValid(group.total <= group.expected);
		series[index] += row.zerocost_calls_sum;
	}
	for (const group of groups.values())
		requireValid(group.total === group.expected && group.seen.size === buckets);
	const byProtocol = (protocol: "rest" | "mcp") =>
		summary.some((r) => r.protocol === protocol)
			? totals[protocol]
			: "unavailable";
	return [
		"# Private operator report · zerocost.calls",
		"",
		`UTC interval [${q.startTime}, ${q.endTime}) · ${q.granularity.minutes} min buckets`,
		`Scope · deployment filter · ${selectedTool ?? "no tool filter"}`,
		`Returned points · ${total} · REST ${byProtocol("rest")} · MCP ${byProtocol("mcp")}`,
		"Only returned groups are counted. Filters, group limits and delivery loss can omit calls.",
		"",
		full ? "| Protocol | Tool | Outcome | Points |" : "| Protocol | Points |",
		full ? "|---|---|---|---:|" : "|---|---:|",
		...Array.from(groups)
			.sort(([a], [b]) => (a < b ? -1 : 1))
			.map(([name, group]) => `| ${name} | ${group.total} |`),
		"",
		"| Bucket start UTC | Returned points |",
		"|---|---:|",
		...series.map(
			(n, i) => `| ${new Date(start + i * step).toISOString()} | ${n} |`,
		),
		"",
		...(full ? [] : ["Tool and outcome breakdown unavailable."]),
		"Delivery completeness, terminal HTTP status, latency, scenario balances, unique users and spend are unavailable.",
		"Never authorize recovery or infer fleet capacity from this report.",
	].join("\n");
}

if (import.meta.main) {
	try {
		const [path, ...extra] = process.argv.slice(2);
		requireValid(
			path &&
				!extra.length &&
				process.env.CI === undefined &&
				!Object.keys(process.env).some(
					(k) => k === "VERCEL" || k.startsWith("VERCEL_"),
				),
		);
		console.log(productionReport(privateBatch(path)));
	} catch {
		console.error("Private aggregate unavailable or invalid.");
		process.exitCode = 1;
	}
}
