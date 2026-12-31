// Only reviewed public URLs belong in these three consumer-facing surfaces.
import { readFileSync, writeFileSync } from "node:fs";
import {
	custom,
	legacy,
	publicBase,
	selectBase,
} from "../examples/public-base.mjs";

const paths = {
	"README.md": ["/about", "/", "/openapi.json", "/mcp", "/v1/catalog/status"],
	"docs/USAGE.md": [
		"/",
		"/openapi.json",
		"/providers",
		"/status",
		"/mcp",
		"",
		"/mcp",
		"/mcp",
		"/v1/quota",
	],
	"demo/public/index.html": ["/mcp"],
};
const other = new Set([
	"https://www.tgoliveira11.tech/consulting/cloud-cost-optimization",
	"https://registry.modelcontextprotocol.io/?q=io.github.tgoliveira11%2Fzerocost-mcp",
	"https://glama.ai/mcp/servers/tgoliveira11/zerocost-mcp",
	"http://127.0.0.1:8787",
	"http://127.0.0.1:8787/mcp",
	"https://github.com/tgoliveira11/zerocost-mcp",
	"https://github.com/tgoliveira11/zerocost-mcp/blob/main/docs/engineering/ZC-254.md",
	"https://tgoliveira11.atlassian.net/browse/ZC-138",
]);
const fallback =
	"**Manual fallback** · Existing clients can use `" +
	legacy +
	"/mcp`. To switch, open a new session at this URL. Never replay a failed call automatically.";
const rollback =
	"**Legacy endpoint** · Use only the address above until the custom domain is verified again.";

export function render(name, before, input = publicBase) {
	const base = selectBase(input);
	let index = 0;
	let notices = 0;
	const result = before
		.split("\n")
		.map((line) => {
			if (line === fallback || line === rollback) {
				notices++;
				return base === legacy ? rollback : fallback;
			}
			return line.replace(/https?:\/\/[^\s)"'`>]+/gi, (url) => {
				if (other.has(url)) return url;
				const path = paths[name][index++];
				if (
					path === undefined ||
					(url !== custom + path && url !== legacy + path)
				)
					throw new Error("Unexpected public link in " + name);
				return base + path;
			});
		})
		.join("\n");
	const html = name.endsWith(".html");
	if (index !== paths[name].length || notices !== (html ? 0 : 1))
		throw new Error("Missing or extra endpoint in " + name);
	if (
		html &&
		(!result.includes('id="url" value="' + base + '/mcp"') ||
			result.includes("location.origin"))
	)
		throw new Error("Check the calculator endpoint");
	return result;
}

if (import.meta.main) {
	const write = process.argv[2] === "--write";
	if (process.argv.length !== (write ? 3 : 2))
		throw new Error("Expected no arguments or --write");
	const updates = new Map();
	for (const name of Object.keys(paths)) {
		const file = new URL("../" + name, import.meta.url);
		const before = readFileSync(file, "utf8");
		const after = render(name, before);
		if (before !== after) updates.set(file, after);
	}
	if (updates.size && !write)
		throw new Error("Run node scripts/public-links.mjs --write");
	for (const [file, text] of updates) writeFileSync(file, text);
}
