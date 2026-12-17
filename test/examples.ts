import excomparison0 from "../examples/compare.json" with { type: "json" };
import exdesign0 from "../examples/design.json" with { type: "json" };
import exhistory0 from "../examples/history.json" with { type: "json" };
import exhistory1 from "../examples/impact.json" with { type: "json" };
import exinspect0 from "../examples/inspect.json" with { type: "json" };
import excomparison1 from "../examples/workload.json" with { type: "json" };
import workload from "../examples/workload.json" with { type: "json" };
export const examples: Record<string, Record<string, unknown>> = {
	inspect_repository: exinspect0,
	get_plan_changes: exhistory0,
	assess_change_impact: exhistory1,
	compare_architectures: excomparison0,
	generate_deployment_plan: excomparison1,
	design_zero_cost_stack: exdesign0,
	validate_architecture: workload,
	estimate_free_capacity: workload,
	find_bottlenecks: workload,
	estimate_cost_threshold: workload,
};
