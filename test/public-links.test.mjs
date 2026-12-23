import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
	custom,
	endpoint,
	legacy,
	publicBase,
	selectBase,
} from "../examples/public-base.mjs";
import { render } from "../scripts/public-links.mjs";

test("ZC-233 accepts only exact reviewed origins and ignores environment input", () => {
	assert.equal(selectBase(), legacy);
	for (const base of [legacy, custom]) assert.equal(selectBase(base), base);
	for (const bad of [
		"",
		null,
		false,
		{},
		[legacy],
		" " + custom,
		custom + "/",
		custom + ":443",
		custom + ".evil",
		custom + "?v",
		custom + "#",
		custom + "@evil.invalid",
		custom.toUpperCase(),
		custom.replace("https", "http"),
	])
		assert.throws(() => selectBase(bad));
	assert.equal(selectBase(publicBase), publicBase);
	assert.equal(endpoint, publicBase + "/mcp");
});

test("ZC-235 calculator, README and remote client setup agree", () => {
	execFileSync(process.execPath, ["scripts/public-links.mjs"], {
		env: {
			VERCEL_URL: "attacker.invalid",
			PUBLIC_BASE: "https://attacker.invalid",
		},
	});
});

test("ZC-235 rollback removes every custom reference and rejects setup drift", () => {
	for (const name of ["README.md", "docs/USAGE.md", "demo/public/index.html"]) {
		const before = readFileSync(name, "utf8");
		const restored = render(name, before, legacy);
		assert(!restored.includes(custom));
		assert(restored.includes(legacy + "/mcp"));
		assert.equal(render(name, restored, publicBase), before);
		assert.throws(() =>
			render(name, before.replace(endpoint, "https://other.invalid/mcp")),
		);
	}
});

test("Only the reviewed consulting page is linked by the calculator and README", () => {
	const url =
		"https://www.tgoliveira11.tech/consulting/cloud-cost-optimization";
	for (const file of ["README.md", "demo/public/index.html"]) {
		const body = readFileSync(file, "utf8");
		assert.equal(body.split(url).length, 2);
		assert.throws(() => render(file, body.replace(url, url + "/other")));
		if (file.endsWith(".html"))
			assert.ok(
				body.includes(
					`href="${url}" target="_blank" rel="noopener noreferrer"`,
				),
			);
	}
});
