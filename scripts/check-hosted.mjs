// Exercise the same compiled entry point as Vercel in a fresh isolated bundle.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const dir = execFileSync("python3", ["scripts/stage-demo.py"], {
	encoding: "utf8",
})
	.trim()
	.split("\n")
	.at(-1);
const staged = name => readFileSync(join(dir, "public", name), "utf8");
const origin = "https://zerocost.tgoliveira11.tech";
assert.equal(staged("about.html"), readFileSync("demo/public/about.html", "utf8"));
assert.equal(staged("robots.txt"), `User-agent: *\nAllow: /about$\nSitemap: ${origin}/sitemap.xml\n`);
assert.equal(staged("sitemap.xml").trim(),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${origin}/about</loc></url></urlset>`);
console.log("PASS staged public overview and single-URL sitemap");
execFileSync(process.execPath, ["scripts/check-metrics.mjs", join(dir, "api/index.js")], {
	env: {}, stdio: "inherit", timeout: 30000,
});
const { default: handler } = await import(
	pathToFileURL(join(dir, "api/index.js"))
);
const server = createServer(handler);
server.listen(0, "127.0.0.1");
await once(server, "listening");
try {
	process.env.VERCEL_URL = "127.0.0.1:" + server.address().port;
	const child = spawn(
		process.execPath,
		["scripts/verify-demo.mjs", "http://" + process.env.VERCEL_URL],
		{ stdio: "inherit", timeout: 90000 },
	);
	const [code] = await once(child, "exit");
	if (code !== 0) throw new Error("Hosted reference parity failed");
} finally {
	server.close();
	server.closeAllConnections();
}
