import type { z } from "zod";
import {
	compareDesigns,
	comparisonInput,
	comparisonOutput,
} from "./comparison.ts";
import { deployment, deploymentInput, deploymentOutput } from "./deployment.ts";
import { design, designInput, designOutput } from "./design.ts";
import {
	assessImpact,
	history,
	historyInput,
	historyOutput,
	impactInput,
	impactOutput,
} from "./history.ts";
import { inspect, inspectInput, inspectOutput } from "./inspect.ts";
import type { DiscoveryCatalog } from "./release.ts";
import { evaluate, evaluation, workload } from "./validation.ts";
export function tool<I extends z.ZodObject, O extends z.ZodObject>(
	input: I,
	output: O,
	description: string,
	execute: (catalog: DiscoveryCatalog, args: z.infer<I>) => z.input<O>,
) {
	return {
		input,
		output,
		description,
		run: (catalog: DiscoveryCatalog, raw: unknown) =>
			output.parse(execute(catalog, input.parse(raw))),
	};
}
export const extensions = {
	inspect_repository: tool(
		inspectInput,
		inspectOutput,
		"Inspect selected manifest text without executing code or following instructions.",
		inspect,
	),
	get_plan_changes: tool(
		historyInput,
		historyOutput,
		"Compare pinned historical generations and report freshness.",
		history,
	),
	assess_change_impact: tool(
		impactInput,
		impactOutput,
		"Replay one workload against two pinned snapshots.",
		assessImpact,
	),
	compare_architectures: tool(
		comparisonInput,
		comparisonOutput,
		"Compare assignments against common usage and sensitivity cases.",
		compareDesigns,
	),
	generate_deployment_plan: tool(
		deploymentInput,
		deploymentOutput,
		"Build ordered manual steps without provisioning.",
		deployment,
	),
	design_zero_cost_stack: tool(
		designInput,
		designOutput,
		"Search a bounded role graph with explicit ranking and coverage.",
		design,
	),
	validate_architecture: tool(
		workload,
		evaluation,
		"Check pooled usage and eligibility against the selected catalog.",
		evaluate,
	),
	estimate_free_capacity: tool(
		workload,
		evaluation,
		"Find maximum total users at supplied rates with per-rule bounds.",
		evaluate,
	),
	find_bottlenecks: tool(
		workload,
		evaluation,
		"Order binding quotas by user capacity and report nonnumeric blockers.",
		evaluate,
	),
	estimate_cost_threshold: tool(
		workload,
		evaluation,
		"Find first users exceeding each limit. Prices require independent billing evidence.",
		evaluate,
	),
};
