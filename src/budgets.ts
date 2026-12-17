// ZC-153 v1. Transport limits and strict per-tool schemas still apply.
export type OperationClass = "read" | "quota" | "validate" | "design";
const classes = {
	list_providers: "read",
	get_provider: "read",
	list_provider_plans: "read",
	get_catalog_coverage: "read",

	get_catalog_status: "read",
	get_plan: "read",
	find_free_services: "read",
	get_plan_changes: "read",
	estimate_quota: "quota",
	inspect_repository: "validate",
	assess_change_impact: "validate",
	validate_architecture: "validate",
	estimate_free_capacity: "validate",
	find_bottlenecks: "validate",
	estimate_cost_threshold: "validate",
	generate_deployment_plan: "validate",
	compare_architectures: "design",
	design_zero_cost_stack: "design",
} as const satisfies Record<string, OperationClass>;

export function operationClass(name: string): OperationClass {
	return Object.hasOwn(classes, name)
		? classes[name as keyof typeof classes]
		: "validate";
}
export const envelopeBytes = 65536;
export function toolBudget(name: string) {
	if (!Object.hasOwn(classes, name)) return undefined;
	const category = operationClass(name);
	return {
		category,
		inputBytes: envelopeBytes,
		outputBytes: envelopeBytes,
		maxDepth: 16,
		maxValues: 16384,
		maxWork: category === "design" ? 262144 : 135000,
	};
}

function fields(value: unknown): Record<string, unknown> {
	return typeof value === "object" && value !== null
		? (value as Record<string, unknown>)
		: {};
}
function entries(value: unknown): unknown[] {
	return Array.isArray(value) ? value : [];
}

// Charge potential evaluations before solver traversal. Count every slot pair
// conservatively, even for policies cheaper than a rolling window.
function work(name: string, raw: unknown) {
	const args = fields(raw);
	const w =
		name === "assess_change_impact" || name === "inspect_repository"
			? fields(args.workload)
			: args;
	const variants = entries(w.variants);
	const roleWeight = (roles: unknown) =>
		entries(roles).reduce<number>(
			(sum, role) => sum + 1 + entries(fields(role).usage).length,
			0,
		);
	const base = roleWeight(w.roles);
	const windows = entries(w.distributions).reduce<number>(
		(sum, d) => sum + entries(fields(d).buckets).length ** 2,
		0,
	);
	const largest = Math.max(
		base,
		...variants.map((v) => roleWeight(fields(v).roles)),
	);
	const unit = 1 + largest + windows + entries(w.edges).length;
	if (name === "design_zero_cost_stack") {
		const nodes = typeof w.maxNodes === "number" ? w.maxNodes : 256;
		return nodes * (1 + variants.length) * unit;
	}
	if (name === "compare_architectures")
		return entries(w.designs).length * (1 + variants.length) * unit;
	return name === "assess_change_impact" ? unit * 2 : unit;
}

export function withinBudget(name: string, input: unknown): boolean {
	const policy = toolBudget(name);
	if (!policy) return false;
	const { maxDepth } = policy;
	let remaining = policy.maxValues,
		characters = policy.inputBytes;
	function bounded(value: unknown, depth: number): boolean {
		if (--remaining < 0 || depth > maxDepth) return false;
		if (typeof value === "string") {
			characters -= value.length;
			return characters >= 0;
		}
		if (typeof value === "bigint") return false;
		if (value && typeof value === "object") {
			if (Array.isArray(value) && value.length > remaining) return false;
			for (const key of Object.keys(value)) {
				characters -= key.length;
				if (characters < 0 || !bounded(fields(value)[key], depth + 1))
					return false;
			}
		}
		return true;
	}
	if (!bounded(input, 0)) return false;
	const encoded = JSON.stringify(input);
	return (
		encoded !== undefined &&
		Buffer.byteLength(encoded) <= policy.inputBytes &&
		work(name, input) <= policy.maxWork
	);
}
