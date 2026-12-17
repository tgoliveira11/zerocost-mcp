import { createHash } from "node:crypto";
import { z } from "zod";
import { slug, text } from "./catalog.ts";
import { type ProviderSummary, providerIndex } from "./providers.ts";
import { type DiscoveryCatalog, outputPlan } from "./release.ts";
import { snapshot } from "./validation.ts";

const token = z.string().regex(/^[1-9][0-9]{0,8}\.[a-f0-9]{64}$/);
const page = {
	snapshot,
	limit: z.int().min(1).max(50).optional(),
	cursor: token.optional(),
};
export const listProvidersInput = z.strictObject({
	...page,
	search: z
		.string()
		.min(1)
		.max(80)
		.regex(/^[^\p{Cc}]+$/u)
		.refine((s) => s.trim() === s)
		.optional(),
	category: slug.optional(),
});
export const getProviderInput = z.strictObject({ provider_id: slug, snapshot });
export const providerPlansInput = z.strictObject({
	...page,
	provider_id: slug,
});

const status = z.literal("UNKNOWN");
const provider = z.strictObject({
	provider_id: slug,
	name: text,
	plan_count: z.int().positive(),
	categories: z.array(slug).max(50),
	plan_ids: z.array(slug).max(10),
	source_urls: z.array(z.url({ protocol: /^https$/ })).max(5),
	details_truncated: z.boolean(),
});
export const listProvidersOutput = z.strictObject({
	status,
	providers: z.array(provider).max(50),
	next_cursor: token.nullable(),
});
export const getProviderOutput = z.strictObject({ status, provider });
export const providerPlansOutput = z.strictObject({
	status,
	plans: z.array(outputPlan).max(50),
	next_cursor: token.nullable(),
});

function preview(row: ProviderSummary) {
	return {
		provider_id: row.provider_id,
		name: row.name,
		plan_count: row.plan_count,
		categories: row.categories.slice(0, 50),
		plan_ids: row.plan_ids.slice(0, 10),
		source_urls: row.source_urls.slice(0, 5),
		details_truncated:
			row.plan_ids.length > 10 ||
			row.categories.length > 50 ||
			row.source_urls.length > 5,
	};
}
function index(catalog: DiscoveryCatalog, pin?: string) {
	if (pin !== undefined && pin !== catalog.digest)
		throw new Error("SNAPSHOT_NOT_FOUND");
	return providerIndex(catalog);
}
function find(
	catalog: DiscoveryCatalog,
	args: z.infer<typeof getProviderInput>,
) {
	const row = index(catalog, args.snapshot).find(
		(r) => r.provider_id === args.provider_id,
	);
	if (!row) throw new Error("PROVIDER_NOT_FOUND");
	return row;
}
// Public continuation check only. Never embed user search terms in a cursor.
function paginate<T>(
	rows: T[],
	ids: string[],
	digest: string,
	filters: (string | undefined)[],
	{ limit = 10, cursor }: { limit?: number; cursor?: string },
) {
	const stamp = createHash("sha256")
		.update(JSON.stringify([digest, filters, limit, ids]))
		.digest("hex");
	const at = (n: number) => [n, stamp].join(".");
	const start = cursor === undefined ? 0 : Number(cursor.split(".")[0]);
	if (
		cursor !== undefined &&
		(!Number.isSafeInteger(start) ||
			start <= 0 ||
			start >= rows.length ||
			start % limit !== 0 ||
			cursor !== at(start))
	)
		throw new RangeError("INVALID_INPUT");
	const end = start + limit;
	return {
		items: rows.slice(start, end),
		next_cursor: end < rows.length ? at(end) : null,
	};
}
export function listProviders(
	catalog: DiscoveryCatalog,
	args: z.infer<typeof listProvidersInput>,
) {
	const term = args.search?.toLowerCase();
	const rows = index(catalog, args.snapshot).filter(
		(r) =>
			(term === undefined ||
				r.provider_id.includes(term) ||
				r.name.toLowerCase().includes(term)) &&
			(args.category === undefined || r.categories.includes(args.category)),
	);
	const result = paginate(
		rows,
		rows.map((r) => r.provider_id),
		catalog.digest,
		["providers", args.search, args.category],
		args,
	);
	return {
		status: "UNKNOWN" as const,
		providers: result.items.map(preview),
		next_cursor: result.next_cursor,
	};
}
export function getProvider(
	catalog: DiscoveryCatalog,
	args: z.infer<typeof getProviderInput>,
) {
	return { status: "UNKNOWN" as const, provider: preview(find(catalog, args)) };
}
export function providerPlans(
	catalog: DiscoveryCatalog,
	args: z.infer<typeof providerPlansInput>,
) {
	const row = find(catalog, args);
	const result = paginate(
		row.plan_ids,
		row.plan_ids,
		catalog.digest,
		["plans", args.provider_id],
		args,
	);
	const lookup = new Map(catalog.plans.map((p) => [p.id, p] as const));
	const plans = result.items.map((id) => {
		const plan = lookup.get(id);
		if (!plan) throw new Error("UNMAPPED_PROVIDER");
		return plan;
	});
	return { status: "UNKNOWN" as const, plans, next_cursor: result.next_cursor };
}
