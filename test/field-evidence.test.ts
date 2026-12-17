import assert from "node:assert/strict";
import { test } from "node:test";
import {
	canonical,
	loadCatalog,
	type Plan,
	planDigest,
} from "../src/catalog.ts";
import { estimates } from "../src/estimates.ts";
import { unsupported } from "../src/field-evidence.ts";
import { outputPlan } from "../src/release.ts";
import { evaluate, workload } from "../src/validation.ts";

const day = "2026-12-17";
function fixture() {
	const plan = structuredClone(
		loadCatalog("0.1.0").plans.find((p) => p.id === "synthetic-api") as Plan,
	);
	const r = plan.rules[0];
	r.resetBasis = "calendar-day";
	r.resetZone = "UTC";
	r.aggregation = "sum";
	r.effectiveFrom = "2026-01-01";
	r.effectiveTo = "2028-01-01";
	const fields = [
		"limit",
		"unit",
		"scope",
		"aggregation",
		"resetBasis",
		"resetZone",
		"eligibility",
	] as const;
	r.fieldEvidence = {
		product: "compute",
		edition: "free",
		citations: fields.map((field) => ({
			provider: plan.provider,
			product: "compute",
			edition: "free",
			plan: plan.id,
			meter: r.metric,
			window: r.window,
			unit: r.unit,
			scope: r.scope,
			rule: r.id,
			field,
			value: field === "eligibility" ? r.condition : (r[field] as string),
			kind: "direct",
			url:
				"https://example.invalid/" +
				(field.startsWith("reset") ? "billing" : "price"),
			locator: field,
			normalization: "verbatim",
			uncertainty: "none",
			observed: "2026-01-01",
			reviewDue: "2027-01-01",
			from: "2026-01-01",
			until: null,
		})),
	};
	return { plan, r, e: r.fieldEvidence };
}
function estimate(plan: Plan) {
	return estimates(
		{
			reference: true,
			synthetic: false,
			digest: "0".repeat(64),
			version: "1.1.0",
			plans: canonical([plan]),
		},
		{
			scenarios: [
				{
					provider: plan.provider,
					metric: "requests",
					unit: "count",
					scope: "account",
					usage: "3",
					window: "day",
				},
			],
		},
	).providers[0];
}
test("ZC-134 separate price and billing provenance, expiry at midnight and preserved facts", (t) => {
	t.mock.timers.enable({ apis: ["Date"], now: Date.parse(day) });
	const { plan, e } = fixture();
	assert.equal(estimate(plan).remaining, "97");
	e.citations[5].reviewDue = day;
	const row = estimate(plan);
	assert.equal(row.remaining, null);
	assert.equal(row.reference_difference, "97");
	assert.deepEqual(row.unsupported, ["resetZone"]);
	assert.match(row.notice, /Insufficient/);
	assert.deepEqual(row.fieldEvidence?.citations.map((c) => c.url).sort(), [
		...Array(2).fill("https://example.invalid/billing"),
		...Array(5).fill("https://example.invalid/price"),
	]);
	assert.ok(outputPlan.safeParse(plan).success);
});
test("ZC-134 identity, value and common interval including touching endpoints", () => {
	for (const key of [
		"provider",
		"product",
		"edition",
		"plan",
		"meter",
		"rule",
		"window",
		"unit",
		"scope",
		"value",
	] as const) {
		const { plan, e } = fixture();
		e.citations[1][key] = "different";
		assert.throws(() => canonical([plan]), /Incompatible/);
	}
	const { plan, e } = fixture();
	e.citations[0].until = day;
	e.citations[1].from = day;
	assert.throws(() => canonical([plan]), /Incompatible/);
	e.citations[0].until = "2026-12-18";
	assert.doesNotThrow(() => canonical([plan]));
});
test("ZC-134 required evidence must cover the entire workload horizon", () => {
	const { plan, e } = fixture();
	const run = () =>
		evaluate(
			{ ...loadCatalog("0.1.0"), plans: [plan] },
			workload.parse({
				users: "1",
				horizonDays: 2,
				roles: [
					{
						id: "api",
						planId: plan.id,
						capabilities: ["api"],
						usage: [
							{
								metric: "requests",
								window: "day",
								unit: "count",
								pool: "p",
								existing: "0",
								base: "1",
								perUser: "1",
							},
						],
					},
				],
			}),
			day,
		);
	assert.equal(run().proofs.length, 1);
	e.citations[0].reviewDue = "2026-12-18";
	assert.equal(run().proofs.length, 0);
	assert.match(run().unknown.join(" "), /insufficient-evidence:limit/);
});
test("ZC-134 missing, uncertain, secondary, caller and inferred facts cannot grant confidence", () => {
	const { e, r, plan } = fixture();
	for (const kind of ["secondary", "caller", "inference"] as const) {
		e.citations[0].kind = kind;
		assert.deepEqual(unsupported(r, day), ["limit"]);
	}
	e.citations.push({ ...e.citations[0], kind: "direct" });
	assert.deepEqual(unsupported(r, day), []);
	e.citations[7].from = null;
	assert.deepEqual(unsupported(r, day), ["limit"]);
	e.citations.splice(0, 1);
	e.citations.pop();
	assert.deepEqual(unsupported(r, day), ["limit"]);
	delete r.fieldEvidence;
	assert.deepEqual(unsupported(r, day), []);
	assert.deepEqual(canonical([plan]), [plan]);
});
test("ZC-134 canonical order, bounded metadata, credential rejection", () => {
	const { plan, e } = fixture();
	const d = planDigest(plan);
	e.citations.reverse();
	assert.equal(planDigest(plan), d);
	const c = e.citations[0];
	c.url = "https://user@example.invalid/";
	assert.throws(() => canonical([plan]));
	c.url = "https://example.invalid/";
	e.citations = Array(22).fill(c);
	assert.throws(() => canonical([plan]));
});

