import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { loadCatalog } from "../src/catalog.ts";
import { callTool, inputs } from "../src/discovery.ts";
import { examples } from "./examples.ts";

const cli = (name: string, json: string) =>
	spawnSync(process.execPath, ["src/cli.ts", name, json], {
		encoding: "utf8",
		timeout: 5000,
	});

test("AT-CAT-07 CLI rejects malformed input without echoing it", () => {
	for (const json of ["private", "null", "[]", '{"key":"private"}']) {
		const run = cli("get_catalog_status", json);
		assert.equal(run.status, 4);
		assert.equal(run.stdout, "");
		assert.deepEqual(JSON.parse(run.stderr), { error: "INVALID_INPUT" });
	}
});

test("AT-CAT-07 discovery pages stay pinned to snapshot and filters", () => {
	const original = loadCatalog();
	const sample = original.plans.find((p) => p.id === "synthetic-api");
	assert.ok(sample);
	const catalog = {
		...original,
		plans: ["z", "a", "b"].map((id) => ({ ...sample, id })),
	};
	const find = (input: unknown) => {
		const { result } = callTool(catalog, "find_free_services", input);
		assert.ok("plans" in result);
		return result;
	};
	const query = { limit: 2, capabilities: ["api"], region: "global" };
	const first = find(query);
	assert.deepEqual(
		first.plans.map((p) => p.id),
		["a", "b"],
	);
	const cursor = first.next_cursor;
	assert.ok(cursor);
	const second = find({ ...query, cursor });
	assert.deepEqual(
		second.plans.map((p) => p.id),
		["z"],
	);
	assert.equal(second.next_cursor, null);
	for (const mismatch of [
		{ limit: 1 },
		{ region: "eu" },
		{ cursor: `${cursor}x` },
		{ capabilities: [] },
	]) {
		assert.throws(
			() => find({ ...query, cursor, ...mismatch }),
			/INVALID_INPUT/,
		);
	}
	for (const commercial of [true, false])
		assert.deepEqual(find({ commercial }).plans, []);
	assert.throws(
		() =>
			callTool({ ...catalog, digest: "0".repeat(64) }, "find_free_services", {
				...query,
				cursor,
			}),
		/INVALID_INPUT/,
	);
	assert.throws(() => find({ snapshot: "0".repeat(64) }), /SNAPSHOT_NOT_FOUND/);
});

for (const mode of ["legacy", { pin: "2026-07-28" }] as const)
	test(`AT-CAT-07 SDK client matches CLI over stdio ${JSON.stringify(mode)}`, {
		timeout: 20000,
	}, async () => {
		const client = new Client(
			{ name: "local-test", version: "1.0.0" },
			{ versionNegotiation: { mode } },
		);
		try {
			await client.connect(
				new StdioClientTransport({
					command: process.execPath,
					args: ["src/mcp.ts"],
				}),
			);
			const { tools } = await client.listTools();
			assert.deepEqual(
				tools.map((t) => t.name).sort(),
				Object.keys(inputs).sort(),
			);
			for (const { name, outputSchema } of tools) {
				assert.ok(outputSchema);
				const args =
					name === "get_provider" || name === "list_provider_plans"
						? { provider_id: "synthetic-api" }
						: name === "get_plan"
							? { plan_id: "synthetic-api" }
							: name === "estimate_quota"
								? {
										scenarios: [
											{
												provider: "Render",
												metric: "requests",
												unit: "count",
												scope: "account",
												window: "day",
												usage: "1",
												limit: "2",
											},
										],
									}
								: (examples[name] ?? {});
				const rpc = await client.callTool({ name, arguments: args });
				assert.ok(!rpc.isError, JSON.stringify(rpc.content));
				const run = cli(name, JSON.stringify(args));
				assert.equal(run.status, 0, run.stderr);
				assert.deepEqual(rpc.structuredContent, JSON.parse(run.stdout));
			}
			const bad = await client.callTool({
				name: "inspect_repository",
				arguments: {
					files: [
						{ path: "package.json", content: "{}", CANARY_SENTINEL: true },
					],
				},
			});
			assert.equal(bad.isError, true);
			assert.doesNotMatch(JSON.stringify(bad), /CANARY_SENTINEL/);
			const absent = await client.callTool({
				name: "get_plan",
				arguments: { plan_id: "missing" },
			});
			assert.equal(absent.isError, true);
		} finally {
			await client.close();
		}
	});

test("AT-CAT-07 oversized stdio frames close without echo, with or without newline", () => {
	for (const suffix of ["", "\n"]) {
		const frame = JSON.stringify({
			jsonrpc: "2.0",
			method: "tools/list",
			id: 1,
			params: { canary: "x".repeat(68000) },
		});
		const result = spawnSync(process.execPath, ["src/mcp.ts"], {
			encoding: "utf8",
			timeout: 5000,
			input: frame + suffix,
		});
		assert.equal(result.status, 0);
		assert.equal(result.stdout, "");
		assert.equal(result.stderr, "");
	}
});
test("AT-CAT-07 large result rejected before transport", () => {
	const catalog = loadCatalog();
	const p = catalog.plans[0];
	p.rules = Array.from({ length: 100 }, (_, i) => ({
		...p.rules[0],
		id: `test-${i}`,
		condition: `test-${i}-${"×".repeat(490)}`,
	}));
	assert.throws(
		() => callTool(catalog, "get_plan", { plan_id: p.id }),
		/RESPONSE_TOO_LARGE/,
	);
});
