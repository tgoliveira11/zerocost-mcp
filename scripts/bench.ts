import { performance } from "node:perf_hooks";
import { buildSnapshot, loadCatalog, verifySnapshot } from "../src/catalog.ts";
import { callTool } from "../src/discovery.ts";

const base = loadCatalog().plans[0];
for (const size of [1, 10, 100]) {
	const data = Array.from({ length: size }, (_, i) => ({
		...base,
		id: `plan-${i}`,
		provider: `Example ${i}`,
		rules: [{ ...base.rules[0], id: `rule-${i}` }],
	}));
	const bundle = buildSnapshot(data, "0.1.0");
	const times: number[] = [];
	const cpu = process.cpuUsage();
	let bytes = 0;
	for (let i = 0; i < 1000; i++) {
		const start = performance.now();
		const snapshot = verifySnapshot(bundle, bundle.digest, "2026-12-16");
		bytes = Buffer.byteLength(
			JSON.stringify(callTool(snapshot, "find_free_services", { limit: 10 })),
		);
		times.push(performance.now() - start);
	}
	const used = process.cpuUsage(cpu);
	times.sort((a, b) => a - b);
	console.log({
		size,
		bytes,
		p50: times[499],
		p95: times[949],
		p99: times[989],
		max: times[999],
		cpuMsPerCall: (used.user + used.system) / 1e6,
		rssMiB: process.memoryUsage().rss / 1048576,
	});
}

import queue from "../data/source-queue.json" with { type: "json" };
import { prepareRelease, verifyRelease } from "../src/release.ts";
import { fixtures } from "../test/release-fixture.ts";

const asOf = "2026-12-16";
const { payload, digest } = prepareRelease(fixtures(), asOf);
const mock = verifyRelease(payload, digest, asOf);
const scenarios = queue.map((q) => ({
	provider: q.name,
	metric: "example",
	usage: "3",
	limit: "4",
	unit: "count",
	scope: "account",
	window: "day",
}));
const local = loadCatalog();
for (const [operation, run] of Object.entries({
	reviewedMock: () =>
		callTool(verifyRelease(payload, digest, asOf), "find_free_services", {
			limit: 10,
		}),
	referenceArithmetic: () => callTool(local, "estimate_quota", { scenarios }),
})) {
	const times: number[] = [];
	let bytes = 0;
	for (let i = 0; i < 100; i++) {
		const start = performance.now();
		bytes = Buffer.byteLength(JSON.stringify(run()));
		times.push(performance.now() - start);
	}
	times.sort((a, b) => a - b);
	console.log({
		operation,
		records:
			operation === "reviewedMock" ? mock.plans.length : scenarios.length,
		bytes,
		p50: times[49],
		p95: times[94],
		p99: times[98],
	});
}
