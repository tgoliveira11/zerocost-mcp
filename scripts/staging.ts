// Offline proposals only. No collector, serving path, or GitHub credentials.
import { createHash, randomUUID } from "node:crypto";
import {
	closeSync,
	linkSync,
	lstatSync,
	mkdirSync,
	openSync,
	readFileSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import queue from "../data/source-queue.json" with { type: "json" };
import { acquisitionMode, slug } from "../src/catalog.ts";
import { prepareRelease, verifyRelease } from "../src/release.ts";

const root = fileURLToPath(new URL("../.tmp", import.meta.url));
const label = z
	.string()
	.max(80)
	.regex(/^[a-zA-Z0-9][a-zA-Z0-9 .&+_-]*$/);
const suggestion = z.strictObject({
	name: label,
	aliases: z.array(label).max(8).default([]),
	organizationId: slug.optional(),
	capability: slug,
	origin: z.enum(["human", "registry"]),
	mode: acquisitionMode,
	trial: z.enum(["yes", "no", "unknown"]).default("unknown"),
	observedAt: z.iso.date(),
	reviewDue: z.iso.date(),
	url: z
		.string()
		.max(1024)
		.regex(/^https:\/\/[a-z0-9.-]+(?:\/[a-zA-Z0-9_.~/-]*)?$/)
		.refine((value) => {
			if (!URL.canParse(value)) return false;
			const url = new URL(value);
			return (
				url.hostname.includes(".") &&
				!url.hostname.endsWith(".") &&
				!/\.\d+$/.test(url.hostname) &&
				!/\.(local|internal|localhost)$/.test(url.hostname) &&
				(url.href === value || url.origin === value)
			);
		}),
});
const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
const host = (url: string) => new URL(url).hostname.replace(/^www\./, "");
const known = new Map<string, string>();
for (const row of queue) {
	known.set(key(row.name), row.name);
	known.set(host(row.url), row.name);
}
function directory(path: string) {
	try {
		mkdirSync(path, { mode: 0o700 });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
	}
	if (!lstatSync(path).isDirectory())
		throw new Error("UNSAFE_STAGING_DIRECTORY");
}

// Link a complete, closed file into place without replacing an existing
// version, including when two independent runs race for the same name.
function stage(workspace: string, name: string, bytes: string) {
	slug.parse(workspace);
	const dir = join(root, workspace);
	directory(root);
	directory(dir);
	const path = join(dir, name);
	const temp = join(dir, `.${randomUUID()}.partial`);
	const fd = openSync(temp, "wx", 0o600);
	try {
		try {
			writeFileSync(fd, bytes, { flush: true });
		} finally {
			closeSync(fd);
		}
		try {
			linkSync(temp, path);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
			const stat = lstatSync(path);
			if (
				!stat.isFile() ||
				stat.size !== Buffer.byteLength(bytes) ||
				readFileSync(path, "utf8") !== bytes
			)
				throw new Error("STAGING_CONFLICT");
		}
	} finally {
		unlinkSync(temp);
	}
	return path;
}

export function stageSuggestions(
	json: string,
	asOf: string,
	workspace = "monitor",
) {
	z.iso.date().parse(asOf);
	if (Buffer.byteLength(json) > 65536) throw new Error("FEED_TOO_LARGE");
	const entries = z.array(suggestion).min(1).max(50).parse(JSON.parse(json));
	const groups: { keys: Set<string>; pointers: Set<string> }[] = [];
	for (const item of entries) {
		if (item.observedAt > asOf || item.reviewDue <= asOf)
			throw new Error("INVALID_DISCOVERY_WINDOW");
		item.aliases = [...new Set(item.aliases)].sort();
		const keys = new Set([
			key(item.name),
			...item.aliases.map(key),
			host(item.url),
		]);
		if (item.organizationId) keys.add(key(item.organizationId));
		const pointers = new Set([JSON.stringify(item)]);
		// Merge connected components, including aliases bridging earlier rows.
		for (let i = groups.length - 1; i >= 0; i--) {
			const group = groups[i];
			if (![...group.keys].some((k) => keys.has(k))) continue;
			for (const k of group.keys) keys.add(k);
			for (const p of group.pointers) pointers.add(p);
			groups.splice(i, 1);
		}
		groups.push({ keys, pointers });
	}
	const proposals = groups
		.map(({ keys, pointers }) => {
			const matches = [
				...new Set([...keys].flatMap((k) => known.get(k) ?? [])),
			].sort();
			return {
				matches,
				action: matches.length ? "review_alias" : "review_new",
				pointers: [...pointers]
					.sort()
					.map((p) => suggestion.parse(JSON.parse(p))),
			};
		})
		.sort((a, b) => (a.pointers[0].name < b.pointers[0].name ? -1 : 1));
	const packet = { state: "unapproved", coverage: 0, proposals };
	const bytes = JSON.stringify(packet);
	const digest = createHash("sha256").update(bytes).digest("hex");
	const path = stage(workspace, `suggestions-${digest}.json`, bytes);
	return { path, digest, ...packet };
}

export function stageReviewedRelease(
	input: unknown,
	expectedDigest: string,
	asOf: string,
	workspace = "monitor",
) {
	z.iso.date().parse(asOf);
	const { payload, digest } = prepareRelease(input, asOf);
	verifyRelease(payload, expectedDigest, asOf);
	const path = stage(
		workspace,
		`release-${payload.version}.json`,
		JSON.stringify(payload),
	);
	return { path, digest, version: payload.version, state: "offline-preview" };
}

if (import.meta.main) {
	if (process.argv.length !== 3 || process.argv[2] !== "rehearsal") {
		console.error("Usage: node scripts/staging.ts rehearsal");
		process.exitCode = 1;
	} else {
		const day = new Date().toISOString().slice(0, 10);
		const due = new Date(Date.parse(day) + 7 * 86400000)
			.toISOString()
			.slice(0, 10);
		const result = stageSuggestions(
			JSON.stringify([
				{
					name: "Offline Fixture",
					url: "https://fixture.invalid/pricing",
					origin: "human",
					mode: "reference_only",
					capability: "storage",
					observedAt: day,
					reviewDue: due,
				},
			]),
			day,
		);
		console.log(
			JSON.stringify({
				state: result.state,
				path: result.path,
				digest: result.digest,
			}),
		);
	}
}
