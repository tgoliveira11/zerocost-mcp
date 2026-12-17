import { AsyncLocalStorage } from "node:async_hooks";
import { randomInt } from "node:crypto";
import { telemetryAttributes } from "./telemetry-policy.ts";

type Emit = (name: string, value: number, tags: Record<string, string>) => void;
const context = new AsyncLocalStorage<{
	emit: Emit;
	token: string;
	used: boolean;
}>();
const day = 86400000;
function allowed(token: string) {
	const env = process.env;
	if (
		env.VERCEL !== "1" ||
		env.VERCEL_ENV !== "production" ||
		env.VERCEL_GIT_COMMIT_REF !== "vercel-production" ||
		env.ZEROCOST_METRICS_PILOT !== token ||
		!/^[a-f0-9]{40}:[0-9]{13}$/.test(token) ||
		token.slice(0, 40) !== env.VERCEL_GIT_COMMIT_SHA
	)
		return false;
	const elapsed = Date.now() - Number(token.slice(41));
	return elapsed >= 0 && elapsed < day;
}

export function withPilot<T>(
	emit: Emit,
	run: () => T,
	draw = () => randomInt(100),
): T {
	const token = process.env.ZEROCOST_METRICS_PILOT;
	if (!token || !allowed(token)) return run();
	let selected = false;
	try {
		selected = draw() === 0;
	} catch {
		/* Skip measurement. */
	}
	return selected ? context.run({ emit, token, used: false }, run) : run();
}
export function sampled() {
	return context.getStore()?.used === false;
}
export function countSample(value: unknown) {
	const state = context.getStore();
	if (!state || state.used) return;
	state.used = true;
	try {
		const data = telemetryAttributes(value);
		if (
			!data ||
			(data.protocol !== "mcp" && data.protocol !== "rest") ||
			!allowed(state.token)
		)
			return;
		state.emit("zerocost.sampled_calls", 1, {
			protocol: data.protocol,
			tool: data.tool,
			outcome: data.outcome,
		});
	} catch {
		/* Never log, retry or affect dispatch. */
	}
}
