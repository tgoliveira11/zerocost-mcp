import { observationCoverage } from "./tool-report.ts";

// A controlled batch of terminal HTTP responses, not tool or transport events.
export function admissionReport(rows: unknown, raw: unknown) {
	try {
		if (!Array.isArray(rows)) return null;
		const attempts = rows.length;
		const coverage = observationCoverage(raw, attempts);
		if (!coverage) return null;
		let accepted = 0,
			limited429 = 0,
			unavailable503 = 0,
			errors = 0;
		for (const row of rows) {
			if (
				!row ||
				typeof row !== "object" ||
				Object.getPrototypeOf(row) !== Object.prototype ||
				Reflect.ownKeys(row).length !== 1
			)
				return null;
			const field = Object.getOwnPropertyDescriptor(row, "status");
			if (!field?.enumerable || !("value" in field)) return null;
			const status: unknown = field.value;
			if (
				typeof status !== "number" ||
				!Number.isInteger(status) ||
				status < 200 ||
				status > 599
			)
				return null;
			if (status === 429) limited429++;
			else if (status === 503) unavailable503++;
			else if (status >= 400) errors++;
			else accepted++;
		}
		if (accepted + limited429 + unavailable503 + errors !== attempts)
			return null;
		return {
			coverage,
			attempts,
			accepted,
			limited429,
			unavailable503,
			errors,
			rejectionRatio: (limited429 + unavailable503) / attempts,
			caveat: coverage.partial
				? "Partial sample of observed attempts only"
				: "Observed attempts only",
		};
	} catch {
		return null;
	}
}
