import { createHash } from "node:crypto";
// Weak comparison is intentional for equivalent encoded representations.
export function validator(
	path: string,
	params: URLSearchParams,
	report: unknown,
) {
	const keys = [...new Set(params.keys())].sort();
	const canonical = keys.map((k) => [k, [...new Set(params.getAll(k))].sort()]);
	const fingerprint = JSON.stringify([path, canonical, report]);
	return 'W/"' + createHash("sha256").update(fingerprint).digest("hex") + '"';
}
export function matches(header: string | undefined, tag: string) {
	if (!header || header.length > 4096) return false;
	if (header.trim() === "*") return true;
	// Accept only complete, well-formed entity tag lists. Quoted commas stay opaque.
	const entry = /[ \t]*(?:W\/)?"([!#-~\x80-\xff]*)"[ \t]*(,|$)/y;
	let hit = false;
	while (entry.lastIndex < header.length) {
		const m = entry.exec(header);
		if (!m) return false;
		if (m[1] === tag.slice(3, -1)) hit = true;
		if (entry.lastIndex === header.length) return hit && !m[2];
	}
	return false;
}
