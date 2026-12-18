import assert from "node:assert/strict";
import { setImmediate as drain } from "node:timers/promises";
import { loadCatalog } from "../src/catalog.ts";
import { callTool } from "../src/discovery.ts";
import {
	configureLocalTelemetry,
	observe,
	telemetryCoverage,
} from "../src/telemetry.ts";
import { exportBudget } from "./export-budget.ts";
import { configureMetricMock } from "./metric-adapter.ts";

export function exposure(
	operations: number,
	queries: number,
	scanMiB: number,
	delayMinutes: number,
) {
	for (const n of [operations, queries, scanMiB, delayMinutes])
		if (!Number.isSafeInteger(n) || n < 0 || n > 1e9)
			throw Error("INVALID_MODEL");
	const selected = Math.floor(operations / 10);
	const points = selected * 3;
	return {
		operations,
		points,
		ingestionUsd: (points * 1.2) / 1e6,
		scanGiB: (queries * scanMiB) / 1024,
		extraCpuSeconds: operations * 0.0001,
		lagOperations: Math.ceil((operations * delayMinutes) / (30 * 24 * 60)),
		totalIncrementalUsd: null,
		decision: "HOLD",
	};
}

export async function simulate(
	mode: "disabled" | "sampled" | "saturated" | "failing",
	n = 1000,
) {
	if (!Number.isInteger(n) || n < 10 || n > 10000) throw Error("INVALID_SIZE");
	const catalog = loadCatalog();
	const calculate = () => callTool(catalog, "get_catalog_status", {});
	const expected = JSON.stringify(calculate());
	const stalled = Promise.withResolvers<void>();
	let writes = 0;
	const ledger = exportBudget(
		{ state: () => "normal" },
		() => ({
			approved: true,
			scope: "fleet",
			coordinated: true,
			at: 0,
			until: 50,
			epoch: 1,
			allowance: { points: n * 3, compute: n, shared: n * 3, queryBytes: 0 },
		}),
		() => 1,
	);
	const sink = {
		automaticFields: [],
		metric: () => {
			writes++;
			if (mode === "failing") throw Error("SYNTHETIC_FAILURE");
			if (mode === "saturated") return stalled.promise;
		},
	};
	configureMetricMock(
		mode === "disabled" ? null : sink,
		mode === "sampled" ? 10 : 1,
		ledger,
		() => true,
	);
	const wall: number[] = [];
	const initial = process.memoryUsage().heapUsed;
	let peak = initial;
	const cpu = process.cpuUsage();
	try {
		for (let i = 0; i < n; i++) {
			const start = performance.now();
			const out = observe("mcp", "get_catalog_status", calculate);
			wall.push((performance.now() - start) * 1000);
			assert.equal(JSON.stringify(out) === expected, true);
			await drain();
			peak = Math.max(peak, process.memoryUsage().heapUsed);
		}
		stalled.resolve();
		await drain();
		const used = process.cpuUsage(cpu);
		wall.sort((a, b) => a - b);
		const coverage = telemetryCoverage();
		if (mode !== "disabled" && !coverage) throw Error("NO_LOCAL_COLLECTOR");
		return {
			mode,
			n,
			parity: true,
			writes,
			drops: coverage?.dropped ?? 0,
			pending: coverage?.pending ?? 0,
			p50_us: wall[Math.ceil(n * 0.5) - 1],
			p95_us: wall[Math.ceil(n * 0.95) - 1],
			cpu_us: used.user + used.system,
			heap_growth_bytes: peak - initial,
		};
	} finally {
		stalled.resolve();
		configureLocalTelemetry(null);
	}
}
if (import.meta.main) {
	for (const mode of ["disabled", "sampled", "saturated", "failing"] as const)
		console.log(JSON.stringify(await simulate(mode)));
	for (const params of [
		[100000, 30, 1, 60],
		[10000000, 3000, 50, 60],
	] as const)
		console.log(
			JSON.stringify(exposure(params[0], params[1], params[2], params[3])),
		);
}
