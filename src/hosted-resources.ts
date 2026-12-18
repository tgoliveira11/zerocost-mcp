import { z } from "zod";
import { operationClass } from "./budgets.ts";

const maxValidityMs = 300_000;
const amount = z.int().nonnegative();
const reading = z.strictObject({
	scope: z.literal("fleet"),
	epoch: z.int().positive(),
	approved: z.literal(true),
	measured: z.literal(true),
	observedAt: amount,
	expiresAt: amount,
	resources: z.strictObject({
		compute: amount,
		requests: amount,
		transfer: amount,
		logging: amount,
		telemetry: amount,
		storage: amount,
		automation: amount,
		shared: amount,
	}),
});
type Snapshot = z.infer<typeof reading>;
export type HostedResourceGuard = { allows(name: string): boolean };

// Local simulation. Only a trusted, out-of-band owner adapter may authorize
// the exact pair. The request path never invokes that adapter.
export function hostedResourcePolicy(
	read: () => unknown,
	now = Date.now,
	authorizeOwner: (firstEpoch: number, secondEpoch: number) => boolean = () =>
		false,
) {
	let latch: "restricted" | "suspended" | undefined;
	let latest: Snapshot | undefined;
	let safe: Snapshot[] = [];
	let lastClock = 0;
	let barrier = 0;
	let barrierTime = -1;
	function invalidate() {
		safe = [];
		barrier = latest?.epoch ?? 0;
		// Even unexpired observations made before the fault cannot prove recovery.
		barrierTime = lastClock;
	}
	function state() {
		try {
			const at = now();
			if (!Number.isSafeInteger(at) || at < lastClock) throw Error();
			lastClock = at;
			const r = reading.parse(read());
			if (
				r.expiresAt - r.observedAt > maxValidityMs ||
				r.observedAt > at ||
				at >= r.expiresAt ||
				(latest &&
					(r.epoch < latest.epoch ||
						r.observedAt < latest.observedAt ||
						(r.epoch === latest.epoch &&
							JSON.stringify(r) !== JSON.stringify(latest))))
			)
				throw Error();
			latest = r;
			const peak = Math.max(...Object.values(r.resources));
			if (peak >= 7000) {
				invalidate();
				if (peak >= 9500) latch = "suspended";
				else if (peak >= 8500) latch ??= "restricted";
				return latch ?? "alert";
			}
			if (latch) {
				safe = safe.filter((obs) => at < obs.expiresAt);
				const prev = safe.at(-1);
				if (
					r.epoch > (prev?.epoch ?? barrier) &&
					r.observedAt > (prev?.observedAt ?? barrierTime)
				) {
					safe = [...safe.slice(-1), r];
				}
			}
			return latch ?? "normal";
		} catch {
			invalidate();
			latch = "suspended";
			return latch;
		}
	}
	return {
		state,
		allows(name: string) {
			const mode = state();
			return (
				mode === "normal" ||
				mode === "alert" ||
				(mode === "restricted" && operationClass(name) === "read")
			);
		},
		recover() {
			state();
			if (!latch || safe.length !== 2) return false;
			const [first, second] = safe;
			try {
				if (authorizeOwner(first.epoch, second.epoch) !== true) {
					invalidate();
					return false;
				}
				state();
				if (safe[0] !== first || safe[1] !== second) return false;
				invalidate();
				latch = undefined;
				return true;
			} catch {
				invalidate();
				latch = "suspended";
				return false;
			}
		},
	};
}
