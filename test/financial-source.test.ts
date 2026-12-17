import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { collect, reconcile } from "../scripts/financial-source.ts";

const now = Date.parse("2026-05-15T12:00:00.000Z");
const at = (delta: number) => new Date(now + delta).toISOString();

function fixture() {
	const teamId = "team_abc",
		projectId = "prj_abc",
		teamSlug = "private-synthetic-team";
	return {
		teamId,
		projectId,
		budgetRetrievedAt: at(-2000),
		usageRetrievedAt: at(-1000),
		budget: {
			teamId,
			teamSlug,
			target: { name: "zerocost-mcp", scope: "project", scopeId: projectId },
			spend: { unit: "usd", currentSpend: 0.37 },
			budget: {
				ownerId: teamId,
				scope: "project",
				scopeId: projectId,
				scopeName: "zerocost-mcp",
				status: "active",
				amount: 8,
				thresholds: [{ percent: 100, pauseUsage: true }],
			},
		},
		usage: {
			context: teamSlug,
			period: {
				from: "2026-05-01T00:00:00.000Z",
				to: "2026-06-01T00:00:00.000Z",
			},
			costUnit: "USD",
			creditBalance: {
				cadence: "monthly",
				currency: "USD",
				allocated: 40,
				remaining: 32.656,
				used: 7.34,
			},
			services: [{ cost: 1 }],
			totals: { cost: 1 },
		},
	};
}

function held(input: unknown) {
	const report = reconcile(input, now);
	assert.equal(report.status, "HOLD");
	assert.equal(report.unit, "USD");
	assert.equal(report.measurementWatermark, null);
	assert.ok(report.reasons.length > 0);
	const serialized = JSON.stringify(report);
	assert.doesNotMatch(serialized, /team_abc|prj_abc|private-synthetic-team/);
	for (const field of [
		"approved",
		"measured",
		"recover",
		"recovery",
		"resources",
		"exports",
		"safeAllocation",
		"headroom",
		"epoch",
	])
		assert.ok(!Object.hasOwn(report, field), field);
	return report;
}

test("ZC-155 project spend and rounded team credits remain separate private observations", () => {
	const data = fixture();
	const report = held(data);
	assert.equal(report.project.cap, 8);
	assert.equal(report.project.reportedUsage, 0.37);
	assert.equal(report.project.pause, true);
	assert.equal(report.project.retrievedAt, data.budgetRetrievedAt);
	assert.equal(report.account.retrievedAt, data.usageRetrievedAt);
	assert.equal(report.account.remainingCredits, 32.656);
});

test("ZC-155 crossed scope or account identity fails closed", () => {
	const f = fixture();
	for (const input of [
		{ ...f, teamId: "team_other" },
		{ ...f, projectId: "prj_other" },
		{ ...f, usage: { ...f.usage, context: "other-team" } },
		{ ...f, budget: { ...f.budget, teamId: "team_other" } },
		...[
			{ name: "other-project" },
			{ scope: "team" },
			{ scopeId: "prj_other" },
		].map((change) => ({
			...f,
			budget: { ...f.budget, target: { ...f.budget.target, ...change } },
		})),
		...[
			{ scope: "team" },
			{ ownerId: "team_other" },
			{ scopeId: "prj_other" },
			{ scopeName: "other-project" },
		].map((change) => ({
			...f,
			budget: { ...f.budget, budget: { ...f.budget.budget, ...change } },
		})),
	])
		assert.throws(() => reconcile(input, now));
});

test("ZC-155 invalid currency, amounts, missing credits and material reconciliation gaps fail closed", () => {
	const f = fixture();
	const u = f.usage;
	for (const usage of [
		{ ...u, costUnit: "EUR" },
		{ ...u, creditBalance: undefined },
		{ ...u, totals: { cost: 2 } },
		{ ...u, services: [{ cost: -1 }] },
		...[
			{ remaining: -1 },
			{ remaining: 20.1 },
			{ remaining: 14.1 },
			{ allocated: Number.NaN },
			{ used: Number.POSITIVE_INFINITY },
			{ currency: "EUR" },
		].map((change) => ({
			...u,
			creditBalance: { ...u.creditBalance, ...change },
		})),
	])
		assert.throws(() => reconcile({ ...f, usage }, now));
	for (const amount of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
		const data = fixture();
		data.budget.budget.amount = amount;
		assert.throws(() => reconcile(data, now));
	}
	for (const spend of [
		{ unit: "eur", currentSpend: 0 },
		{ unit: "usd", currentSpend: -1 },
	])
		assert.throws(() =>
			reconcile({ ...f, budget: { ...f.budget, spend } }, now),
		);
});

test("ZC-155 missing pause is never inferred, stale retrieval never clears the hold", () => {
	const data = fixture();
	data.budget.budget.thresholds = [];
	assert.equal(held(data).project.pause, false);
	data.budget.budget.thresholds = [{ percent: 100, pauseUsage: false }];
	assert.equal(held(data).project.pause, false);
	held({
		...fixture(),
		budgetRetrievedAt: at(-600000),
		usageRetrievedAt: at(-590000),
	});
	held({ ...fixture(), budgetRetrievedAt: at(0), usageRetrievedAt: at(0) });
});

