// ZC-155 / ZC-244. Operator evidence only. Never construct a ledger reading.
import { execFileSync } from "node:child_process";
import { isAbsolute } from "node:path";
import { z } from "zod";
import { privateBatch } from "./dashboard.ts";

const stamp = z.iso.datetime();
const money = z.number().nonnegative().max(1_000_000_000);
const team = z.string().regex(/^team_[a-zA-Z0-9]+$/);
const project = z.string().regex(/^prj_[a-zA-Z0-9]+$/);
const scope = { scope: z.literal("project"), scopeId: project };
const name = z.literal("zerocost-mcp");
const inputSchema = z.strictObject({
	teamId: team,
	projectId: project,
	budgetRetrievedAt: stamp,
	usageRetrievedAt: stamp,
	budget: z.object({
		teamId: team,
		teamSlug: z.string().min(1),
		target: z.object({ ...scope, name }),
		spend: z.object({ unit: z.literal("usd"), currentSpend: money }),
		budget: z.object({
			...scope,
			ownerId: team,
			scopeName: name,
			status: z.literal("active"),
			amount: money.positive(),
			thresholds: z.array(
				z.object({
					percent: z.int().positive().max(100),
					pauseUsage: z.boolean().default(false),
				}),
			),
		}),
	}),
	usage: z.object({
		period: z.object({ from: stamp, to: stamp }),
		context: z.string().min(1),
		costUnit: z.literal("USD"),
		creditBalance: z.object({
			cadence: z.literal("monthly"),
			currency: z.literal("USD"),
			allocated: money,
			used: money,
			remaining: money,
		}),
		services: z.array(z.object({ cost: money })).min(1),
		totals: z.object({ cost: money }),
	}),
});

export function reconcile(input: unknown, now: number) {
	const {
		teamId,
		projectId,
		budgetRetrievedAt,
		usageRetrievedAt,
		budget: b,
		usage: u,
	} = inputSchema.parse(input);
	const c = u.creditBalance;
	const t = [Date.parse(budgetRetrievedAt), Date.parse(usageRetrievedAt)];
	const costs = u.services.reduce((sum, x) => sum + x.cost, 0);
	// The CLI can round used credit to cents while retaining a precise remainder.
	if (
		!Number.isSafeInteger(now) ||
		t[1] < t[0] ||
		b.teamId !== teamId ||
		b.budget.ownerId !== teamId ||
		b.target.scopeId !== projectId ||
		b.budget.scopeId !== projectId ||
		u.context !== b.teamSlug ||
		!t.every(
			(x) =>
				x >= Date.parse(u.period.from) &&
				x < Date.parse(u.period.to) &&
				x <= now,
		) ||
		c.remaining > c.allocated ||
		c.used > c.allocated ||
		Math.abs(c.allocated - c.remaining - c.used) > 0.005001 ||
		Math.abs(costs - u.totals.cost) > 0.000001 ||
		new Set(b.budget.thresholds.map((h) => h.percent)).size !==
			b.budget.thresholds.length
	)
		throw Error("INCONSISTENT_BILLING_EVIDENCE");

	const pause = b.budget.thresholds.some(
		(h) => h.percent === 100 && h.pauseUsage,
	);
	const reasons = [
		"NO_MEASUREMENT_WATERMARK",
		"UNBOUNDED_REPORTING_LAG",
		"SHARED_CREDIT_NOT_RESERVED",
		"INCOMPLETE_FLEET_COVERAGE",
		"UNVERIFIED_RESOURCE_CEILINGS",
	];
	if (!pause) reasons.push("NO_PAUSE_AT_CAP");
	if (b.spend.currentSpend >= b.budget.amount)
		reasons.push("PROJECT_CAP_REACHED");
	if (c.remaining === 0) reasons.push("SHARED_CREDIT_EXHAUSTED");
	if (now - Math.min(...t) >= 300000) reasons.push("OLD_CAPTURE");
	return {
		status: "HOLD",
		unit: "USD",
		measurementWatermark: null,
		project: {
			cap: b.budget.amount,
			reportedUsage: b.spend.currentSpend,
			pause,
			retrievedAt: budgetRetrievedAt,
		},
		account: {
			remainingCredits: c.remaining,
			allocatedCredits: c.allocated,
			reportedUsedCredits: c.used,
			retrievedAt: usageRetrievedAt,
		},
		period: u.period,
		reasons,
	};
}

export function collect(
	expectedTeam: unknown,
	expectedProject: unknown,
	read: (args: string[]) => unknown,
	clock: () => number,
) {
	const teamId = team.parse(expectedTeam),
		projectId = project.parse(expectedProject);
	const common = ["--scope", teamId, "--json"];
	const budget = inputSchema.shape.budget.parse(
		read(["billing", "budgets", "inspect", "--project", projectId, ...common]),
	);
	const first = clock();
	if (
		budget.teamId !== teamId ||
		budget.target.scopeId !== projectId ||
		budget.budget.ownerId !== teamId ||
		budget.budget.scopeId !== projectId
	)
		throw Error("WRONG_BUDGET");
	const usage = read(["billing", "usage", ...common]);
	const last = clock();
	if (last < first) throw Error("CLOCK_REGRESSION");
	return reconcile(
		{
			teamId,
			projectId,
			budget,
			usage,
			budgetRetrievedAt: new Date(first).toISOString(),
			usageRetrievedAt: new Date(last).toISOString(),
		},
		last,
	);
}

function live() {
	const cli = process.env.BILLING_CLI;
	if (!cli || !isAbsolute(cli) || !process.stdin.isTTY)
		throw Error("MANUAL_ONLY");
	return collect(
		process.env.BILLING_TEAM,
		process.env.BILLING_PROJECT,
		(args) =>
			JSON.parse(
				execFileSync(cli, args, {
					encoding: "utf8",
					stdio: ["ignore", "pipe", "pipe"],
					shell: false,
					timeout: 30000,
					maxBuffer: 65536,
					env: {
						HOME: process.env.HOME,
						PATH: process.env.PATH,
						VERCEL_TELEMETRY_DISABLED: "1",
						NO_UPDATE_NOTIFIER: "1",
						CI: "1",
					},
				}),
			),
		Date.now,
	);
}

if (import.meta.main) {
	try {
		const [path, ...extra] = process.argv.slice(2);
		if (
			!path ||
			extra.length ||
			Object.keys(process.env).some(
				(k) => k === "CI" || k === "VERCEL" || k.startsWith("VERCEL_"),
			)
		)
			throw Error("LOCAL_ONLY");
		console.log(
			JSON.stringify(
				path === "--inspect-current-billing"
					? live()
					: reconcile(privateBatch(path), Date.now()),
				null,
				2,
			),
		);
	} catch {
		console.error(
			"HOLD. Private financial evidence unavailable or inconsistent.",
		);
		process.exitCode = 1;
	}
}
