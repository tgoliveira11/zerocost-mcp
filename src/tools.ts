import type { z } from "zod";
import { design, designInput, designOutput } from "./design.ts";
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
