import assert from "node:assert/strict";
import test from "node:test";
import { compare, expected } from "../scripts/listing-review.mjs";

test("ZC-219 incomplete observations are unknown, recovery requires fresh complete evidence", () => {
	for (const input of [
		...[
			[{}, {}],
			[expected, null],
			[expected, {}],
			[null, null],
		].map((records) => ({ complete: true, records })),
		null,
		{ complete: false, records: [] },
		{ complete: true, records: [{}] },
		{ complete: true, records: [{ ...expected, version: "" }] },
	])
		assert.equal(compare(input).status, "UNKNOWN");
	assert.equal(compare({ complete: true, records: [] }).status, "MISSING");
	assert.deepEqual(compare({ complete: true, records: [expected] }), {
		status: "MATCH",
		review: false,
		fields: [],
		correction: false,
	});
});
test("ZC-219 drift and duplicates flag review without logging untrusted data or changing ownership", () => {
	for (const field of Object.keys(expected)) {
		const row = { ...expected, [field]: "https://untrusted.invalid/redact" };
		const r = compare({ complete: true, records: [row] });
		assert.equal(
			r.status,
			field === "version" ? "VERSION_MISMATCH" : "CONFLICT",
		);
		assert.deepEqual(r.fields, [field]);
		assert.equal(r.review, true);
		assert.equal(r.correction, false);
		assert.ok(!JSON.stringify(r).includes("untrusted"));
	}
	assert.deepEqual(compare({ complete: true, records: [expected, expected] }), {
		status: "DUPLICATE",
		review: true,
		fields: ["ownership"],
		correction: false,
	});
});
