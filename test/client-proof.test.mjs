import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import pkg from "../package.json" with { type: "json" };
import { proof } from "../scripts/client-proof.mjs";

test("ZC-209 actual local SDK handshakes and quota outputs match the dated matrix", {
	timeout: 20000,
}, async () => {
	const matrix = await proof();
	const guide = readFileSync(
		new URL("../docs/distribution/clients.md", import.meta.url),
		"utf8",
	);
	const sdk = pkg.devDependencies["@modelcontextprotocol/client"];
	assert.equal(pkg.dependencies["@modelcontextprotocol/server"], sdk);
	assert.equal(matrix.length, 4);
	const rows = guide
		.split("\n")
		.filter((row) => row.endsWith("| Verified locally |"));
	assert.equal(rows.length, 4);
	for (const protocol of ["2025-11-25", "2026-07-28"]) {
		for (const transport of ["Streamable HTTP", "stdio"]) {
			const item = matrix.find(
				(r) => r.protocol === protocol && r.transport === transport,
			);
			assert.ok(item);
			assert.equal(item.version, pkg.version);
			assert.equal(item.tools, 18);
			assert.equal(item.remaining, String(100 - 37));
			assert.equal(item.basis, "REFERENCE_ONLY");
			assert.equal(item.validationRequired, true);
			assert.equal(item.status, "UNKNOWN");
			assert.equal(item.unsupplied, null);
			assert.ok(
				rows.some(
					(row) =>
						row.includes(`SDK ${sdk}`) &&
						row.includes(protocol) &&
						row.includes(transport),
				),
			);
			if (transport === "stdio") assert.equal(item.throttled, undefined);
			else
				assert.deepEqual(
					[
						item.throttled,
						item.retryAfterValid,
						item.unsupported,
						item.acceptFailure,
					],
					[429, true, 400, 406],
				);
		}
	}
	assert.match(guide, /Any other combination .* Unverified/);
	assert.match(guide, /Hosted HTTPS .* Unverified/);
});
test("ZC-209 external targets and catalog overrides are rejected before connection", () => {
	for (const [args, env] of [
		[["https://canary.invalid"], {}],
		[[], { NODE_USE_ENV_PROXY: "1" }],
		[[], { NODE_OPTIONS: "--use-env-proxy" }],
		[[], { ZEROCOST_CATALOG: "references" }],
	]) {
		const command = spawnSync(
			process.execPath,
			["scripts/client-proof.mjs", ...args],
			{ encoding: "utf8", env, timeout: 5000 },
		);
		assert.equal(command.status, 1);
		assert.equal(command.stdout, "");
		assert.doesNotMatch(command.stderr, /canary|references/);
	}
});
