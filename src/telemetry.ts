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
	calls: { add(value: number, attributes: Labels): void };
	durationMs: Sample;
	responseBytes: Sample;
	span?: { addEvent(name: string, attributes: Event): unknown };
	event?: (attributes: Event) => void | Promise<void>;
}

let active: { sink: LocalCollector; every: number; index: number } | null =
	null;
let busy = false;

export function configureLocalTelemetry(
	sink: LocalCollector | null,
	every = 1,
) {
	active =
		sink && Number.isInteger(every) && every >= 1 && every <= 10000
			? { sink, every, index: 0 }
			: null;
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
	if (!config || busy) return;
	const attrs = telemetryAttributes({ protocol, tool, outcome, ...extras });
	if (!attrs) return;
	busy = true;
	queueMicrotask(async () => {
		try {
			if (config !== active) return;
			const data = telemetryAttributes(attrs);
			if (!data) return;
			const labels = Object.freeze({
				tool: data.tool,
				protocol: data.protocol,
				outcome: data.outcome,
			});
			const { sink } = config;
			await sink.calls.add(1, labels);
			if (data.durationMs !== undefined)
				await sink.durationMs.record(data.durationMs, labels);
			if (data.responseBytes !== undefined)
				await sink.responseBytes.record(data.responseBytes, labels);
			config.index = (config.index + 1) % config.every;
			if (config.index === 0 && active === config) {
				await sink.span?.addEvent("zerocost.operation", data);
				await sink.event?.(data);
			}
		} catch {
			// Never log collector errors, retry, or write to protocol streams.
		} finally {
			busy = false;
		}
	});
}

export function observeRejection(protocol: Protocol, status: number) {
	if (!canCountCall() && (!active || busy)) return;
	const outcome =
		status === 429
			? "limited"
			: status === 413
				? "oversized"
				: status === 408 || status === 504
					? "timeout"
					: status >= 500
						? "error"
						: "invalid";
	submit(protocol, "transport", outcome, { status });
}

export function observe<T>(protocol: Protocol, tool: string, fn: () => T): T {
	if (!canCountCall() && (!active || busy)) return fn();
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
