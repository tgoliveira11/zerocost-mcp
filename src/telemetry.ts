import { canCountCall, countCall } from "./hosted-metrics.ts";
import {
	type TelemetryAttributes,
	telemetryAttributes,
} from "./telemetry-policy.ts";

type Protocol = TelemetryAttributes["protocol"];
type Labels = Pick<TelemetryAttributes, "tool" | "protocol" | "outcome">;
type Event = Readonly<TelemetryAttributes>;
type Sample = { record(value: number, attributes: Labels): void };

// Structural subset of OTel instruments. Inject only bounded, nonblocking local sinks.
export interface LocalCollector {
	// Local instruments have no automatic enrichment. All other sinks stay blocked.
	automaticFields?: readonly string[];
	calls: { add(value: number, attributes: Labels): void };
	durationMs: Sample;
	responseBytes: Sample;
	span?: { addEvent(name: string, attributes: Event): unknown };
	event?: (
		attributes: Event,
		stillAllowed: () => boolean,
	) => void | Promise<void>;
}

type Configuration = {
	sink: LocalCollector;
	every: number;
	eligible: number;
	selected: number;
	completed: number;
	dropped: number;
	canEmit: () => boolean;
};
let active: Configuration | null = null;

function permitted(config: Configuration) {
	try {
		const fields = config.sink.automaticFields;
		return (
			(fields === undefined ||
				(Array.isArray(fields) && fields.length === 0)) &&
			![
				"VERCEL",
				"VERCEL_ENV",
				"VERCEL_URL",
				"VERCEL_PROJECT_PRODUCTION_URL",
				"VERCEL_GIT_COMMIT_REF",
				"VERCEL_GIT_COMMIT_SHA",
			].some((key) => process.env[key] !== undefined) &&
			config.canEmit() === true &&
			active === config
		);
	} catch {
		return false;
	}
}
let busy = false;

export function configureLocalTelemetry(
	sink: LocalCollector | null,
	every = 0,
	canEmit: () => boolean = () => true,
) {
	active =
		sink && Number.isInteger(every) && every >= 1 && every <= 10000
			? {
					sink,
					every,
					eligible: 0,
					selected: 0,
					completed: 0,
					dropped: 0,
					canEmit,
				}
			: null;
	if (active && !permitted(active)) active = null;
}

export function telemetryCoverage() {
	if (!active) return null;
	const { every, eligible, selected, completed, dropped } = active;
	return Object.freeze({
		every,
		eligible,
		selected,
		completed,
		dropped,
		pending: selected - completed - dropped,
		selectionRate: eligible ? selected / eligible : null,
		billingExact: false as const,
	});
}

function submit(
	protocol: Protocol,
	tool: string,
	outcome: TelemetryAttributes["outcome"],
	extras: Partial<Pick<Event, "durationMs" | "responseBytes" | "status">>,
) {
	if (canCountCall()) {
		countCall(telemetryAttributes({ protocol, tool, outcome }));
		return;
	}
	const config = active;
	if (!config || !permitted(config)) return;
	const attrs = telemetryAttributes({ protocol, tool, outcome, ...extras });
	if (!attrs) return;
	if (config.eligible >= Number.MAX_SAFE_INTEGER) return;
	config.eligible++;
	if (config.eligible % config.every !== 0) return;
	config.selected++;
	if (busy) {
		config.dropped++;
		return;
	}
	busy = true;
	queueMicrotask(async () => {
		let completed = false;
		try {
			if (!permitted(config)) return;
			const data = telemetryAttributes(attrs);
			if (!data) return;
			const labels = Object.freeze({
				tool: data.tool,
				protocol: data.protocol,
				outcome: data.outcome,
			});
			const { sink } = config;
			await sink.calls.add(1, labels);
			if (!permitted(config)) return;
			if (data.durationMs !== undefined)
				await sink.durationMs.record(data.durationMs, labels);
			if (!permitted(config)) return;
			if (data.responseBytes !== undefined)
				await sink.responseBytes.record(data.responseBytes, labels);
			if (!permitted(config)) return;
			await sink.span?.addEvent("zerocost.operation", data);
			if (!permitted(config)) return;
			await sink.event?.(data, () => permitted(config));
			completed = true;
		} catch {
			// Never log collector errors, retry, or write to protocol streams.
		} finally {
			busy = false;
			if (completed) config.completed++;
			else config.dropped++;
		}
	});
}

export function rejectionOutcome(status: number) {
	return status === 429
		? "limited"
		: status === 413
			? "oversized"
			: status === 408 || status === 504
				? "timeout"
				: status >= 500
					? "error"
					: "invalid";
}
export function observeRejection(protocol: Protocol, status: number) {
	if (!canCountCall() && (!active || !permitted(active))) return;
	submit(protocol, "transport", rejectionOutcome(status), { status });
}

export function observe<T>(protocol: Protocol, tool: string, fn: () => T): T {
	if (!canCountCall() && (!active || !permitted(active))) return fn();
	const start = canCountCall() ? 0 : performance.now();
	let result: T;
	try {
		result = fn();
	} catch (error) {
		try {
			const code = error instanceof Error ? error.message : "";
			const outcome =
				code === "UNSUPPORTED"
					? "unsupported"
					: code === "REQUEST_TOO_LARGE" || code === "RESPONSE_TOO_LARGE"
						? "oversized"
						: code === "INVALID_INPUT"
							? "invalid"
							: error instanceof Error && error.name === "TimeoutError"
								? "timeout"
								: "error";
			submit(protocol, tool, outcome, {
				durationMs: canCountCall()
					? undefined
					: Math.round(performance.now() - start),
			});
		} catch {
			/* preserve the original failure */
		}
		throw error;
	}
	try {
		// Only inspect the inner result: the outer envelope defaults to UNKNOWN for reads.
		const data = (
			result as { result?: { status?: unknown; truncated?: boolean } }
		)?.result;
		const outcome = data?.truncated
			? "truncated"
			: data?.status === "UNKNOWN"
				? "unknown"
				: "success";
		submit(protocol, tool, outcome, {
			durationMs: canCountCall()
				? undefined
				: Math.round(performance.now() - start),
			responseBytes: canCountCall()
				? undefined
				: Buffer.byteLength(JSON.stringify(result)),
		});
	} catch {
		/* An observation cannot invalidate a result. */
	}
	return result;
}
