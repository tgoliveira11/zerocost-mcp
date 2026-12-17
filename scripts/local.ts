// Checkout launchers only. Never load private evidence from the distributed CLI.
import { lstatSync, readFileSync } from "node:fs";
import { useLocalCatalog } from "../src/release.ts";

const dir = new URL("../private-evidence/", import.meta.url);
const file = new URL("local-catalog.json", dir);
const pin = new URL("local-catalog.sha256", dir);
if (process.env.ZEROCOST_CATALOG !== "private") {
	process.env.ZEROCOST_CATALOG ??= "references";
} else {
	try {
		if (
			!lstatSync(new URL("../private-evidence", import.meta.url)).isDirectory()
		)
			throw new Error();
		for (const f of [file, pin]) {
			const s = lstatSync(f);
			if (!s.isFile() || s.size > 1048576 || s.nlink !== 1) throw new Error();
		}
		useLocalCatalog(readFileSync(file), readFileSync(pin, "utf8").trim());
	} catch {
		console.error(JSON.stringify({ error: "INVALID_LOCAL_CATALOG" }));
		process.exit(5);
	}
}
