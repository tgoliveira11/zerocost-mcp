import { z } from "zod";
import { slug } from "./catalog.ts";
import { edge, integrations } from "./design.ts";
import type { DiscoveryCatalog } from "./release.ts";
import { evaluate, evaluation, verdict, workload } from "./validation.ts";

export const deploymentInput = workload.extend({
	edges: z.array(edge).max(40).optional(),
});
const step = z.strictObject({
	role: slug,
	planId: slug,
	dependsOn: z.array(slug),
	source: z.url({ protocol: /^https$/ }).nullable(),
	configuration: z.string(),
	validation: z.string(),
});
export const deploymentOutput = z.strictObject({
	status: verdict,
	proof: evaluation,
	snapshot: z.string(),
	manualOnly: z.literal(true),
	edges: z.array(edge),
	missingEdges: z.array(z.string()),
	steps: z.array(step),
	prerequisites: z.array(z.string()),
	migration: z.string(),
	rollback: z.array(z.string()),
});
export function deployment(
	catalog: DiscoveryCatalog,
	input: z.infer<typeof deploymentInput>,
): z.infer<typeof deploymentOutput> {
	// Recompute from the trusted catalog and server clock, never from a prior report.
	const proof = evaluate(catalog, input);
	const edges = [...(input.edges ?? [])].sort(
		(a, b) =>
			a.from.localeCompare(b.from) ||
			a.to.localeCompare(b.to) ||
			a.protocol.localeCompare(b.protocol),
	);
	// Deployment edges point from prerequisites to consumers. Protocol checks
	// expect the client first, followed by the service it consumes.
	const missingEdges = edges
		.filter(
			(e) =>
				integrations(catalog, input.roles, [
					{ from: e.to, to: e.from, protocol: e.protocol },
				]).length > 0,
		)
		.map((e) => [e.from, e.protocol, e.to].join(":"));
	if (
		new Set(edges.map((e) => [e.from, e.protocol, e.to].join(":"))).size !==
		edges.length
	)
		throw new RangeError("INVALID_EDGE");
	if (missingEdges.length) proof.unknown.push("integration-unverified");
	if (input.needs?.prerequisitesMet === undefined)
		proof.unknown.push("prerequisites-unconfirmed");
	if (proof.unknown.length) {
		proof.capacity = null;
		if (proof.status !== "INCOMPATIBLE" && proof.status !== "EXCEEDS_LIMIT")
			proof.status = "UNKNOWN";
	}
	const remaining = [...input.roles].sort((a, b) => a.id.localeCompare(b.id));
	const completed = new Set<string>();
	const steps: z.infer<typeof step>[] = [];
	while (remaining.length) {
		const i = remaining.findIndex((r) =>
			edges.every((e) => e.to !== r.id || completed.has(e.from)),
		);
		if (i === -1) throw new RangeError("DEPENDENCY_CYCLE");
		const [r] = remaining.splice(i, 1);
		const plan = catalog.plans.find((p) => p.id === r.planId);
		const dependsOn = [
			...new Set(edges.filter((e) => e.to === r.id).map((e) => e.from)),
		];
		steps.push({
			role: r.id,
			planId: r.planId,
			dependsOn,
			source: catalog.synthetic ? null : (plan?.source.url ?? null),
			configuration:
				"Review plan limits, region, account pools and billing controls in the provider console. Map only approved dependency endpoints.",
			validation:
				"Verify service health, dependency access and metered usage before enabling any consumer.",
		});
		completed.add(r.id);
	}
	return {
		status: proof.status,
		proof,
		snapshot: catalog.digest,
		manualOnly: true,
		edges,
		missingEdges,
		steps,
		prerequisites: [
			"Obtain human approval and verify current provider eligibility and spending controls before any change.",
			"Stop if evidence is synthetic, missing, expired, conditional or outside the requested limits. Confirm every integration.",
			"Preserve the existing configuration and test backup restoration before migration.",
		],
		migration:
			"Rehearse with isolated test data. Compare integrity and health before switching traffic. Retain the previous working route.",
		rollback: steps
			.slice()
			.reverse()
			.map(
				(s) =>
					s.role +
					": Restore the previous configuration and routing. Verify health and data integrity before proceeding.",
			),
	};
}
