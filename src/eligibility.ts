import { z } from "zod";
import { isRegionMarker, type Plan, slug } from "./catalog.ts";

export const requirements = z.strictObject({
	region: slug
		.refine((r) => !isRegionMarker(r), "Expected a location")
		.optional(),
	commercial: z.boolean().optional(),
	allowCard: z.boolean().optional(),
	recurring: z.boolean().optional(),
	allowOverage: z.boolean().optional(),
	prerequisitesMet: z.boolean().optional(),
	fairUse: z.enum(["clear", "unknown", "restricted"]).optional(),
	trialEnds: z.iso.date().optional(),
});

type Terms = Pick<
	Plan,
	"commercial" | "trial" | "overage" | "card" | "regions" | "capabilities"
>;

// Each reason is independent. Cost calculations must never infer a charge
// from a failed prerequisite, expired trial or possible overage.
export function eligibility(
	plan: Terms,
	needs: z.infer<typeof requirements>,
	caps: string[],
	asOf: string,
) {
	const incompatible: string[] = [];
	const unknown: string[] = [];
	const conditional: string[] = [];

	for (const cap of [...new Set(caps)].sort()) {
		if (!plan.capabilities.includes(cap))
			incompatible.push(`capability:${cap}`);
	}
	if (needs.region !== undefined) {
		if (plan.regions.some(isRegionMarker) || isRegionMarker(needs.region))
			unknown.push("region");
		else if (!plan.regions.includes(needs.region)) incompatible.push("region");
	}

	if (needs.commercial !== false && plan.commercial !== "yes") {
		if (needs.commercial && plan.commercial === "no")
			incompatible.push("commercial");
		else unknown.push("commercial");
	}
	for (const [key, allowed] of [
		["card", needs.allowCard],
		["overage", needs.allowOverage],
	] as const) {
		if (plan[key] === "unknown") unknown.push(key);
		if (plan[key] === "yes") (allowed ? conditional : incompatible).push(key);
	}

	if (plan.trial === "unknown") unknown.push("trial");
	if (plan.trial === "yes") {
		if (needs.recurring !== false) incompatible.push("trial");
		// The supplied date is the first day outside the trial.
		if (!needs.trialEnds) unknown.push("trial_end");
		else if (needs.trialEnds <= asOf) incompatible.push("trial_expired");
		else if (needs.recurring === false) conditional.push("trial");
	} else if (needs.trialEnds && plan.trial === "no") {
		unknown.push("conflicting_trial_end");
	}

	if (needs.prerequisitesMet === false) incompatible.push("prerequisites");
	if (needs.fairUse === "restricted") incompatible.push("fair_use");
	if (needs.fairUse === "unknown") unknown.push("fair_use");
	return { incompatible, unknown, conditional };
}
