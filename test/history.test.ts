import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCatalog } from "../src/catalog.ts";
import { assessImpact, diffPlans } from "../src/history.ts";

const high = loadCatalog("0.1.1");
const low = loadCatalog("0.1.0");
function sample() {
	const api = high.plans.find((p) => p.id === "synthetic-api");
	assert.ok(api);
	return structuredClone(api);
}

test("AT-MON-02 cosmetic spacing does not change the meaning of a condition", () => {
	const before = sample();
	const after = sample();
	before.rules[0].condition = "Standard daily quota";
	after.rules[0].condition = "  Standard   daily  quota  ";
	assert.deepEqual(diffPlans([before], [after]), []);
	after.rules[0].condition = "Standard weekly quota";
	assert.ok(diffPlans([before], [after]).some((c) => c.ruleId === "api-daily"));
});

test("AT-MON-02 eligibility changes remain visible without a numeric change", () => {
	const before = sample();
	const after = sample();
	before.commercial = "yes";
	after.commercial = "no";
	const change = diffPlans([before], [after]);
	assert.ok(change.some((c) => c.planId === before.id && c.ruleId === null));
});

test("AT-MON-02 incompatible measures cannot be interpreted as a quota expansion", () => {
	const before = sample();
	const after = sample();
	after.rules[0].window = "month";
	after.rules[0].limit = "10000";
	const change = diffPlans([before], [after]).find(
		(c) => c.ruleId === "api-daily",
	);
	assert.equal(change?.kind, "conflict");
	assert.equal(change.quarantine, true);
});

test("AT-MON-02 vanished plans and rules are quarantined without rewriting history", () => {
	const before = sample();
	before.rules.push({
		...before.rules[0],
		id: "api-monthly",
		window: "month",
		limit: "3000",
	});
	const saved = structuredClone(before);
	const changes = diffPlans([before], [sample()]);
	const missing = changes.find((c) => c.ruleId === "api-monthly");
	assert.equal(missing?.kind, "removal");
	assert.equal(missing.quarantine, true);
	const deleted = diffPlans([before], []);
	assert.ok(
		deleted.some(
			(c) => c.planId === before.id && c.kind === "removal" && c.quarantine,
		),
	);
	assert.ok(
		diffPlans([], [before]).some(
			(c) => c.planId === before.id && c.kind === "addition",
		),
	);
	assert.deepEqual(before, saved);
});

test("AT-MON-05 version order reverses the quota direction and never fabricates effective dates", () => {
	const changes = diffPlans(high.plans, low.plans);
	assert.deepEqual(changes.map((c) => c.planId).sort(), [
		"synthetic-api",
		"synthetic-storage",
		"synthetic-web",
	]);
	for (const c of changes) {
		assert.equal(c.kind, "restriction");
		assert.equal(c.effectiveFrom, null);
	}
	assert.deepEqual(
		changes,
		diffPlans([...high.plans].reverse(), [...low.plans].reverse()),
	);
	for (const c of diffPlans(low.plans, high.plans))
		assert.equal(c.kind, "expansion");
	assert.deepEqual(diffPlans(low.plans, structuredClone(low.plans)), []);
	const revised = sample();
	revised.rules[0].limit = "100";
	revised.rules[0].effectiveFrom = "2026-01-02";
	assert.equal(diffPlans([sample()], [revised])[0].effectiveFrom, "2026-01-02");
});

