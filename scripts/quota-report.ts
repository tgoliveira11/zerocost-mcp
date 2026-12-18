import { estimatesOutput } from "../src/estimates.ts";
import { calculationQuality } from "../src/quality.ts";

// Operator-only projection. Trust comes from the caller's source selection,
// never from a request field or a successful transport status.
export function quotaReport(
	pages: readonly unknown[],
	source: "trusted" | "sampled" = "trusted",
) {
	const unavailable = (reason: string) => ({
		methodology: "quota-scenarios-v1",
		quality: null,
		reason,
		rates: null,
	});
	if (source !== "trusted") return unavailable("untrusted-or-sampled");
	if (!Array.isArray(pages) || pages.length > 256)
		return unavailable("invalid-batch");
	const validated = [];
	for (const page of pages) {
		if (!Array.isArray(page?.providers) || page.providers.length > 50)
			return unavailable("invalid-batch");
		const result = estimatesOutput.safeParse(page);
		if (!result.success) return unavailable("invalid-batch");
		validated.push(result.data);
	}
	const report = calculationQuality(validated);
	if (!report.eligible) return unavailable("no-eligible-scenarios");
	const { methodology, eligible, determinate, unknown, evidenceGap } = report;
	return {
		methodology,
		reason: null,
		quality: {
			eligible,
			determinate: determinate.numerator,
			unknown: unknown.numerator,
			evidenceGap: evidenceGap.numerator,
		},
		rates: {
			determinate: determinate.ratio,
			unknown: unknown.ratio,
			evidenceGap: evidenceGap.ratio,
		},
	};
}
