import { z } from "zod";
import { compare, subtract } from "./math.ts";
import { evaluation } from "./validation.ts";

export const scoreSchema = z.strictObject({
	status: evaluation.shape.status,
	headroom: z
		.string()
		.regex(/^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/)
		.nullable(),
	complexity: z.int().nonnegative(),
	portability: z.number().nullable(),
	id: z.string(),
});
type Score = z.infer<typeof scoreSchema>;

export function score(
	result: z.infer<typeof evaluation>,
	planIds: string[],
	portability?: number,
): Score {
	return {
		status: result.status,
		headroom:
			result.capacity === null ? null : subtract(result.capacity, result.users),
		complexity: new Set(planIds).size,
		portability: portability ?? null,
		id: planIds.join("/"),
	};
}
const priority = {
	VERIFIED_WITHIN_LIMITS: 0,
	CONDITIONAL: 1,
	UNKNOWN: 2,
	TRUNCATED: 3,
	EXCEEDS_LIMIT: 4,
	INCOMPATIBLE: 5,
} satisfies Record<Score["status"], number>;

// Keep missing evidence last within each criterion. Skipping a criterion for
// just one pair can create comparison cycles when a third score is present.
function descending<T>(a: T | null, b: T | null, cmp: (a: T, b: T) => number) {
	if (a === null) return b === null ? 0 : 1;
	if (b === null) return -1;
	return cmp(b, a);
}
export function compareScores(a: Score, b: Score): number {
	return (
		priority[a.status] - priority[b.status] ||
		descending(a.headroom, b.headroom, compare) ||
		a.complexity - b.complexity ||
		descending(a.portability, b.portability, (x, y) => x - y) ||
		(a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
	);
}
