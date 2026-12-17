import assert from "node:assert/strict";
import test from "node:test";
import {
	add,
	amount,
	compare,
	convert,
	floorRatio,
	multiply,
	subtract,
} from "../src/math.ts";

test("AT-VAL-01 decimal input rejects lossy quantities and enforces the size bound", () => {
	for (const invalid of [
		"",
		" 1",
		"01",
		"1.",
		".1",
		"1e3",
		"+1",
		"-0",
		"1\n",
		"1".repeat(41),
		1,
		NaN,
	]) {
		assert.equal(amount.safeParse(invalid).success, false);
	}
	for (const value of ["0", "0.00", "1".repeat(40)])
		assert.equal(amount.parse(value), value);
	assert.throws(() => add("0x01", "1"), /INVALID_DECIMAL/);
});

test("AT-VAL-02 exact operations preserve precision, equality and signed headroom", () => {
	assert.equal(add("0.1", "0.20"), "0.3");
	assert.equal(add("9007199254740992.999", "0.001"), "9007199254740993");
	assert.equal(multiply("1.25", "0.08"), "0.1");
	assert.equal(compare("1.00", "1"), 0);
	assert.equal(subtract("0", "0.0001"), "-0.0001");
	assert.equal(compare("-0.5", "-0.051"), -1);
	assert.equal(compare("0", "-0.01"), 1);
	assert.equal(add("-0.001", "0.001"), "0");
	assert.equal(multiply("-0.1", "-0.1"), "0.01");
});

test("AT-VAL-02 conversion respects dimensions and never rounds repeating results", () => {
	assert.equal(convert("1", "GB", "GiB"), "0.931322574615478515625");
	assert.equal(convert("1", "GiB", "GB"), "1.073741824");
	assert.equal(convert("1", "TiB", "bytes"), "1099511627776");
	assert.equal(convert("1.5", "MiB", "MB"), "1.572864");
	assert.equal(convert("0.01", "seconds", "ms"), "10");
	assert.equal(convert("0.01", "ms", "seconds"), "0.00001");
	assert.equal(convert("3", "seconds", "minutes"), "0.05");
	assert.equal(convert("0", "ms", "hours"), "0");
	assert.equal(convert("2.0", "count", "count"), "2");
	assert.throws(() => convert("1", "seconds", "minutes"), /NON_TERMINATING/);
	for (const [from, to] of [
		["CPU-ms", "ms"],
		["cpu-ms", "seconds"],
		["GB", "GB-hour"],
		["month", "hours"],
		["count", "bytes"],
		["GB", "hours"],
	])
		assert.throws(() => convert("1", from, to), /INCOMPATIBLE_UNITS/);
});

test("AT-VAL-07 floor ratios handle zero caps, fractional demand and negative capacity", () => {
	assert.equal(floorRatio("100", "2"), "50");
	assert.equal(floorRatio("0", "0.1"), "0");
	assert.equal(floorRatio("0.3", "0.1"), "3");
	assert.equal(floorRatio("0.299999999999999999", "0.1"), "2");
	assert.equal(floorRatio("-0.1", "0.03"), "-4");
	assert.equal(floorRatio("-0.1", "0.05"), "-2");
	for (const d of ["0", "-1"])
		assert.throws(() => floorRatio("10", d), /NON_POSITIVE/);
});

test("AT-QA-02 exact storage conversions round-trip and whole capacities are maximal", () => {
	for (const a of ["bytes", "MB", "MiB", "GB", "GiB", "TB", "TiB"])
		for (const b of ["bytes", "MB", "MiB", "GB", "GiB", "TB", "TiB"])
			assert.equal(convert(convert("123.456", a, b), b, a), "123.456");
	for (let n = 0; n <= 100; n++) {
		const cap = String(n);
		const units = floorRatio(cap, "0.33");
		assert.equal(units, String(Math.floor((n * 100) / 33)));
		assert.ok(compare(multiply(units, "0.33"), cap) <= 0);
		assert.ok(compare(multiply(add(units, "1"), "0.33"), cap) > 0);
	}
});
