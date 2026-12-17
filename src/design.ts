import { z } from "zod";
import { slug } from "./catalog.ts";
import { compareScores, score, scoreSchema } from "./rank.ts";
import type { DiscoveryCatalog } from "./release.ts";
import {
	evaluate,
	evaluation,
	role,
	today,
	verdict,
	type Workload,
	workload,
} from "./validation.ts";
export const edge = z.strictObject({
	from: slug,
	to: slug,
	protocol: z.enum(["http", "sql", "events"]),
});
export const variants = z
	.array(z.strictObject({ name: slug, users: workload.shape.users }))
	.max(5)
	.optional();
export const designInput = workload.extend({
	roles: z
		.array(role.omit({ planId: true }))
		.min(1)
		.max(20),
	edges: z.array(edge).max(40).optional(),
	variants,
	maxNodes: z.int().min(1).max(2000).optional(),
	limit: z.int().min(1).max(20).optional(),
	portability: z
		.array(z.strictObject({ planId: slug, value: z.int().min(0).max(100) }))
		.max(100)
		.optional(),
});
export type Edge = z.infer<typeof edge>;
export function integrations(
	catalog: DiscoveryCatalog,
	roles: Workload["roles"],
	edges: Edge[],
) {
	const missing: string[] = [];
	for (const e of edges) {
		const a = roles.find((r) => r.id === e.from),
			b = roles.find((r) => r.id === e.to);
		if (!a || !b || a === b) throw new RangeError("INVALID_EDGE");
		const plans = [a, b].map((r) =>
			catalog.plans.find((p) => p.id === r.planId),
		);
		const [sender, receiver] = plans;
		if (
			!sender?.capabilities.includes(e.protocol + "-client") ||
			!receiver?.capabilities.includes(e.protocol + "-server")
		)
			missing.push([e.from, e.protocol, e.to].join(":"));
	}
	return missing.sort();
}
const candidate = z.strictObject({
	assignments: z.array(z.strictObject({ role: slug, planId: slug })),
	score: scoreSchema,
	proof: evaluation,
	variants: z.array(
		z.strictObject({
			name: slug,
			status: verdict,
			capacity: z.string().nullable(),
		}),
	),
	missingEdges: z.array(z.string()),
});
export const designOutput = z.strictObject({
	status: verdict,
	explored: z.int(),
	truncated: z.boolean(),
	complete: z.boolean(),
	candidates: z.array(candidate),
	rejected: z.array(z.string()),
	rejectedCount: z.int(),
	matched: z.int(),
});
export function design(
	catalog: DiscoveryCatalog,
	input: z.infer<typeof designInput>,
): z.infer<typeof designOutput> {
	const {
		edges = [],
		maxNodes = 256,
		limit = 5,
		variants: scenarios = [],
		portability = [],
	} = input;
	if (input.snapshot && input.snapshot !== catalog.digest)
		throw new RangeError("SNAPSHOT_NOT_FOUND");
	if (
		!/^\d+$/.test(input.users) ||
		scenarios.some((v) => v.name === "baseline" || !/^\d+$/.test(v.users)) ||
		new Set(portability.map((x) => x.planId)).size !== portability.length
	)
		throw new RangeError("INVALID_INPUT");
	const roles = [...input.roles].sort((a, b) => a.id.localeCompare(b.id));
	if (
		new Set(roles.map((r) => r.id)).size !== roles.length ||
		new Set(scenarios.map((x) => x.name)).size !== scenarios.length
	)
		throw new RangeError("DUPLICATE");
	integrations(
		catalog,
		roles.map((r) => ({ ...r, planId: "" })),
		edges,
	);
	const rejected: string[] = [];
	let rejectedCount = 0,
		explored = 0,
		truncated = false,
		matched = 0;
	const reject = (reason: string) => {
		rejectedCount++;
		if (rejected.length < 20) rejected.push(reason);
	};
	const sorted = [...catalog.plans].sort((a, b) => a.id.localeCompare(b.id));
	const options = roles.map((r) => {
		const eligible = sorted.filter((p) => {
			const ok = r.capabilities.every((c) => p.capabilities.includes(c));
			if (!ok) reject(r.id + ":" + p.id + ":capability");
			return ok;
		});
		if (eligible.length > 10) truncated = true;
		return eligible.slice(0, 10);
	});
	const results: z.infer<typeof candidate>[] = [];
	const time = today();
	const visit = (chosen: Workload["roles"]) => {
		if (chosen.length < roles.length) {
			for (const p of options[chosen.length]) {
				if (explored >= maxNodes) {
					truncated = true;
					return;
				}
				explored++;
				visit([...chosen, { ...roles[chosen.length], planId: p.id }]);
			}
			return;
		}
		const ids = chosen.map((r) => r.planId);
		const missingEdges = integrations(catalog, chosen, edges);
		const assess = (users: string) => {
			const proof = evaluate(
				catalog,
				{
					users,
					roles: chosen,
					needs: input.needs,
					horizonDays: input.horizonDays,
					snapshot: input.snapshot,
				},
				time,
			);
			if (missingEdges.length) {
				proof.unknown.push("integration-unverified");
				proof.capacity = null;
				if (!["EXCEEDS_LIMIT", "INCOMPATIBLE"].includes(proof.status))
					proof.status = "UNKNOWN";
			}
			return proof;
		};
		const proof = assess(input.users);
		const changes = scenarios.map((v) => {
			const { status, capacity } = assess(v.users);
			return { name: v.name, status, capacity };
		});
		const checks = [{ name: "baseline", status: proof.status }, ...changes];
		const failure = checks.find((v) =>
			["INCOMPATIBLE", "EXCEEDS_LIMIT"].includes(v.status),
		);
		if (failure) {
			reject(ids.join("/") + ":" + failure.name + ":" + failure.status);
			return;
		}
		const ratings = ids.map(
			(id) => portability.find((x) => x.planId === id)?.value,
		);
		const worst = checks.some((v) => v.status === "UNKNOWN")
			? "UNKNOWN"
			: checks.some((v) => v.status === "CONDITIONAL")
				? "CONDITIONAL"
				: proof.status;
		const rank = score(
			{ ...proof, status: worst },
			ids,
			ratings.every((x) => x !== undefined) ? Math.min(...ratings) : undefined,
		);
		matched++;
		results.push({
			assignments: chosen.map((r) => ({ role: r.id, planId: r.planId })),
			score: rank,
			proof,
			variants: changes,
			missingEdges,
		});
		results.sort((a, b) => compareScores(a.score, b.score));
		if (results.length > limit) results.pop();
	};
	visit([]);
	return {
		status: truncated
			? "TRUNCATED"
			: (results[0]?.score.status ?? "INCOMPATIBLE"),
		explored,
		truncated,
		complete: !truncated,
		candidates: results,
		rejected,
		rejectedCount,
		matched,
	};
}
