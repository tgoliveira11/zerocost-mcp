import { AsyncLocalStorage } from "node:async_hooks";
import { randomInt } from "node:crypto";
import { telemetryAttributes } from "./telemetry-policy.ts";

type Emit = (name: string, value: number, tags: Record<string, string>) => void;
const context = new AsyncLocalStorage<{
	emit: Emit;
	sha: string;
	used: boolean;
}>();
// The project operator must opt in explicitly. Old pilot keys cannot enable this path.
function allowed(sha: string) {
	const env = process.env;
	return (
		env.VERCEL === "1" &&
		env.VERCEL_ENV === "production" &&
		env.VERCEL_GIT_COMMIT_REF === "vercel-production" &&
		env.ZEROCOST_METRICS === "sampled-calls-v1" &&
		env.ZEROCOST_METRICS_PILOT === undefined &&
		env.VERCEL_GIT_COMMIT_SHA === sha &&
		/^[a-f0-9]{40}$/.test(sha)
	);
}

export function withMetrics<T>(
	emit: Emit,
	run: () => T,
	draw = () => randomInt(100),
): T {
	const sha = process.env.VERCEL_GIT_COMMIT_SHA;
	if (!sha || !allowed(sha)) return run();
	let selected = false;
	try {
		selected = draw() === 0;
	} catch {
		/* Skip measurement. */
	}
	return selected ? context.run({ emit, sha, used: false }, run) : run();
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
			!allowed(state.sha)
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
