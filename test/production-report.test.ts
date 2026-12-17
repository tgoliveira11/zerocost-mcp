import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { productionReport } from "../scripts/production-report.ts";

const metric = "zerocost.calls",
	aggregation = "sum",
	startTime = "2025-01-01T00:00:00.000Z",
	endTime = "2025-01-01T00:05:00.000Z";
const order = { orderBy: "count", orderDirection: "desc" };
function fixture() {
	const summary = [
		{ protocol: "rest", zerocost_calls_sum: 3 },
		{ protocol: "mcp", zerocost_calls_sum: 2 },
	];
	return {
		query: {
			...order,
			metric,
			aggregation,
			groupBy: ["protocol"],
			filter: '(deploymentId:"dpl_private") AND (tool:get_catalog_status)',
			startTime,
			endTime,
			granularity: { minutes: 5 },
		},
		summary,
		data: summary.map((row) => ({ ...row, timestamp: startTime })),
		...order,
		queryId: "observability-api-00000000-0000-0000-0000-000000000000",
		meta: {
			outputs: {
				zerocost_calls_sum: {
					metric,
					aggregation,
					unit: "count",
					kind: "metric",
				},
			},
			effectiveTimeRange: { start: startTime, end: endTime },
		},
	};
}
const now = Date.parse(endTime);
test("ZC-252 reports returned points once with no inferred outcome or identifiers", () => {
	const report = productionReport(fixture(), now);
	assert.match(report, /5 · REST 3 · MCP 2/);
	assert.match(report, /Tool and outcome breakdown unavailable/);
	assert.match(report, /get_catalog_status/);
	assert.doesNotMatch(report, /success|dpl_private|observability-api/);
});
test("ZC-246 accepts bounded dimension groups, separates transport and withholds absent protocol", () => {
	const f = fixture();
	f.query.groupBy = ["protocol", "tool", "outcome"];
	f.query.filter = 'deploymentId:"dpl_private"';
	const summary = [
		{
			protocol: "mcp",
			tool: "transport",
			outcome: "limited",
			zerocost_calls_sum: 1,
		},
		{
			protocol: "mcp",
			tool: "get_plan",
			outcome: "unknown",
			zerocost_calls_sum: 4,
		},
	];
	const grouped = {
		...f,
		summary,
		data: summary.map((r) => ({ ...r, timestamp: startTime })),
	};
	const report = productionReport(grouped, now);
	assert.match(report, /REST unavailable · MCP 5/);
	assert.match(report, /mcp \| transport \| limited \| 1/);
	assert.match(report, /mcp \| get_plan \| unknown \| 4/);
	for (const invalid of [
		{ tool: "get_catalog_status", outcome: "limited" },
		{ tool: "private" },
		{ outcome: "private" },
		{ outcome: "success" },
		{ requestId: "private" },
	]) {
		const row = { ...summary[0], ...invalid };
		assert.throws(() =>
			productionReport(
				{
					...grouped,
					summary: [row],
					data: [{ ...row, timestamp: startTime }],
				},
				now,
			),
		);
	}
});
test("ZC-251 rejects mismatched windows, unsafe inputs and ambiguous totals", () => {
	const f = fixture();
	const [a, b] = f.data;
	for (const value of [
		{ ...f, query: { ...f.query, metric: "zerocost.sampled_calls" } },
		{ ...f, query: { ...f.query, filter: "user:private" } },
		{ ...f, query: { ...f.query, groupBy: ["protocol", "protocol"] } },
		{ ...f, query: { ...f.query, aggregation: "avg" } },
		{ ...f, query: { ...f.query, endTime: startTime } },
		{ ...f, data: [a] },
		{ ...f, summary: [] },
		{ ...f, summary: [...f.summary, f.summary[0]] },
		{ ...f, data: [a, b, a] },
		{ ...f, data: [a, { ...b, timestamp: endTime }] },
		{ ...f, data: [a, { ...b, zerocost_calls_sum: 1 }] },
		{ ...f, data: [a, { ...b, zerocost_calls_sum: -1 }] },
		{ ...f, data: [a, { ...b, ip: "private" }] },
		{ ...f, data: [a, { ...b, zerocost_calls_sum: 1e22 }] },
	])
		assert.throws(() => productionReport(value, now));
	assert.throws(() => productionReport(f, now - 1));
});
test("ZC-253 private CLI refuses automation and never leaks input path", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "zc-operator-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const path = join(dir, "private-canary");
	writeFileSync(path, JSON.stringify(fixture()), { mode: 0o600 });
	assert.equal(statSync(path).mode & 0o777, 0o600);
	const args = ["scripts/production-report.ts", path];
	const local = spawnSync(process.execPath, args, {
		env: {},
		encoding: "utf8",
	});
	assert.equal(local.status, 0);
	assert.equal(local.stdout, `${productionReport(fixture(), now)}\n`);
	assert.equal(local.stderr, "");
	for (const env of [{ CI: "" }, { VERCEL_ENV: "production" }]) {
		const child = spawnSync(process.execPath, args, { env, encoding: "utf8" });
		assert.equal(child.status, 1);
		assert.equal(child.stdout, "");
		assert.equal(child.stderr, "Private aggregate unavailable or invalid.\n");
	}
});