import { prepareRelease } from "../src/release.ts";
import { fixtures } from "./release-fixture.ts";

test("ZC-134 embedded citations require matching rule review, registry and observation before approval", () => {
	const data = fixtures();
	const p = data.plans[0],
		r = p.rules[0],
		{ e } = fixture();
	for (const c of e.citations) {
		c.url = p.source.url;
		c.provider = p.provider;
		c.rule = r.id;
		c.plan = p.id;
		if (c.field === "limit") c.value = r.limit;
		if (c.field === "eligibility") c.value = r.condition;
	}
	Object.assign(r, { fieldEvidence: e, resetBasis: "calendar-day" });
	const run = () => {
		data.reviews[0].decision.digest = planDigest(p);
		return prepareRelease(data, day);
	};
	assert.doesNotThrow(run);
	e.citations[0].url = "https://example.org/other";
	assert.throws(run, /INVALID_FIELD_EVIDENCE/);
	data.policies[0].urls.push(e.citations[0].url);
	assert.throws(run, /INVALID_FIELD_EVIDENCE/);
	e.citations[0].url = p.source.url;
	e.citations[0].observed = day;
	assert.throws(run, /INVALID_FIELD_EVIDENCE/);
});
test("ZC-134 incompatible calendar and malformed citation fail schema validation", () => {
	const { plan, r, e } = fixture();
	r.resetBasis = "calendar-month";
	e.citations[4].value = r.resetBasis;
	assert.equal(outputPlan.safeParse(plan).success, false);
	r.resetBasis = "calendar-day";
	e.citations[4].value = r.resetBasis;
	e.citations[0].url = "garbage";
	assert.equal(outputPlan.safeParse(plan).success, false);
});

test("ZC-135 disputes suppress certainty during overlap and preserve both references", (t) => {
	t.mock.timers.enable({ apis: ["Date"], now: Date.parse(day) });
	const { plan, r } = fixture();
	r.disputes = [
		{
			field: "limit",
			from: "2026-12-18",
			until: "2026-12-19",
			claims: [
				{ value: "100", url: "https://example.invalid/price" },
				{ value: "200", url: "https://example.invalid/billing" },
			],
		},
	];
	assert.equal(estimate(plan).remaining, "97");
	const report = evaluate(
		{ ...loadCatalog("0.1.0"), plans: [plan] },
		workload.parse({
			users: "1",
			horizonDays: 2,
			roles: [
				{
					id: "api",
					planId: plan.id,
					capabilities: ["api"],
					usage: [
						{
							metric: "requests",
							window: "day",
							unit: "count",
							pool: "p",
							existing: "0",
							base: "1",
							perUser: "1",
						},
					],
				},
			],
		}),
		day,
	);
	assert.match(report.unknown.join(" "), /disputed:limit/);
	assert.equal(report.proofs.length, 0);
	t.mock.timers.tick(86400000);
	const result = estimate(plan);
	assert.equal(result.remaining, null);
	assert.equal(result.balance_source, null);
	assert.equal(result.reference_difference, "97");
	assert.match(result.notice, /Disputed evidence for limit/);
	assert.deepEqual(result.disputes, r.disputes);
	t.mock.timers.tick(86400000);
	assert.equal(estimate(plan).remaining, "97");
	r.disputes[0].claims[1].url = "https://user@example.invalid";
	assert.throws(() => canonical([plan]));
});
