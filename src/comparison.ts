import { z } from "zod";
import { slug } from "./catalog.ts";
import { designInput, edge, integrations } from "./design.ts";
import { compare } from "./math.ts";
import { score, scoreSchema } from "./rank.ts";
import type { DiscoveryCatalog } from "./release.ts";
import {
	evaluate,
	evaluation,
	today,
	verdict,
	workload,
} from "./validation.ts";

const roles = designInput.shape.roles;
const assignment = z.strictObject({ role: slug, planId: slug });
export const comparisonInput = workload.extend({
	roles,
	edges: z.array(edge).max(40).optional(),
	designs: z
		.array(
			z.strictObject({
				id: slug,
				assignments: z.array(assignment).min(1).max(20),
				snapshot: workload.shape.snapshot,
				portability: z.int().min(0).max(100).optional(),
			}),
		)
		.min(2)
		.max(10),
	variants: z
		.array(
			z.strictObject({
				name: slug,
				users: workload.shape.users,
				roles: roles.optional(),
			}),
		)
		.max(5)
		.optional(),
	criteria: z
		.array(z.enum(["headroom", "complexity", "portability"]))
		.min(1)
		.max(3)
		.optional(),
});
export const comparisonOutput = z.strictObject({
	status: verdict,
	criteria: z.array(z.string()),
	snapshot: z.string(),
	ranked: z.array(
		z.strictObject({
			id: slug,
			score: scoreSchema,
			baseline: evaluation,
			variants: z.array(
				z.strictObject({
					name: slug,
					proof: evaluation,
					changed: z.array(z.string()),
				}),
			),
		}),
	),
});
function keys(a: string[]) {
	if (new Set(a).size !== a.length) throw new RangeError("DUPLICATE");
	return a.slice().sort().join("/");
}

const priority = [
	"VERIFIED_WITHIN_LIMITS",
	"CONDITIONAL",
	"UNKNOWN",
	"EXCEEDS_LIMIT",
	"INCOMPATIBLE",
	"TRUNCATED",
];
export function compareDesigns(
	catalog: DiscoveryCatalog,
	input: z.infer<typeof comparisonInput>,
): z.infer<typeof comparisonOutput> {
	const {
		designs,
		variants = [],
		edges = [],
		criteria = ["headroom", "complexity", "portability"],
	} = input;
	const ids = keys(input.roles.map((r) => r.id));
	keys(designs.map((d) => d.id));
	keys(["baseline", ...variants.map((v) => v.name)]);
	keys(criteria);
	const asOf = today();
	const ranked = designs.map((d) => {
		if (d.snapshot && d.snapshot !== catalog.digest)
			throw new RangeError("SNAPSHOT_NOT_FOUND");
		if (keys(d.assignments.map((a) => a.role)) !== ids)
			throw new RangeError("ASSIGNMENTS");
		const assign = new Map(d.assignments.map((a) => [a.role, a.planId]));
		const check = (users: string, measurements = input.roles) => {
			if (keys(measurements.map((x) => x.id)) !== ids)
				throw new RangeError("SCENARIO_ROLES");
			const chosen = measurements.map((r) => {
				const original = input.roles.find((b) => b.id === r.id);
				if (!original || keys(r.capabilities) !== keys(original.capabilities))
					throw new RangeError("CAPABILITIES");
				return { ...r, planId: assign.get(r.id) ?? "" };
			});
			const result = evaluate(
				catalog,
				{
					users,
					roles: chosen,
					snapshot: input.snapshot,
					needs: input.needs,
					horizonDays: input.horizonDays,
				},
				asOf,
			);
			const missing = integrations(catalog, chosen, edges);
			if (missing.length) {
				result.unknown.push(...missing);
				result.capacity = null;
				if (priority.indexOf(result.status) < 2) result.status = "UNKNOWN";
			}
			return result;
		};
		const baseline = check(input.users);
		const changes = variants.map((v) => {
			const proof = check(v.users, v.roles);
			const before = new Map(
				baseline.proofs.map((p) => [p.key, JSON.stringify(p)]),
			);
			const after = new Map(
				proof.proofs.map((p) => [p.key, JSON.stringify(p)]),
			);
			const changed = [...new Set([...before.keys(), ...after.keys()])]
				.filter((k) => before.get(k) !== after.get(k))
				.sort();
			return { name: v.name, proof, changed };
		});
		const worst = [baseline, ...changes.map((c) => c.proof)].sort(
			(a, b) => priority.indexOf(b.status) - priority.indexOf(a.status),
		)[0];
		return {
			id: d.id,
			score: score(
				{ ...baseline, status: worst.status },
				[...assign.values()].sort(),
				d.portability,
			),
			baseline,
			variants: changes,
		};
	});
	ranked.sort((a, b) => {
		const status =
			priority.indexOf(a.score.status) - priority.indexOf(b.score.status);
		if (status) return status;
		for (const k of criteria) {
			const x = a.score[k],
				y = b.score[k];
			if (x === y) continue;
			if (x === null) return 1;
			if (y === null) return -1;
			const delta =
				k === "complexity"
					? Number(x) - Number(y)
					: compare(String(y), String(x));
			if (delta) return delta;
		}
		return a.id.localeCompare(b.id);
	});
	return {
		status: ranked[0].score.status,
		snapshot: catalog.digest,
		criteria,
		ranked,
	};
}
