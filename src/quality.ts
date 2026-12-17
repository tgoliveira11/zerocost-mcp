import type { estimates } from "./estimates.ts";

type Row = ReturnType<typeof estimates>["providers"][number];
type Page = {
	providers: readonly Pick<
		Row,
		| "scenario"
		| "balance_source"
		| "remaining"
		| "missing"
		| "unsupported"
		| "disputes"
		| "reference_difference"
	>[];
};
type Attempt =
	Page | "technical_failure" | "invalid" | "unsupported" | "truncated";

function rate(numerator: number, denominator: number) {
	return {
		numerator,
		denominator,
		ratio: denominator ? numerator / denominator : null,
	};
}

// Trusted offline inputs only. One attempt per page or non-page outcome.
export function calculationQuality(
	attempts: readonly Attempt[],
	catalog?: { catalogOnly: number; total: number },
) {
	if (
		catalog &&
		(!Number.isSafeInteger(catalog.total) ||
			!Number.isSafeInteger(catalog.catalogOnly) ||
			catalog.catalogOnly < 0 ||
			catalog.catalogOnly > catalog.total)
	)
		throw new RangeError("INVALID_COVERAGE");
	const executions = {
		technical_failure: 0,
		invalid: 0,
		unsupported: 0,
		truncated: 0,
	};
	const sources = {
		catalog_estimate: 0,
		provider_meter_input: 0,
		caller_limit: 0,
	};
	let eligible = 0,
		determinate = 0,
		evidence = 0,
		expired = 0,
		temporal = 0,
		unmatched = 0;
	for (const attempt of attempts) {
		if (typeof attempt === "string") {
			executions[attempt]++;
			continue;
		}
		for (const row of attempt.providers) {
			if (row.scenario === null) continue;
			eligible++;
			if (row.remaining !== null && row.balance_source !== null) {
				determinate++;
				sources[row.balance_source]++;
				continue;
			}
			const missing = row.missing;
			if (missing.includes("expired_evidence")) expired++;
			if (missing.includes("matched_rule")) unmatched++;
			if (
				missing.some(
					(m) =>
						m === "aggregation" || m === "reset_zone" || m === "billing_cycle",
				)
			)
				temporal++;
			if (
				row.unsupported?.length ||
				row.disputes?.length ||
				missing.some((m) => m !== "billing_cycle")
			)
				evidence++;
		}
	}
	return {
		methodology: "quota-scenarios-v1",
		executions: { ...executions, attempted: attempts.length },
		technicalFailure: rate(executions.technical_failure, attempts.length),
		eligible,
		sources,
		determinate: rate(determinate, eligible),
		unknown: rate(eligible - determinate, eligible),
		evidenceGap: rate(evidence, eligible),
		expired,
		temporal,
		unmatched,
		catalogOnly: catalog ? rate(catalog.catalogOnly, catalog.total) : null,
	};
}
