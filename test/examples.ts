import excomparison0 from "../examples/compare.json" with { type: "json" };
import exdesign0 from "../examples/design.json" with { type: "json" };
import excomparison1 from "../examples/workload.json" with { type: "json" };
import workload from "../examples/workload.json" with { type: "json" };
export const examples: Record<string, Record<string, unknown>> = {
	compare_architectures: excomparison0,
	generate_deployment_plan: excomparison1,
	design_zero_cost_stack: exdesign0,
	validate_architecture: workload,
	estimate_free_capacity: workload,
	find_bottlenecks: workload,
	estimate_cost_threshold: workload,
};
