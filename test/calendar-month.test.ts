import assert from "node:assert/strict";
import { test } from "node:test";
import { allocateMonths } from "../src/calendar-month.ts";
import { loadCatalog, PlanSchema } from "../src/catalog.ts";

function fixture() {
	const p = structuredClone(loadCatalog("0.1.0").plans[0]),
		r = p.rules[0];
	r.window = "month";
	r.aggregation = "sum";
	r.resetBasis = "calendar-month";
	r.resetAt = "first-day-midnight";
	r.resetZone = "America/Los_Angeles";
	r.termEvidence = {
		fields: ["resetBasis", "resetAt", "resetZone", "aggregation"],
		urls: ["https://example.invalid/month"],
		checkedAt: "2024-01-01",
		reviewDue: "2025-01-01",
	};
	Object.assign(p.source, { checkedAt: "2024-01-01", reviewDue: "2025-01-01" });
	PlanSchema.parse(p);
	return { p, r };
}
test("ZC-137 leap month, DST and half-open local month allocation", () => {
	const { p, r } = fixture();
	const input = [
		"2024-04-01T07:00:00.000Z",
		"2024-03-01T07:59:59.999Z",
		"2024-03-01T08:00:00.000Z",
		"2024-04-01T06:59:59.999Z",
		"2024-11-03T08:30:00.000Z",
		"2024-11-03T09:30:00.000Z",
	].map((at) => ({ at, quantity: "0.1" }));
	const out = allocateMonths(p, r.id, input, "2024-02-01");
	assert.deepEqual(out.periods, [
		{
			start: "2024-02-01T08:00:00.000Z",
			end: "2024-03-01T08:00:00.000Z",
			usage: "0.1",
		},
		{
			start: "2024-03-01T08:00:00.000Z",
			end: "2024-04-01T07:00:00.000Z",
			usage: "0.2",
		},
		{
			start: "2024-04-01T07:00:00.000Z",
			end: "2024-05-01T07:00:00.000Z",
			usage: "0.1",
		},
		{
			start: "2024-11-01T07:00:00.000Z",
			end: "2024-12-01T08:00:00.000Z",
			usage: "0.2",
		},
	]);
	assert.equal(out.condition, r.condition);
	assert.deepEqual(out, allocateMonths(p, r.id, input.reverse(), "2024-02-01"));
});
test("ZC-137 no inferred boundary or renewal", () => {
	const { p, r } = fixture();
	const e = { at: "2024-03-01T00:00:00.000Z", quantity: "1" };
	const run = () => allocateMonths(p, r.id, [e], "2024-03-01");
	assert.throws(() =>
		allocateMonths(p, r.id, Array(4097).fill(e), "2024-03-01"),
	);
	r.resetZone = "UTC";
	assert.equal(run().periods[0].start, e.at);
	assert.equal(allocateMonths(p, r.id, [e], "2025-01-01").status, "UNKNOWN");
	r.resetZone = "unknown";
	assert.equal(run().status, "UNKNOWN");
	assert.equal(PlanSchema.safeParse(p).success, false);
	r.resetZone = "UTC";
	delete r.resetAt;
	assert.equal(run().status, "UNKNOWN");
});
