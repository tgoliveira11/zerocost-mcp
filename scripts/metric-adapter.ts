import {
	configureLocalTelemetry,
	type LocalCollector,
} from "../src/telemetry.ts";
import { telemetryAttributes } from "../src/telemetry-policy.ts";
import type { exportBudget } from "./export-budget.ts";

type Labels = Readonly<Record<"tool" | "protocol" | "outcome", string>>;
type Mock = {
	automaticFields: readonly string[];
	metric: (name: string, value: number, labels: Labels) => unknown;
};
// Only an offline contract double. No platform imports or live entry point.
export function configureMetricMock(
	mock: Mock | null,
	every: number,
	ledger: Pick<ReturnType<typeof exportBudget>, "reserve">,
	approved: () => boolean,
) {
	if (!mock) {
		configureLocalTelemetry(null);
		return;
	}
	const allowed = () =>
		approved() === true &&
		Array.isArray(mock.automaticFields) &&
		mock.automaticFields.length === 0;
	const ignore = () => {};
	const collector: LocalCollector = {
		calls: { add: ignore },
		durationMs: { record: ignore },
		responseBytes: { record: ignore },
		event: async (raw, stillAllowed) => {
			const data = telemetryAttributes(raw);
			if (!data || !["mcp", "rest"].includes(data.protocol)) return;
			const { tool, outcome, protocol, durationMs, responseBytes } = data;
			const labels = Object.freeze({ tool, outcome, protocol });
			const batch: [string, number][] = [["zerocost.calls", 1]];
			if (durationMs !== undefined)
				batch.push(["zerocost.duration_ms", durationMs]);
			if (responseBytes !== undefined)
				batch.push(["zerocost.response_bytes", responseBytes]);
			if (
				!stillAllowed() ||
				ledger.reserve({
					points: batch.length,
					compute: 1,
					queryBytes: 0,
					shared: batch.length,
				}) !== true
			)
				throw Error("DENIED");
			for (const [name, value] of batch) {
				if (!stillAllowed()) throw Error("WITHDRAWN");
				const result = mock.metric(name, value, labels);
				if (result !== undefined) await result;
			}
		},
	};
	configureLocalTelemetry(collector, every, allowed);
}