test("AT-MON-06 AT-QA-05 same 101 daily requests cross only the reduced cap without an invoice estimate", () => {
	const workload = {
		users: "0",
		roles: [
			{
				id: "backend",
				planId: "synthetic-api",
				capabilities: ["api"],
				usage: [
					{
						metric: "requests",
						unit: "count",
						pool: "shared",
						window: "day",
						base: "101",
						existing: "0",
					},
				],
			},
		],
	};
	const result = assessImpact(high, { from: "0.1.1", to: "0.1.0", workload });
	assert.equal(result.fromDigest, high.digest);
	assert.equal(result.toDigest, low.digest);
	assert.deepEqual(result.affected, ["synthetic-api/api-daily"]);
	assert.equal(result.scheduler, "disabled");
	assert.equal(result.lastSuccess, null);
	assert.throws(
		() =>
			assessImpact(high, {
				from: "0.1.1",
				to: "0.1.0",
				workload: { ...workload, snapshot: low.digest },
			}),
		/INVALID_REPLAY/,
	);
	const old = result.before.proofs[0],
		current = result.after.proofs[0];
	assert.equal(old.limit, "101");
	assert.equal(old.usage, "101");
	assert.equal(old.slack, "0");
	assert.equal(old.status, "VERIFIED_WITHIN_LIMITS");
	assert.notEqual(result.before.status, "VERIFIED_WITHIN_LIMITS");
	assert.equal(current.limit, "100");
	assert.equal(current.usage, "101");
	assert.equal(current.slack, "-1");
	assert.equal(result.after.status, "EXCEEDS_LIMIT");
	assert.equal(current.source, sample().source.url);
	assert.equal(current.price, null);
	assert.ok(
		result.changes.some(
			(c) => c.ruleId === "api-daily" && c.kind === "restriction",
		),
	);
	assert.deepEqual(loadCatalog("0.1.1"), high);
	assert.deepEqual(loadCatalog("0.1.0"), low);
});

test("AT-MON-02 changed source identities require review even when numeric values agree", () => {
	const before = sample();
	const after = sample();
	after.source.url = "https://different.invalid/api";
	const changes = diffPlans([before], [after]);
	assert.ok(
		changes.some(
			(c) => c.kind === "conflict" && c.fields.includes("url") && c.quarantine,
		),
	);
});

import { monitor, proposal } from "../scripts/monitor.ts";

test("AT-MON-03 and MON-07 distinguish offline checks from successful harvest", () => {
	const day = monitor("17 3 * * *");
	assert.equal(day.period, "daily");
	assert.equal(day.lastProviderSuccess, null);
	assert.ok(day.blocked.includes("Turso"));
	assert.ok(!day.reviewQueue.includes("Render"));
	assert.ok(monitor("47 5 1 * *").reviewQueue.includes("Render"));
	assert.throws(() => proposal("main"));
	assert.ok(
		proposal("codex/catalog-review-" + "a".repeat(64)).includes("--draft"),
	);
});

import { readFileSync } from "node:fs";
import { history } from "../src/history.ts";
import { parseReferenceCatalog } from "../src/release.ts";

test("AT-MON-06 public reference replay isolates private and synthetic sources", () => {
	const current = parseReferenceCatalog(
		readFileSync(new URL("../data/references.json", import.meta.url)),
	);
	const previous = parseReferenceCatalog(
		readFileSync(new URL("../data/references-previous.json", import.meta.url)),
	);
	const labels = { from: "previous", to: "current" } as const;
	const result = history(current, labels);
	assert.equal(result.fromDigest, previous.digest);
	assert.equal(result.toDigest, current.digest);
	assert.equal(result.scheduler, "external");
	assert.deepEqual(result.pendingReviews, []);
	assert.deepEqual(result.blocked, []);
	assert.deepEqual(result.changes, diffPlans(previous.plans, current.plans));
	assert.throws(() => history(high, labels), /HISTORY_UNAVAILABLE/);
	assert.throws(
		() => history(current, { ...labels, from: "0.1.0" }),
		/HISTORY_UNAVAILABLE/,
	);
	assert.throws(
		() => history({ ...current, digest: "private" }, labels),
		/HISTORY_UNAVAILABLE/,
	);
	const plan =
		current.plans.find((p) => result.changes.some((c) => c.planId === p.id)) ??
		current.plans[0];
	const rule = plan.rules[0];
	const impact = assessImpact(current, {
		...labels,
		workload: {
			users: "1",
			roles: [
				{
					id: "service",
					planId: plan.id,
					capabilities: plan.capabilities,
					usage: [
						{
							metric: rule.metric,
							unit: rule.unit,
							window: rule.window,
							pool: "shared",
							base: "1",
							existing: "0",
						},
					],
				},
			],
		},
	});
	assert.equal(
		impact.affected.length,
		result.changes.filter((c) => c.planId === plan.id).length,
	);
	assert.notEqual(impact.after.status, "VERIFIED_WITHIN_LIMITS");
});