test("ZC-155 retrieval cannot be future dated or outside the reported usage period", () => {
	const f = fixture();
	for (const change of [
		{ budgetRetrievedAt: at(1) },
		{ usageRetrievedAt: at(1) },
		{ usageRetrievedAt: "invalid" },
		{ usageRetrievedAt: at(-3000) },
	])
		assert.throws(() => reconcile({ ...f, ...change }, now));
	for (const period of [
		{ from: at(0), to: f.usage.period.to },
		{ from: f.usage.period.from, to: f.usageRetrievedAt },
		{ from: at(-1000), to: at(-2000) },
	])
		assert.throws(() =>
			reconcile({ ...f, usage: { ...f.usage, period } }, now),
		);
});

test("ZC-244 no spendable balance is inferred from a pause or unused shared credits", () => {
	const f = fixture();
	const fresh = held({
		...f,
		usage: {
			...f.usage,
			services: [{ cost: 1, description: "private-synthetic-team" }],
		},
	});
	for (const reason of [
		"NO_MEASUREMENT_WATERMARK",
		"SHARED_CREDIT_NOT_RESERVED",
		"UNBOUNDED_REPORTING_LAG",
	])
		assert.ok(fresh.reasons.includes(reason));
	assert.ok(!fresh.reasons.includes("OLD_CAPTURE"));
	assert.ok(
		held({ ...f, budgetRetrievedAt: at(-300000) }).reasons.includes(
			"OLD_CAPTURE",
		),
	);
	f.budget.spend.currentSpend = 8;
	f.usage.creditBalance.remaining = 0;
	f.usage.creditBalance.used = 40;
	const exhausted = held(f);
	assert.ok(exhausted.reasons.includes("SHARED_CREDIT_EXHAUSTED"));
	assert.ok(exhausted.reasons.includes("PROJECT_CAP_REACHED"));
});

test("ZC-155 half-cent rounding has a bound and duplicate pause definitions are invalid", () => {
	const data = fixture();
	data.usage.creditBalance.remaining = 32.655;
	held(data);
	data.usage.creditBalance.remaining = 32.654;
	assert.throws(() => reconcile(data, now));
	const f = fixture();
	f.budget.budget.thresholds.push({ percent: 100, pauseUsage: false });
	assert.throws(() => reconcile(f, now));
	f.budget.budget.thresholds = [{ percent: 90, pauseUsage: true }];
	assert.ok(held(f).reasons.includes("NO_PAUSE_AT_CAP"));
});

test("ZC-155 explicit collector reads exactly two native commands and uses separate receipt times", () => {
	const f = fixture(),
		calls: string[][] = [];
	const times = [now - 1000, now];
	const result = collect(
		f.teamId,
		f.projectId,
		(args) => {
			calls.push(args);
			return calls.length === 1 ? f.budget : f.usage;
		},
		() => times.shift() as number,
	);
	assert.deepEqual(calls, [
		[
			"billing",
			"budgets",
			"inspect",
			"--project",
			f.projectId,
			"--scope",
			f.teamId,
			"--json",
		],
		["billing", "usage", "--scope", f.teamId, "--json"],
	]);
	assert.equal(result.project.retrievedAt, at(-1000));
	assert.equal(result.account.retrievedAt, at(0));
	assert.equal(result.measurementWatermark, null);
	assert.equal(result.status, "HOLD");
});
test("ZC-155 invalid pins, wrong budget, clock reversal and read failure never trigger retries", () => {
	const f = fixture();
	let count = 0;
	const read = () => {
		count++;
		return f.budget;
	};
	assert.throws(() => collect("--help", f.projectId, read, () => now));
	assert.equal(count, 0);
	assert.throws(() => collect(f.teamId, "prj_other", read, () => now));
	assert.equal(count, 1);
	const times = [now, now - 1];
	assert.throws(
		() =>
			collect(
				f.teamId,
				f.projectId,
				(args) => (args[1] === "usage" ? f.usage : f.budget),
				() => times.shift() as number,
			),
		/CLOCK_REGRESSION/,
	);
	assert.throws(() =>
		collect(
			f.teamId,
			f.projectId,
			() => {
				count++;
				throw Error("failure");
			},
			() => now,
		),
	);
	assert.equal(count, 2);
});

test("ZC-155 live mode rejects redirected stdin and hosted environments without CLI access", () => {
	for (const env of [{}, { CI: "true" }, { VERCEL: "1" }]) {
		const result = spawnSync(
			process.execPath,
			["scripts/financial-source.ts", "--inspect-current-billing"],
			{
				env: {
					...env,
					BILLING_CLI: "/unavailable",
					BILLING_TEAM: "team_test",
					BILLING_PROJECT: "prj_test",
				},
				encoding: "utf8",
			},
		);
		assert.equal(result.status, 1);
		assert.equal(result.stdout, "");
		assert.equal(
			result.stderr.trim(),
			"HOLD. Private financial evidence unavailable or inconsistent.",
		);
	}
});
