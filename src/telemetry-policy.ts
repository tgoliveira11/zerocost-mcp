// ZC-156. Pure validation only. No collector, activation, logger or destination.
import { z } from "zod";

const event = z.strictObject({
	tool: z.enum([
		"transport",
		"list_providers",
		"get_provider",
		"list_provider_plans",
		"get_catalog_coverage",
		"get_catalog_status",
		"find_free_services",
		"get_plan",
		"estimate_quota",
		"inspect_repository",
		"get_plan_changes",
		"assess_change_impact",
		"compare_architectures",
		"generate_deployment_plan",
		"design_zero_cost_stack",
		"validate_architecture",
		"estimate_free_capacity",
		"find_bottlenecks",
		"estimate_cost_threshold",
	]),
	protocol: z.enum(["cli", "stdio", "mcp", "rest"]),
	outcome: z.enum([
		"success",
		"unknown",
		"invalid",
		"unsupported",
		"truncated",
		"timeout",
		"limited",
		"oversized",
		"error",
	]),
	status: z.int().min(100).max(599).optional(),
	durationMs: z.int().min(0).max(3600000).optional(),
	responseBytes: z.int().min(0).max(1048576).optional(),
});
export const telemetryTools = Object.freeze([...event.shape.tool.options]);
export type TelemetryAttributes = z.infer<typeof event>;

// Never forward the caller's object, validation errors or unexpected fields.
export function telemetryAttributes(
	value: unknown,
): Readonly<TelemetryAttributes> | null {
	try {
		if (
			!value ||
			typeof value !== "object" ||
			Object.getPrototypeOf(value) !== Object.prototype
		)
			return null;
		const data: Record<string, string | number> = Object.create(null);
		for (const key of Reflect.ownKeys(value)) {
			if (typeof key !== "string" || !Object.hasOwn(event.shape, key))
				return null;
			const field = Object.getOwnPropertyDescriptor(value, key);
			if (!field?.enumerable || !("value" in field)) return null;
			const v = field.value;
			if (typeof v !== "number" && (typeof v !== "string" || v.length > 32))
				return null;
			data[key] = v;
		}
		const parsed = event.safeParse(data);
		return parsed.success ? Object.freeze(parsed.data) : null;
	} catch {
		return null;
	}
}
