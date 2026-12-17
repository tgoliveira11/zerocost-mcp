import workload from "../examples/workload.json" with { type: "json" };
export const examples: Record<string, Record<string, unknown>> = {
	validate_architecture: workload,
	estimate_free_capacity: workload,
	find_bottlenecks: workload,
	estimate_cost_threshold: workload,
};
