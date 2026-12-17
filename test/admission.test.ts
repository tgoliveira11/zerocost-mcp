import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import test from "node:test";
import { admission, peerKey, rpcOperation } from "../src/admission.ts";

test("ZC-151 independent operation windows and bounded identity churn", () => {
	let time = 1;
	const a = admission({ design: 1 }, () => time);
	const op = rpcOperation(
		JSON.stringify({
			method: "tools/call",
			params: { name: "design_zero_cost_stack" },
		}),
	);
	assert.equal(a.tool("a", op), 0);
	assert.equal(a.tool("a", op), 60);
	assert.equal(a.tool("b", op), 0);
	assert.equal(a.tool("a", "estimate_quota"), 0);
	for (let i = 0; i < 500; i++) a.tool(String(i), op);
	assert.equal(a.size(), 60);
	time += 59999;
	assert.equal(a.tool("a", op), 1);
	time++;
	assert.equal(a.size(), 0);
	assert.equal(a.tool("a", op), 0);
	assert.throws(() => admission({ read: 0 }));
	assert.throws(() => rpcOperation("[]"));
});
test("ZC-151 peer identity ignores override headers and caller configuration", () => {
	const id = (ip: string, h: string) =>
		peerKey(
			{
				socket: { remoteAddress: ip },
				headers: { "x-forwarded-for": h, "x-disable-rate-limit": "true" },
			} as unknown as IncomingMessage,
			Buffer.alloc(32),
		);
	assert.equal(id("127.0.0.1", "a"), id("127.0.0.1", "b"));
	assert.notEqual(id("127.0.0.1", "a"), id("127.0.0.2", "a"));
	assert.equal(id("", "a"), id("", "b"));
});
