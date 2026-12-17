import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { billingCycle, cyclePeriod, periodFor } from "./billing-cycle.ts";
import {
	activeDisputes,
	disputes,
	fieldEvidence,
	gaps,
	unsupported,
} from "./field-evidence.ts";

function readQueue() {
	const rows = z
		.array(
			z.strictObject({
				name: text,
				url: z.url({ protocol: /^https$/ }),
				mode: acquisitionMode.nullable(),
				status: text,
			}),
		)
		.min(1)
		.parse(
			JSON.parse(
				readFileSync(
					new URL("../data/source-queue.json", import.meta.url),
					"utf8",
				),
			),
		);
	if (new Set(rows.map((row) => row.name)).size !== rows.length)
		throw new Error("AMBIGUOUS_QUEUE");
	return rows;
}

import { acquisitionMode, calendarWindow, slug, text } from "./catalog.ts";
import type { DiscoveryCatalog } from "./release.ts";

const amount = z
	.string()
	.max(64)
	.regex(/^(0|[1-9][0-9]*)(\.[0-9]+)?$/);
const dimensions = {
	metric: slug,
	unit: z.string().regex(/^[A-Za-z][A-Za-z0-9-]{0,31}$/),
	window: slug,
	scope: slug,
};
const scenario = z.strictObject({
	cycle: billingCycle.optional(),
	provider: text,
	...dimensions,
	usage: amount,
	limit: amount.optional(),
	// Account meter totals already incorporate pooling, resets and aggregation.
	meter: z
		.strictObject({
			limit: amount,
			as_of: z.iso.date(),
			current_period_total: z.literal(true),
		})
		.optional(),
	plan_id: slug.optional(),
	rule_id: slug.optional(),
});
export const estimatesInput = z
	.strictObject({
		snapshot: z
			.string()
			.regex(/^[a-f0-9]{64}$/)
			.optional(),
		scenarios: z.array(scenario).max(50).optional(),
		page_size: z.int().min(1).max(50).optional(),
		cursor: z.string().max(100).optional(),
	})
	.refine(({ scenarios = [] }) => {
		return (
			new Set(scenarios.map((s) => s.provider)).size === scenarios.length &&
			scenarios.every(
				(s) =>
					Boolean(s.rule_id) === Boolean(s.plan_id) &&
					(!s.cycle || (!s.meter && Boolean(s.rule_id))) &&
					(!s.meter || Boolean(s.rule_id)) &&
					!(s.limit !== undefined && s.rule_id),
			)
		);
	}, "Use one scenario per listed provider and one limit source");
export const estimatesOutput = z.strictObject({
	next_cursor: z.string().nullable(),
	total: z.int().nonnegative(),
	queue_sha256: z.string().regex(/^[a-f0-9]{64}$/),
	providers: z.array(
		z.strictObject({
			provider: text,
			verification_url: z.url(),
			license_notice: z.string(),
			limit_origin: z.enum(["caller", "catalog", "none"]),
			mode: acquisitionMode.nullable(),
			scenario: scenario.nullable(),
			period: cyclePeriod.optional(),
			limit: amount.nullable(),
			remaining: z.string().nullable(),
			balance_source: z
				.enum(["provider_meter_input", "catalog_estimate", "caller_limit"])
				.nullable(),
			missing: z.array(
				z.enum([
					"aggregation",
					"reset_zone",
					"expired_evidence",
					"matched_rule",
					"billing_cycle",
				]),
			),

			fieldEvidence: fieldEvidence.optional(),
			disputes: disputes.optional(),
			unsupported: gaps.optional(),
			reference_difference: z.string().optional(),
			basis: z.enum(["REFERENCE_ONLY", "REVIEWED_LIMIT", "UNKNOWN"]),
			validation_required: z.literal(true),
			notice: z.string(),
		}),
	),
});

