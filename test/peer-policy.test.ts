import assert from "node:assert/strict";
import test from "node:test";
import { startHttp } from "../src/http.ts";

test("ZC-151 public override headers cannot reset the local peer allowance", async (t) => {
	const server = await startHttp(0, { read: 1 });
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	const addr = server.address();
	assert(addr && typeof addr === "object");
	assert.equal(addr.address, "127.0.0.1");
	const call = (peer: string) =>
		fetch(`http://127.0.0.1:${addr.port}/v1/catalog/status`, {
			headers: {
				"x-forwarded-for": peer,
				"x-disable-rate-limit": "true",
				"x-real-ip": peer,
			},
			redirect: "error",
		});
	const first = await call("192.0.2.10");
	await first.text();
	assert.equal(first.status, 200);
	const second = await call("192.0.2.11");
	assert.equal(second.status, 429);
	assert.match(
		second.headers.get("retry-after") ?? "",
		/^(?:[1-9]|[1-5][0-9]|60)$/,
	);
	assert.equal((await second.json()).error, "RATE_LIMITED");
});
