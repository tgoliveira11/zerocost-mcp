import { z } from "zod";

export const amount = z
	.string()
	.max(40)
	.regex(/^(0|[1-9][0-9]*)(\.[0-9]+)?$/);

// Catalog limits and signed intermediate results can exceed the input budget.
function decimal(value: string) {
	if (
		typeof value !== "string" ||
		value.length > 256 ||
		!/^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(value)
	)
		throw new RangeError("INVALID_DECIMAL");
	const [whole, fraction = ""] = value.split(".");
	return { coefficient: BigInt(whole + fraction), scale: fraction.length };
}

function format(n: bigint, scale: number) {
	if (!n) return "0";
	while (scale > 0 && n % 10n === 0n) {
		n /= 10n;
		scale--;
	}
	if (!scale) return n.toString();
	const digits = (n < 0n ? -n : n).toString().padStart(scale + 1, "0");
	return `${n < 0n ? "-" : ""}${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

function aligned(a: string, b: string) {
	const x = decimal(a);
	const y = decimal(b);
	const scale = Math.max(x.scale, y.scale);
	return {
		left: x.coefficient * 10n ** BigInt(scale - x.scale),
		right: y.coefficient * 10n ** BigInt(scale - y.scale),
		scale,
	};
}

export function add(a: string, b: string) {
	const { left, right, scale } = aligned(a, b);
	return format(left + right, scale);
}
export function subtract(a: string, b: string) {
	const { left, right, scale } = aligned(a, b);
	return format(left - right, scale);
}
export function compare(a: string, b: string) {
	const { left, right } = aligned(a, b);
	return left < right ? -1 : left > right ? 1 : 0;
}
export function multiply(a: string, b: string) {
	const x = decimal(a);
	const y = decimal(b);
	return format(x.coefficient * y.coefficient, x.scale + y.scale);
}

export function floorRatio(a: string, b: string) {
	const { left, right } = aligned(a, b);
	if (right <= 0n) throw new RangeError("NON_POSITIVE_DIVISOR");
	// BigInt division truncates towards zero.
	return (
		left / right -
		(left < 0n && left % right !== 0n ? 1n : 0n)
	).toString();
}

const storage = new Map([
	["bytes", 1n],
	["kB", 1000n],
	["KB", 1000n],
	["KiB", 1024n],
	["MB", 1000n ** 2n],
	["MiB", 1024n ** 2n],
	["GB", 1000n ** 3n],
	["GiB", 1024n ** 3n],
	["TB", 1000n ** 4n],
	["TiB", 1024n ** 4n],
]);
const elapsed = new Map([
	["ms", 1n],
	["seconds", 1000n],
	["minutes", 60000n],
	["hours", 3600000n],
]);

export function convert(value: string, from: string, to: string) {
	const { coefficient, scale } = decimal(value);
	if (from === to && from) return format(coefficient, scale);
	const factors = storage.has(from) ? storage : elapsed;
	const source = factors.get(from);
	const target = factors.get(to);
	if (!source || !target) throw new RangeError("INCOMPATIBLE_UNITS");

	// Cancel common factors. Only powers of two and five terminate in decimal.
	let n = coefficient * source;
	let d = target;
	let remainder = n < 0n ? -n : n;
	while (remainder) [d, remainder] = [remainder, d % remainder];
	n /= d;
	d = target / d;
	let places = scale;
	while (d % 2n === 0n) {
		d /= 2n;
		n *= 5n;
		places++;
	}
	while (d % 5n === 0n) {
		d /= 5n;
		n *= 2n;
		places++;
	}
	if (d !== 1n) throw new RangeError("NON_TERMINATING_CONVERSION");
	return format(n, places);
}