// Both operands are exact non-negative decimals in the same unit and window.
function difference(limit: string, usage: string) {
	const [a, b = ""] = limit.split(".");
	const [x, y = ""] = usage.split(".");
	const n = Math.max(b.length, y.length);
	const delta = BigInt(a + b.padEnd(n, "0")) - BigInt(x + y.padEnd(n, "0"));
	const digits = (delta < 0n ? -delta : delta).toString().padStart(n + 1, "0");
	const fraction = n ? digits.slice(-n).replace(/0+$/, "") : "";
	return (
		(delta < 0n ? "-" : "") +
		digits.slice(0, digits.length - n) +
		(fraction ? `.${fraction}` : "")
	);
}
function warning(provider: string) {
	const general =
		" Confirm provider information before use. Check payment card requirements and overage charges. A positive balance cannot guarantee zero cost.";
	switch (provider) {
		case "Fly.io":
			return (
				general +
				" Verify automatic upgrades and potential charges for the entire billing period."
			);
		case "AWS":
		case "Fastly":
		case "Microsoft Azure":
		case "Cockroach Labs":
			return `${general} Check separately metered services and automatic billing.`;
		case "Deno":
			return `${general} Check service retirement before planning a new dependency.`;
		case "DigitalOcean":
			return (
				general +
				" Compare combined team allowances with team usage. One app contribution cannot establish the team balance."
			);
		case "Supabase":
			return (
				general +
				" Check organization-wide fair use separately from project capacity."
			);
		case "Neon":
		case "Resend":
			return (
				general +
				" Check all overlapping limits before relying on this balance."
			);
		default:
			return general;
	}
}
export function estimates(
	catalog: DiscoveryCatalog,
	input: z.infer<typeof estimatesInput>,
) {
	const base = readQueue();
	const meta = new Map(base.map((q) => [q.name, q]));
	const queue =
		"reference" in catalog
			? catalog.plans.map((p) => ({
					name: p.provider,
					url: p.source.url,
					mode: meta.get(p.provider)?.mode ?? ("reference_only" as const),
					status: "reference",
				}))
			: base;
	const known = new Set(queue.map((q) => q.name));
	if (input.scenarios?.some((x) => !known.has(x.provider)))
		throw new RangeError("INVALID_INPUT");
	const hash = createHash("sha256").update(JSON.stringify(queue)).digest("hex");
	const size = input.page_size ?? 50;
	const key = createHash("sha256")
		.update(JSON.stringify([hash, catalog.digest, size, input.scenarios ?? []]))
		.digest("hex");
	const start =
		input.cursor === undefined ? 0 : Number(input.cursor.split(".")[0]);
	if (
		input.cursor !== undefined &&
		(!Number.isSafeInteger(start) ||
			start < 1 ||
			start >= queue.length ||
			start % size !== 0 ||
			input.cursor !== start + "." + key)
	)
		throw new RangeError("INVALID_INPUT");
	const end = start + size;
	const byProvider = new Map(input.scenarios?.map((s) => [s.provider, s]));
	const ordered = queue
		.filter((q) => byProvider.has(q.name))
		.concat(queue.filter((q) => !byProvider.has(q.name)));
	const providers = ordered.slice(start, end).map((q) => {
		const s = byProvider.get(q.name);
		const local = "reference" in catalog;
		const plan =
			s &&
			(local ||
				(s.rule_id &&
					!catalog.synthetic &&
					q.status === "source_approved" &&
					q.mode !== null &&
					q.mode !== "reference_only"))
				? catalog.plans.find(
						(p) => p.provider === q.name && (!s.plan_id || p.id === s.plan_id),
					)
				: undefined;
		const candidates = plan?.rules.filter(
			(r) =>
				s &&
				s.limit === undefined &&
				(!s.rule_id || r.id === s.rule_id) &&
				r.metric === s.metric &&
				r.unit === s.unit &&
				r.window === s.window &&
				r.scope === s.scope,
		);
		const rule = candidates?.length === 1 ? candidates[0] : undefined;
		const instant = Date.now();
		const now = new Date(instant).toISOString().slice(0, 10);
		if (s?.cycle && !rule) throw new RangeError("INVALID_INPUT");
		const period = rule ? periodFor(rule, s?.cycle, instant) : undefined;
		const needsCycle = rule?.resetBasis === "billing-cycle" && !period;
		const stale =
			local &&
			plan &&
			rule &&
			(plan.source.reviewDue <= now ||
				plan.source.checkedAt > now ||
				(rule.termEvidence &&
					(rule.termEvidence.checkedAt > now ||
						rule.termEvidence.reviewDue <= now)) ||
				(rule.effectiveFrom && rule.effectiveFrom > now) ||
				(rule.effectiveTo && rule.effectiveTo <= now));
		const formulaPending =
			rule && (!rule.aggregation || rule.aggregation === "pending");
		const resetUnknown =
			!period &&
			rule &&
			(rule.resetZone === "unknown" ||
				(calendarWindow(rule.window) && !rule.resetZone));
		const meter = s?.meter;
		if (
			meter &&
			(!local ||
				!rule ||
				meter.as_of !== now ||
				difference(rule.limit, meter.limit) !== "0")
		)
			throw new RangeError("METER_MISMATCH");
		const missing = [
			...(needsCycle ? ["billing_cycle" as const] : []),
			...(formulaPending ? ["aggregation" as const] : []),
			...(resetUnknown ? ["reset_zone" as const] : []),
			...(stale ? ["expired_evidence" as const] : []),
			...(s && !rule && s.limit === undefined ? ["matched_rule" as const] : []),
		];
		const absent = rule ? unsupported(rule, now) : [];
		const conflicts = rule ? activeDisputes(rule, now) : [];
		const blocked =
			conflicts.length > 0 ||
			absent.length > 0 ||
			stale ||
			(!meter && (needsCycle || formulaPending || resetUnknown));
		const limit = s?.limit ?? rule?.limit ?? null;
		const basis =
			s?.limit !== undefined || (local && rule)
				? "REFERENCE_ONLY"
				: rule
					? "REVIEWED_LIMIT"
					: "UNKNOWN";
		return {
			provider: q.name,
			...(conflicts.length ? { disputes: conflicts } : {}),
			...(rule?.fieldEvidence
				? { fieldEvidence: rule.fieldEvidence, unsupported: absent }
				: {}),
			verification_url:
				rule && plan && rule.termEvidence?.fields.includes("limit")
					? rule.termEvidence.urls[0]
					: rule && plan
						? plan.source.url
						: q.url,
			license_notice:
				local &&
				plan?.id.startsWith("index-") &&
				!(rule ?? plan.rules[0]).termEvidence?.fields.includes("limit")
					? "Index-derived estimate. Check the index license and the provider terms separately."
					: "Provider terms apply. No permission to reuse documentation is implied.",
			limit_origin:
				s?.limit !== undefined ? "caller" : rule ? "catalog" : "none",
			mode: q.mode,
			scenario: s ?? null,
			...(period ? { period } : {}),
			limit,
			...(local && rule && s
				? { reference_difference: difference(rule.limit, s.usage) }
				: {}),
			missing,
			balance_source:
				!s || limit === null || blocked
					? null
					: meter
						? "provider_meter_input"
						: rule
							? "catalog_estimate"
							: "caller_limit",
			remaining:
				s && limit !== null && !blocked ? difference(limit, s.usage) : null,
			basis,
			validation_required: true,
			notice:
				(period
					? "Conditional on caller-supplied billing cycle " +
						period.start +
						" to " +
						period.end +
						" exclusive. Confirm reset and same-period usage. "
					: needsCycle && !meter
						? "Billing cycle missing or ambiguous. Confirm the account anniversary, reset time and timezone. "
						: "") +
				(local
					? "Provider terms apply. Verify the source license before reuse. "
					: "") +
				(conflicts.length
					? `Disputed evidence for ${conflicts.map((c) => c.field).join(", ")}. Retained reference only. `
					: "") +
				(absent.length ? "Insufficient field evidence. " : "") +
				(stale ? "Source outside review period. " : "") +
				(local && rule
					? "Reference difference is arithmetic only. Confirm the source and usage. "
					: "") +
				(meter
					? "Caller reports an already aggregated provider meter for the current period. Confirm the account, limit and scope. No reset forecast. "
					: "") +
				(formulaPending && !meter
					? "Aggregation pending. No capacity conclusion. "
					: "") +
				(resetUnknown && !meter
					? "Reset time unknown. No period balance or forecast. "
					: "") +
				(basis === "REFERENCE_ONLY"
					? "Reference only. Validate the supplied limit, scope and usage with the provider."
					: basis === "UNKNOWN"
						? "Missing or unmatched input. No quota or cost conclusion."
						: "Reviewed limit. Validate the supplied usage and applicable conditions.") +
				warning(q.name),
		};
	});
	return estimatesOutput.parse({
		queue_sha256: hash,
		total: queue.length,
		next_cursor: end < queue.length ? end + "." + key : null,
		providers,
	});
}
