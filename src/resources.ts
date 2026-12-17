import { z } from "zod";
import { operationClass } from "./budgets.ts";

const quantity = z.int().nonnegative();
const evidence = z.strictObject({
	approved: z.literal(true),
	measured: z.literal(true),
	observedAt: quantity,
	expiresAt: quantity,
	resources: z.strictObject({
		compute: quantity,
		requests: quantity,
		transfer: quantity,
		logging: quantity,
		telemetry: quantity,
		storage: quantity,
		automation: quantity,
		shared: quantity,
	}),
});
const modes = ["normal", "restricted", "read-only", "suspended"] as const;
export type ResourceMode = (typeof modes)[number] | "recovery";
// Operator-side normalized pressure in basis points. No account API or request input.
export function resourcePolicy(
	read: () => unknown,
	now = Date.now,
	thresholds: readonly number[] = [7000, 8500, 9500],
) {
	const [low, medium, high] = thresholds;
	if (
		thresholds.length !== 3 ||
		!thresholds.every(Number.isSafeInteger) ||
		!(0 < low && low < medium && medium < high && high <= 10000)
	)
		throw new Error("INVALID_THRESHOLDS");
	let level = 0;
	function measured() {
		try {
			const result = evidence.safeParse(read());
			const time = now();
			if (!result.success || !Number.isSafeInteger(time)) return 3;
			const { observedAt, expiresAt, resources } = result.data;
			if (time < observedAt || time >= expiresAt) return 3;
			const peak = Math.max(...Object.values(resources));
			return peak >= high ? 3 : peak >= medium ? 2 : peak >= low ? 1 : 0;
		} catch {
			return 3;
		}
	}
	function state() {
		level = Math.max(level, measured());
		return modes[level];
	}
	let recovering = false;
	return {
		state: (): ResourceMode => {
			const current = state();
			if (current !== "normal") recovering = false;
			return recovering ? "recovery" : current;
		},
		recover() {
			const pressure = measured();
			if (pressure !== 0) {
				recovering = false;
				level = Math.max(level, pressure);
				return false;
			}
			if (!recovering) {
				level = 0;
				recovering = true;
				return false;
			}
			recovering = false;
			level = 0;
			return true;
		},
		allows(name: string) {
			const current = state();
			if (current !== "normal") recovering = false;
			if (current === "suspended" || recovering) return false;
			const kind = operationClass(name);
			return (
				current === "normal" ||
				kind === "read" ||
				(current === "restricted" && kind === "quota")
			);
		},
	};
}
