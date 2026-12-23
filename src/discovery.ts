import { z } from "zod";
import { envelopeBytes, withinBudget } from "./budgets.ts";
import { isRegionMarker } from "./catalog.ts";
import { estimates, estimatesInput } from "./estimates.ts";
import type { DiscoveryCatalog as Catalog } from "./release.ts";
import { extensions } from "./tools.ts";

const identifier = z
	.string()
	.max(96)
	.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const pinned = {
	snapshot: z
		.string()
		.regex(/^[a-f0-9]{64}$/)
		.optional(),
};
const list = z.strictObject({
	...pinned,
	capabilities: z.array(identifier).max(16).optional(),
	region: z
		.string()
		.max(64)
		.regex(/^[A-Za-z0-9-]+$/)
		.optional(),
	commercial: z.boolean().optional(),
	card: z.boolean().optional(),
	trial: z.boolean().optional(),
	overage: z.boolean().optional(),
	limit: z.number().int().min(1).max(50).optional(),
	cursor: z.string().min(1).max(2048).optional(),
});
export const inputs = {
	...Object.fromEntries(
		Object.entries(extensions).map(([k, v]) => [k, v.input]),
	),
	estimate_quota: estimatesInput,
	find_free_services: list,
	get_plan: z.strictObject({ ...pinned, plan_id: identifier }),
	get_catalog_status: z.strictObject(pinned),
};

export class DiscoveryError extends Error {}
function parse<T extends z.ZodType>(
	schema: T,
	input: unknown,
	catalog: Catalog,
) {
	const parsed = schema.safeParse(input);
	if (!parsed.success) throw new DiscoveryError("INVALID_INPUT");
	const { snapshot } = parsed.data as { snapshot?: string };
	if (snapshot !== undefined && snapshot !== catalog.digest)
		throw new DiscoveryError("SNAPSHOT_NOT_FOUND");
	return parsed.data;
}

function page(catalog: Catalog, query: z.infer<typeof list>) {
	const capabilities = [...new Set(query.capabilities)].sort();
	const properties = ["commercial", "card", "trial", "overage"] as const;
	const limit = query.limit ?? 10;
	const matches = catalog.plans
		.filter(
			(plan) =>
				capabilities.every((c) => plan.capabilities.includes(c)) &&
				(query.region === undefined ||
					(!isRegionMarker(query.region) &&
						plan.regions.includes(query.region))) &&
				properties.every(
					(k) =>
						query[k] === undefined || plan[k] === (query[k] ? "yes" : "no"),
				),
		)
		.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

	// Public continuation token. Reconstruct the exact canonical token instead of
	// trusting an offset or deserializing user-controlled objects.
	const cursorAt = (id: string) =>
		JSON.stringify([
			catalog.digest,
			capabilities,
			query.region,
			...properties.map((k) => query[k]),
			limit,
			id,
		]);
	const start =
		query.cursor === undefined
			? 0
			: matches.findIndex((p) => cursorAt(p.id) === query.cursor);
	if (
		start < 0 ||
		(query.cursor !== undefined && (start === 0 || start % limit !== 0))
	)
		throw new DiscoveryError("INVALID_INPUT");
	const next = matches[start + limit];
	return {
		plans: matches.slice(start, start + limit),
		next_cursor: next ? cursorAt(next.id) : null,
	};
}

function run(catalog: Catalog, name: string, input: unknown) {
	if (Object.hasOwn(extensions, name)) {
		const ext = extensions[name as keyof typeof extensions];
		if (
			input &&
			typeof input === "object" &&
			"snapshot" in input &&
			typeof input.snapshot === "string" &&
			input.snapshot !== catalog.digest
		)
			throw new DiscoveryError("SNAPSHOT_NOT_FOUND");
		try {
			return ext.run(catalog, input);
		} catch (error) {
			if (error instanceof Error && error.message === "PROVIDER_NOT_FOUND")
				throw new DiscoveryError("PROVIDER_NOT_FOUND");
			if (error instanceof z.ZodError || error instanceof RangeError)
				throw new DiscoveryError("INVALID_INPUT");
			throw error;
		}
	}
	switch (name) {
		case "estimate_quota":
			try {
				return estimates(catalog, parse(inputs.estimate_quota, input, catalog));
			} catch (error) {
				if (error instanceof RangeError)
					throw new DiscoveryError("INVALID_INPUT");
				throw error;
			}
		case "find_free_services":
			return page(catalog, parse(inputs.find_free_services, input, catalog));
		case "get_plan": {
			const { plan_id } = parse(inputs.get_plan, input, catalog);
			const plan = catalog.plans.find((p) => p.id === plan_id);
			if (!plan) throw new DiscoveryError("PLAN_NOT_FOUND");
			return { plan };
		}
		case "get_catalog_status": {
			parse(inputs.get_catalog_status, input, catalog);
			return {
				plan_count: catalog.plans.length,
				provider_count:
					catalog.synthetic || "reference" in catalog
						? new Set(catalog.plans.map((p) => p.provider)).size
						: new Set(
								catalog.plans.map((p) => p.review.decision.organizationId),
							).size,
			};
		}
		default:
			throw new DiscoveryError("UNSUPPORTED");
	}
}

export function callTool(catalog: Catalog, name: string, input: unknown) {
	if (!Object.hasOwn(inputs, name)) throw new DiscoveryError("UNSUPPORTED");
	if (!withinBudget(name, input)) throw new DiscoveryError("REQUEST_TOO_LARGE");
	const result = run(catalog, name, input);
	const report = {
		schema_version: "0.1",
		engine_version: "1.11.0-rc.2",
		catalog_version: catalog.version,
		catalog_sha256: catalog.digest,
		synthetic: catalog.synthetic,
		status: "status" in result ? result.status : ("UNKNOWN" as const),
		warnings:
			"reference" in catalog
				? [
						"Reference data. Confirm provider terms, usage, eligibility and pricing. Source licenses are separate from the code license.",
						...(catalog.plans.some(
							(p) =>
								p.source.reviewDue <= new Date().toISOString().slice(0, 10),
						)
							? ["Review overdue. Recheck dated sources."]
							: []),
					]
				: name === "estimate_quota"
					? [
							"Validate all reference inputs. Remaining quota is not a cost estimate or eligibility decision.",
						]
					: catalog.synthetic
						? [
								"Synthetic examples only. No real provider eligibility is established.",
							]
						: [
								Object.hasOwn(extensions, name)
									? "Confirm assumptions and all provider conditions before use."
									: "Discovery does not assess workload eligibility.",
							],
		result,
	};
	if (Buffer.byteLength(JSON.stringify(report)) > envelopeBytes)
		throw new DiscoveryError("RESPONSE_TOO_LARGE");
	return report;
}
