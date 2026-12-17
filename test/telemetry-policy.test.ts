import assert from "node:assert/strict";
import test from "node:test";
import { telemetryAttributes } from "../src/telemetry-policy.ts";

const safe = {
	tool: "estimate_quota",
	protocol: "cli",
	outcome: "error",
	status: 503,
	durationMs: 10,
	responseBytes: 2048,
};
const secret = "SYNTHETIC_CANARY";
test("ZC-156 permits only a fresh immutable record of bounded primitives", () => {
	const source = { ...safe };
	const copy = telemetryAttributes(source);
	assert.deepEqual(copy, safe);
	assert.ok(Object.isFrozen(copy));
	source.tool = secret;
	assert.equal(copy?.tool, safe.tool);
	for (const override of [
		{ durationMs: NaN },
		{ durationMs: 3600001 },
		{ responseBytes: -1 },
		{ responseBytes: 1048577 },
		{ status: 600 },
		{ status: 200.1 },
		{ protocol: "other" },
		{ tool: "constructor" },
		{ outcome: "ok" },
	]) {
		assert.equal(telemetryAttributes({ ...safe, ...override }), null);
	}
});
test("ZC-156 drops sensitive failures on every protocol with no error or payload forwarded", () => {
	for (const protocol of ["cli", "stdio", "rest", "mcp"]) {
		const failure = { ...safe, protocol };
		assert.deepEqual(telemetryAttributes(failure), failure);
		for (const key of [
			"ip",
			"provider",
			"prompt",
			"scenario",
			"path",
			"code",
			"headers",
			"authorization",
			"url",
			"message",
			"stack",
			"tool",
			"protocol",
			"outcome",
			"status",
			"durationMs",
			"responseBytes",
			"unknown",
			"__proto__",
		]) {
			assert.equal(telemetryAttributes({ ...failure, [key]: secret }), null);
		}
		assert.equal(
			telemetryAttributes({ ...failure, error: new Error(secret) }),
			null,
		);
	}
});
test("ZC-156 rejects inherited, hidden, symbol and accessor metadata without reading getters", () => {
	let read = false;
	for (const value of [
		Object.create(safe),
		Object.defineProperty({ ...safe }, "secret", { value: secret }),
		{ ...safe, [Symbol(secret)]: true },
		{
			...safe,
			get tool() {
				read = true;
				return secret;
			},
		},
		new Proxy(safe, {
			ownKeys() {
				throw Error(secret);
			},
		}),
	]) {
		assert.equal(telemetryAttributes(value), null);
	}
	assert.equal(read, false);
});
