import assert from "node:assert/strict";
import test from "node:test";
import { admissionReport } from "../scripts/admission-report.ts";

const full = {
	eligible: 1,
	every: 1,
	selected: 1,
	completed: 1,
	pending: 0,
	dropped: 0,
};

test("ZC-248 reconciles terminal status buckets and reports the sampled denominator", () => {
	const rows = [200, 304, 429, 429, 503, 400, 500, 504].map((status) => ({
		status,
	}));
	const coverage = {
		every: 2,
		eligible: 20,
		selected: 10,
		completed: 8,
		pending: 1,
		dropped: 1,
	};
	assert.deepEqual(admissionReport(rows, coverage), {
		coverage: { ...coverage, partial: true },
		attempts: 8,
		accepted: 2,
		limited429: 2,
		unavailable503: 1,
		errors: 3,
		rejectionRatio: 3 / 8,
		caveat: "Partial sample of observed attempts only",
	});
	assert.equal(admissionReport([{ status: 429 }], full)?.rejectionRatio, 1);
	assert.equal(
		admissionReport([{ status: 503 }], { ...full, partial: true })?.coverage
			.partial,
		true,
	);
});
test("ZC-248 refuses sensitive dimensions and accessors without echoing them", () => {
	for (const key of [
		"ip",
		"clientId",
		"hash",
		"authorization",
		"headers",
		"credential",
		"tool",
	]) {
		assert.equal(
			admissionReport([{ status: 429, [key]: "CANARY" }], full),
			null,
		);
		assert.equal(
			admissionReport([{ status: 429 }], { ...full, [key]: "CANARY" }),
			null,
		);
	}
	let read = false;
	assert.equal(
		admissionReport(
			[
				{
					get status() {
						read = true;
						return 429;
					},
				},
			],
			full,
		),
		null,
	);
	assert.equal(read, false);
});
test("ZC-248 unavailable input and nonterminal status never create a ratio", () => {
	for (const status of [100, 600, "429", 200.1, null, NaN])
		assert.equal(admissionReport([{ status }], full), null);
	assert.equal(admissionReport([], full), null);
	assert.equal(admissionReport([{ status: 200 }, { status: 429 }], full), null);
});
