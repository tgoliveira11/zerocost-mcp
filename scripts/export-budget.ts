import { z } from "zod";
import type { hostedResourcePolicy } from "../src/hosted-resources.ts";

const units = z.int().nonnegative();
const costs = z.strictObject({
	points: units,
	compute: units,
	queryBytes: units,
	shared: units,
});
const evidence = z.strictObject({
	scope: z.literal("fleet"),
	coordinated: z.literal(true),
	approved: z.literal(true),
	epoch: z.int().positive(),
	at: units,
	until: units,
	allowance: costs,
});
type Cost = z.infer<typeof costs>;
const dimensions = ["points", "compute", "queryBytes", "shared"] as const;
// One trusted local simulation controller per full allocation period.
// A refreshed reading never resets consumed units. No production allocator.
export function exportBudget(
	policy: Pick<ReturnType<typeof hostedResourcePolicy>, "state">,
	read: () => unknown,
	now = Date.now,
	authorize: (epoch: number) => boolean = () => false,
) {
	const spent: Cost = { points: 0, compute: 0, queryBytes: 0, shared: 0 };
	let previous: z.infer<typeof evidence> | undefined;
	let stopped = false,
		clock = 0,
		barrier = -1;
	function trip() {
		stopped = true;
		barrier = clock;
		return false;
	}
	function check() {
		let t: number;
		try {
			t = now();
			if (!Number.isSafeInteger(t) || t < clock) throw Error();
		} catch {
			clock = Number.POSITIVE_INFINITY;
			throw Error("INVALID_CLOCK");
		}
		clock = t;
		const v = evidence.parse(read());
		if (
			v.at > t ||
			v.until <= t ||
			v.until - v.at > 300000 ||
			policy.state() !== "normal" ||
			(previous &&
				(v.epoch < previous.epoch ||
					v.at < previous.at ||
					(v.epoch === previous.epoch &&
						JSON.stringify(v) !== JSON.stringify(previous))))
		)
			throw Error();
		previous = v;
		return v;
	}
	return {
		reserve(input: Cost) {
			if (stopped) return false;
			try {
				const { allowance } = check(),
					c = costs.parse(input);
				if (
					!c.points ||
					!c.compute ||
					!c.shared ||
					dimensions.some((k) => c[k] > allowance[k] - spent[k])
				)
					return trip();
				for (const k of dimensions) spent[k] += c[k];
				return true;
			} catch {
				return trip();
			}
		},
		reset() {
			if (!stopped) return false;
			try {
				const v = check();
				if (
					v.at <= barrier ||
					authorize(v.epoch) !== true ||
					check().epoch !== v.epoch
				)
					return trip();
				stopped = false;
				return true;
			} catch {
				return trip();
			}
		},
		snapshot: () => ({ stopped, spent: { ...spent } }),
	};
}
