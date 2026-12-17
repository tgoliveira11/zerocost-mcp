import { AsyncLocalStorage } from "node:async_hooks";
import { fleetConfigured, reserve } from "./fleet.ts";
import { telemetryAttributes } from "./telemetry-policy.ts";

type Emit = (name: string, value: number, tags: Record<string, string>) => void;
const context = new AsyncLocalStorage<{
	emit: Emit;
	sha: string;
	used: boolean;
	bundled?: boolean;
}>();
// The project operator must opt in explicitly. Old pilot keys cannot enable this path.
function allowed(sha: string) {
	const env = process.env;
	return (
		env.VERCEL === "1" &&
		env.VERCEL_ENV === "production" &&
		env.VERCEL_GIT_COMMIT_REF === "vercel-production" &&
		env.ZEROCOST_METRICS === "all-calls-v1" &&
		env.ZEROCOST_METRICS_PILOT === undefined &&
		env.VERCEL_GIT_COMMIT_SHA === sha &&
		/^[a-f0-9]{40}$/.test(sha)
	);
}

export function withMetrics<T>(emit: Emit, run: () => T): T {
	const sha = process.env.VERCEL_GIT_COMMIT_SHA;
	if (!sha || !allowed(sha)) return run();
	return context.run({ emit, sha, used: false }, run);
}
// Once a bundle was requested its outcome is final, even on timeout.
export function settleBundle(granted: boolean) {
	const state = context.getStore();
	if (state) state.bundled = granted;
}
export function canCountCall() {
	return context.getStore()?.used === false;
}
export function countCall(value: unknown) {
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
		state.emit("zerocost.calls", 1, {
			protocol: data.protocol,
			tool: data.tool,
			outcome: data.outcome,
		});
	} catch {
		/* Never log, retry or affect dispatch. */
	}
}

// The observation hook runs after service admission. Rejections before
// dispatch are independently charged to the export allowance only.
export function withReservedMetrics<T>(
	emit: Emit,
	run: () => T,
	keepAlive: (task: Promise<void>) => void,
) {
	if (!fleetConfigured()) return withMetrics(emit, run);
	const sha = process.env.VERCEL_GIT_COMMIT_SHA;
	if (!sha || !allowed(sha)) return run();
	return withMetrics((name, value, tags) => {
		const bundled = context.getStore()?.bundled;
		if (bundled !== undefined) {
			if (bundled && allowed(sha)) emit(name, value, tags);
			return;
		}
		const task = reserve("export")
			.then((granted) => {
				if (granted && allowed(sha)) emit(name, value, tags);
			})
			.catch(() => {});
		keepAlive(task);
	}, run);
}
