import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const html = readFileSync("demo/public/status.html", "utf8");
const script = html.split("<script>")[1].split("</script>")[0];
const now = "2026-12-17T12:00:00.000Z";

function render(mode = "ok", notice: unknown = null) {
	const nodes: Record<
		string,
		{
			textContent?: string;
			addEventListener: (event: string, fn: () => Promise<void>) => void;
		}
	> = {};
	const paths: string[] = [];
	let click!: () => Promise<void>;
	let expire!: () => void;
	runInNewContext(
		script.replace(
			"const notice = null;",
			`const notice = ${JSON.stringify(notice)};`,
		),
		{
			document: {
				getElementById: (id: string) =>
					(nodes[id] ??= {
						addEventListener: (_, fn) => {
							click = fn;
						},
					}),
			},
			Date: class extends Date {
				constructor() {
					super(now);
				}
				static now() {
					return Date.parse(now);
				}
			},
			AbortSignal,
			setTimeout: (fn: () => void) => {
				expire = fn;
			},
			clearTimeout: () => {},
			fetch: async (path: string, opts: RequestInit) => {
				paths.push(path);
				assert.equal(opts.credentials, "omit");
				assert.equal(opts.redirect, "error");
				if (mode === "fail") throw Error("SECRET");
				if (mode === "limit")
					return Response.json(
						{ error: "RESOURCE_LIMIT_USE_OFFLINE_CLI" },
						{ status: 503 },
					);
				if (path === "/readyz") return Response.json({ ok: true });
				if (path === "/mcp")
					return new Response(
						'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"serverInfo":{"name":"zerocost-mcp"},"protocolVersion":"2025-11-25"}}\n\n',
						{ headers: { "content-type": "text/event-stream" } },
					);
				return Response.json({
					synthetic: false,
					result: {
						as_of: mode === "old" ? "2026-12-16" : "2026-12-17",
						rule_count: 10,
						methodology: "account-anchor-v1",
						indicators: { expired: mode === "stale" ? 1 : 0 },
					},
				});
			},
		},
	);
	return {
		paths,
		read: (key: string) => nodes[key].textContent,
		click,
		expire: () => expire(),
	};
}
test("ZC-167 explicit bounded status observations expire without polling", async () => {
	const page = render();
	assert.deepEqual(page.paths, []);
	await page.click();
	assert.deepEqual(page.paths, ["/mcp", "/v1/catalog/coverage", "/readyz"]);
	for (const id of ["mcp", "ready", "rest"])
		assert.equal(page.read(id), "Operational");
	assert.equal(page.read("fresh"), "No expired rules");
	assert.ok(page.read("stamp")?.includes(now));
	page.expire();
	for (const id of ["mcp", "ready", "rest", "fresh"])
		assert.equal(page.read(id), "Unknown");
	assert.equal(page.paths.length, 3);
});
test("ZC-167 failed, restricted and stale observations stay explicit", async () => {
	for (const [mode, key, state] of [
		["fail", "rest", "Unknown"],
		["limit", "mcp", "Restricted"],
		["old", "fresh", "Unknown"],
		["stale", "fresh", "Degraded · expired rules"],
	]) {
		const page = render(mode);
		await page.click();
		assert.equal(page.read(key), state);
	}
});
test("ZC-167 manual incident text is finite and time bounded", () => {
	const n = {
		state: "Restricted",
		start: "2026-12-17T11:00:00Z",
		end: "2026-12-17T13:00:00Z",
		message: "SECRET",
	};
	const page = render("ok", n);
	assert.ok(page.read("notice")?.includes("Only discovery"));
	assert.ok(!page.read("notice")?.includes("SECRET"));
	for (const patch of [
		{ state: "SECRET" },
		{ end: now },
		{ end: "2027-01-01" },
	])
		assert.equal(
			render("ok", { ...n, ...patch }).read("notice"),
			"No current incident information.",
		);
});
