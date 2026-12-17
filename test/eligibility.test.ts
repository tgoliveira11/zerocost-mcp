import assert from "node:assert/strict";
import test from "node:test";
import { eligibility, requirements } from "../src/eligibility.ts";

const plan: Parameters<typeof eligibility>[0] = {
	regions: ["us-east-1"],
	capabilities: ["postgres"],
	commercial: "yes",
	trial: "no",
	card: "no",
	overage: "no",
};
const today = "2026-12-17";
test("AT-VAL-04 all requested capabilities and placement must match", () => {
	const needs = { region: "us-east-1" };
	assert.deepEqual(eligibility(plan, needs, ["postgres"], today), {
		incompatible: [],
		unknown: [],
		conditional: [],
	});
	assert.deepEqual(
		eligibility(
			plan,
			{ region: "eu-west-1" },
			["queue", "postgres", "queue"],
			today,
		).incompatible,
		["capability:queue", "region"],
	);
	for (const marker of ["unknown", "automatic", "not-applicable"]) {
		assert.equal(requirements.safeParse({ region: marker }).success, false);
		const terms = { ...plan, regions: [marker] };
		assert.deepEqual(eligibility(terms, needs, [], today).unknown, ["region"]);
		assert.deepEqual(eligibility(terms, {}, [], today).unknown, []);
	}
});
test("AT-VAL-04 commercial, prerequisites and fair use are independent", () => {
	const restricted = { ...plan, commercial: "no" as const };
	assert.deepEqual(
		eligibility(
			restricted,
			{ commercial: true, prerequisitesMet: false, fairUse: "restricted" },
			[],
			today,
		).incompatible,
		["commercial", "prerequisites", "fair_use"],
	);
	assert.deepEqual(
		eligibility(restricted, { fairUse: "unknown" }, [], today).unknown,
		["commercial", "fair_use"],
	);
	assert.deepEqual(
		eligibility(restricted, { commercial: false, fairUse: "clear" }, [], today)
			.unknown,
		[],
	);
});
test("AT-VAL-04 opt-ins preserve risk and never resolve missing evidence", () => {
	const risk = { ...plan, card: "yes" as const, overage: "yes" as const };
	assert.deepEqual(eligibility(risk, {}, [], today).incompatible, [
		"card",
		"overage",
	]);
	const opt = { allowCard: true, allowOverage: true };
	assert.deepEqual(eligibility(risk, opt, [], today).conditional, [
		"card",
		"overage",
	]);
	assert.deepEqual(
		eligibility(
			{
				...plan,
				trial: "unknown",
				card: "unknown",
				overage: "unknown",
				commercial: "unknown",
			},
			opt,
			[],
			today,
		).unknown,
		["commercial", "card", "overage", "trial"],
	);
});
test("AT-VAL-04 trial expiry is exclusive and cannot satisfy recurring usage", () => {
	const trial = { ...plan, trial: "yes" as const };
	const active = { trialEnds: "2026-12-18" };
	for (const recurring of [undefined, true])
		assert.deepEqual(
			eligibility(trial, { ...active, recurring }, [], today).incompatible,
			["trial"],
		);
	assert.deepEqual(
		eligibility(trial, { ...active, recurring: false }, [], today).conditional,
		["trial"],
	);
	assert.deepEqual(
		eligibility(trial, { recurring: false }, [], today).unknown,
		["trial_end"],
	);
	for (const trialEnds of ["2026-12-16", today])
		assert.deepEqual(
			eligibility(trial, { recurring: false, trialEnds }, [], today)
				.incompatible,
			["trial_expired"],
		);
	assert.deepEqual(eligibility(plan, active, [], today).unknown, [
		"conflicting_trial_end",
	]);
});
test("AT-VAL-04 malformed requirements fail before evaluation", () => {
	for (const request of [
		{ trialEnds: "2026-02-29" },
		{ allowCard: "yes" },
		{ commercial: 1 },
		{ allowCharges: true },
		{ fairUse: "unlimited" },
	])
		assert.equal(requirements.safeParse(request).success, false);
});
