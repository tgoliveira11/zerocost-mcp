import { z } from "zod";

// Integer units. Consumption is cumulative and every committed debit survives
// refreshes and recovery. Never subtract provider lag or assume a refund.
const units = z.int().nonnegative();
const cell = z.strictObject({
	limit: units.positive(),
	used: units,
	cost: units.positive(),
});
const evidence = z.strictObject({
	scope: z.literal("fleet"),
	approved: z.literal(true),
	measured: z.literal(true),
	epoch: units.positive(),
	observedAt: units,
	expiresAt: units,
	periodEnd: units,
	resources: z.strictObject({
		compute: cell,
		requests: cell,
		transfer: cell,
		logging: cell,
		telemetry: cell,
		storage: cell,
		automation: cell,
		shared: cell,
	}),
	exports: z.strictObject({
		points: cell,
		compute: cell,
		queryBytes: cell,
		shared: cell,
	}),
});
type Reading = z.infer<typeof evidence>;
const stored = z.strictObject({
	version: z.literal(1),
	clock: units,
	barrier: units,
	reading: evidence.nullable(),
	latch: z.enum(["normal", "restricted", "suspended"]),
	exportOff: z.boolean(),
	pair: z.array(z.strictObject({ epoch: units, expiresAt: units })).max(2),
	calls: units,
	points: units,
});
export type State = z.infer<typeof stored>;
export function initial(now: number): State {
	return stored.parse({
		version: 1,
		clock: now,
		barrier: now,
		reading: null,
		latch: "suspended",
		exportOff: true,
		pair: [],
		calls: 0,
		points: 0,
	});
}
const groups = ["resources", "exports"] as const;
// Shared, compute and telemetry caps include debits from both paths.
// Export limits are subordinate caps, never a second spendable balance.
function peak(r: Reading, calls: number, points: number) {
	let high = 0;
	for (const [name, item] of Object.entries(r.resources)) {
		const extra =
			name === "shared" || name === "compute"
				? r.exports[name].cost
				: name === "telemetry"
					? r.exports.points.cost
					: 0;
		const total =
			BigInt(item.used) +
			BigInt(calls) * BigInt(item.cost) +
			BigInt(points) * BigInt(extra);
		high = Math.max(high, Number((total * 10000n) / BigInt(item.limit)));
	}
	return high;
}
function consistent(old: Reading, r: Reading) {
	if (
		r.epoch <= old.epoch ||
		r.observedAt <= old.observedAt ||
		r.periodEnd !== old.periodEnd
	)
		return false;
	for (const g of groups) {
		const prev: Record<string, z.infer<typeof cell>> = old[g];
		for (const [key, item] of Object.entries(r[g])) {
			const prior = prev[key];
			if (
				item.limit > prior.limit ||
				item.used < prior.used ||
				item.cost < prior.cost
			)
				return false;
		}
	}
	return true;
}
const commandSchema = z.discriminatedUnion("action", [
	z.strictObject({
		action: z.literal("reserve"),
		kind: z.enum(["read", "other", "export"]),
	}),
	z.strictObject({ action: z.literal("ingest"), input: z.unknown() }),
	z.strictObject({ action: z.literal("recover"), first: units, second: units }),
	z.strictObject({ action: z.literal("status") }),
	z.strictObject({ action: z.literal("rotate") }),
]);

export function apply(
	state: State,
	command: unknown,
	now: number,
): { state: State; result: unknown } {
	const s = stored.parse(state);
	const cmd = commandSchema.parse(command);
	const done = (result: unknown) => ({ state: s, result });
	function trip(mode: "suspended" | "restricted" | "export") {
		if (mode === "suspended" || (mode === "restricted" && s.latch === "normal"))
			s.latch = mode;
		s.exportOff = true;
		s.pair = [];
		s.barrier = s.clock;
	}
	if (!Number.isSafeInteger(now) || now < s.clock) {
		trip("suspended");
		return done(cmd.action === "ingest" ? "suspended" : false);
	}
	s.clock = now;
	if (cmd.action === "rotate") {
		if (!s.reading || now < s.reading.periodEnd) return done(false);
		return { state: initial(now), result: true };
	}
	if (s.reading && now >= s.reading.expiresAt) trip("suspended");
	if (cmd.action === "ingest") {
		const parsed = evidence.safeParse(cmd.input);
		const r = parsed.data;
		if (
			!r ||
			r.observedAt > now ||
			r.expiresAt <= now ||
			r.expiresAt - r.observedAt > 300000 ||
			r.expiresAt > r.periodEnd ||
			(s.reading && !consistent(s.reading, r))
		) {
			trip("suspended");
			return done("suspended");
		}
		s.reading = r;
	}
	const r = s.reading;
	const fresh = !!r && now < r.expiresAt;
	const current = fresh ? peak(r, s.calls, s.points) : 10000;
	function evaluate(value: number) {
		if (value >= 9500) trip("suspended");
		else if (value >= 8500) trip("restricted");
		else if (value >= 7000) trip("export");
	}
	evaluate(current);
	const mode = () =>
		s.latch !== "normal" ? s.latch : current >= 7000 ? "alert" : "normal";
	if (cmd.action === "status")
		return done({
			mode: mode(),
			fresh,
			periodEnd: r?.periodEnd ?? null,
			epoch: r?.epoch ?? null,
			expiresAt: r?.expiresAt ?? null,
			calls: s.calls,
			points: s.points,
			exportOff: s.exportOff,
			pair: s.pair.filter((x) => x.expiresAt > now).map((x) => x.epoch),
		});
	if (!r || !fresh) return done(false);
	s.pair = s.pair.filter((x) => x.expiresAt > now);
	if (cmd.action === "ingest") {
		if (
			current < 7000 &&
			r.observedAt > s.barrier &&
			(s.exportOff || s.latch !== "normal")
		) {
			s.pair = [
				...s.pair.slice(-1),
				{ epoch: r.epoch, expiresAt: r.expiresAt },
			];
		}
		return done(mode());
	}
	if (cmd.action === "recover") {
		if (
			current >= 7000 ||
			s.pair.length !== 2 ||
			cmd.first !== s.pair[0].epoch ||
			cmd.second !== s.pair[1].epoch ||
			cmd.second !== r.epoch
		) {
			trip("suspended");
			return done(false);
		}
		s.latch = "normal";
		s.pair = [];
		s.barrier = now;
		s.exportOff = Object.values(r.exports).some(
			(x) =>
				BigInt(x.used) + BigInt(s.points + 1) * BigInt(x.cost) >
				BigInt(x.limit),
		);
		return done(true);
	}
	// Leave a guard interval longer than the bounded client round trip.
	if (r.expiresAt - now <= 2000) {
		trip("suspended");
		return done(false);
	}
	if (cmd.kind === "export") {
		if (mode() !== "normal" || s.exportOff) return done(false);
		if (
			s.points >= Number.MAX_SAFE_INTEGER ||
			peak(r, s.calls, s.points + 1) >= 7000 ||
			Object.values(r.exports).some(
				(x) =>
					BigInt(x.used) + BigInt(s.points + 1) * BigInt(x.cost) >
					BigInt(x.limit),
			)
		) {
			trip("export");
			return done(false);
		}
		s.points++;
		return done(true);
	}
	if (s.latch === "suspended") return done(false);
	const projected = peak(r, s.calls + 1, s.points);
	evaluate(projected);
	if (
		mode() === "suspended" ||
		(mode() === "restricted" && cmd.kind !== "read")
	)
		return done(false);
	s.calls++;
	return done(true);
}
