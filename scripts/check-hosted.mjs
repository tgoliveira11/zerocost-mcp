// Exercise the same compiled entry point as Vercel in a fresh isolated bundle.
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
