/** Explicit local CLI inputs only. Never import this module into hosted tools. */
import { createHash } from "node:crypto";
import {
	closeSync,
	constants,
	fstatSync,
	lstatSync,
	openSync,
	readSync,
	realpathSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import { safePath } from "./inspect.ts";

const fileCap = 16 * 1024;
const totalCap = 48 * 1024;
function requireSafe(value: unknown): asserts value {
	if (!value) throw new RangeError("INVALID_REPOSITORY_INPUT");
}
function selection(paths: string[]) {
	requireSafe(Array.isArray(paths) && paths.length > 0 && paths.length <= 12);
	const names = new Set<string>();
	for (const path of paths) {
		requireSafe(
			typeof path === "string" &&
				safePath(path) &&
				!path.includes("\\") &&
				!path.split("/").some((p) => !p || p === "." || p === ".."),
		);
		names.add(path.toLowerCase());
	}
	requireSafe(names.size === paths.length);
	return [...paths].sort();
}
function decode(data: Uint8Array) {
	const content = new TextDecoder("utf-8", { fatal: true }).decode(data);
	requireSafe(!content.includes("\0"));
	return content;
}
export function readLocal(root: string, paths: string[]) {
	try {
		const selected = selection(paths);
		requireSafe(root && !lstatSync(resolve(root)).isSymbolicLink());
		const base = realpathSync(resolve(root));
		requireSafe(lstatSync(base).isDirectory());
		let remaining = totalCap;
		return selected.map((path) => {
			let file = base;
			for (const part of path.split("/")) {
				file = join(file, part);
				requireSafe(!lstatSync(file).isSymbolicLink());
			}
			const before = lstatSync(file, { bigint: true });
			requireSafe(
				before.isFile() &&
					before.nlink === 1n &&
					before.size <= Math.min(fileCap, remaining),
			);
			const fd = openSync(
				file,
				constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
			);
			try {
				const opened = fstatSync(fd, { bigint: true });
				requireSafe(
					opened.dev === before.dev &&
						opened.ino === before.ino &&
						opened.size === before.size &&
						opened.nlink === 1n &&
						realpathSync(file) === file,
				);
				const bytes = Buffer.alloc(Number(before.size) + 1);
				let n = 0;
				while (n < bytes.length) {
					const count = readSync(fd, bytes, n, bytes.length - n, null);
					if (!count) break;
					n += count;
				}
				requireSafe(
					BigInt(n) === before.size &&
						fstatSync(fd, { bigint: true }).ctimeNs === before.ctimeNs,
				);
				remaining -= n;
				return { path, content: decode(bytes.subarray(0, n)) };
			} finally {
				closeSync(fd);
			}
		});
	} catch {
		throw new RangeError("INVALID_REPOSITORY_INPUT");
	}
}

const oid = z.string().regex(/^[0-9a-f]{40}$/);
const tree = z.object({
	sha: oid,
	truncated: z.literal(false),
	tree: z
		.array(
			z.object({
				path: z.string(),
				mode: z.string(),
				type: z.string(),
				sha: oid,
				size: z.int().nonnegative().optional(),
			}),
		)
		.max(4096),
});
const blob = z.object({
	sha: oid,
	size: z.int().nonnegative().max(fileCap),
	encoding: z.literal("base64"),
	content: z.string().max(24000),
});
type Transport = (url: string, init: RequestInit) => Promise<Response>;

async function json(
	response: Response,
	url: string,
	max: number,
	signal: AbortSignal,
) {
	requireSafe(
		response.status === 200 &&
			!response.redirected &&
			(!response.url || response.url === url),
	);
	requireSafe(
		/^application\/json(?:;|$)/i.test(
			response.headers.get("content-type") ?? "",
		),
	);
	requireSafe(Number(response.headers.get("content-length")) <= max);
	const reader = response.body?.getReader();
	requireSafe(reader);
	const parts: Uint8Array[] = [];
	let bytes = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			signal.throwIfAborted();
			if (done) break;
			bytes += value.length;
			requireSafe(bytes <= max && parts.length < 4096);
			parts.push(value);
		}
		return JSON.parse(decode(Buffer.concat(parts))) as unknown;
	} finally {
		void reader.cancel().catch(() => {});
	}
}

// One metadata request, one pinned commit, one bounded tree and at most twelve
// blobs. Never follow upstream URLs, fetch submodules or dereference LFS objects.
export async function readPublic(
	repo: string,
	sha: string,
	paths: string[],
	transport: Transport = fetch,
) {
	const controller = new AbortController();
	const { signal } = controller;
	const { promise: deadline, reject } = Promise.withResolvers<never>();
	const timer = setTimeout(() => {
		controller.abort();
		reject(new Error("TIMEOUT"));
	}, 15000);
	try {
		requireSafe(
			typeof repo === "string" &&
				/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}$/.test(
					repo,
				),
		);
		oid.parse(sha);
		const selected = selection(paths);
		async function get(path: string, max = 65536) {
			signal.throwIfAborted();
			const url = `https://api.github.com/repos/${repo}${path}`;
			const response = await Promise.race([
				transport(url, {
					method: "GET",
					credentials: "omit",
					redirect: "error",
					signal,
					headers: {
						Accept: "application/vnd.github+json",
						"User-Agent": "ZeroCost-MCP-local",
					},
				}),
				deadline,
			]);
			return Promise.race([json(response, url, max, signal), deadline]);
		}
		const meta = z
			.object({
				private: z.literal(false),
				visibility: z.literal("public"),
				full_name: z.string(),
			})
			.parse(await get(""));
		requireSafe(meta.full_name.toLowerCase() === repo.toLowerCase());
		const commit = z
			.object({ sha: z.literal(sha), tree: z.object({ sha: oid }) })
			.parse(await get(`/git/commits/${sha}`));
		const listing = tree.parse(
			await get(`/git/trees/${commit.tree.sha}?recursive=1`, 512 * 1024),
		);
		const index = new Map(listing.tree.map((entry) => [entry.path, entry]));
		requireSafe(
			listing.sha === commit.tree.sha && index.size === listing.tree.length,
		);
		let total = 0;
		const files = selected.map((path) => {
			const parts = path.split("/");
			for (let i = 1; i < parts.length; i++) {
				const parent = index.get(parts.slice(0, i).join("/"));
				requireSafe(parent?.mode === "040000" && parent.type === "tree");
			}
			const file = index.get(path);
			requireSafe(
				file?.type === "blob" &&
					(file.mode === "100644" || file.mode === "100755") &&
					file.size !== undefined &&
					file.size <= fileCap,
			);
			total += file.size;
			requireSafe(total <= totalCap);
			return file;
		});
		const result: { path: string; content: string }[] = [];
		for (const file of files) {
			const item = blob.parse(await get(`/git/blobs/${file.sha}`, 32768));
			const encoded = item.content.replaceAll("\n", "");
			const data = Buffer.from(encoded, "base64");
			requireSafe(
				item.sha === file.sha &&
					item.size === file.size &&
					data.length === item.size &&
					data.toString("base64") === encoded,
			);
			const hash = createHash("sha1")
				.update(`blob ${data.length}\0`)
				.update(data)
				.digest("hex");
			requireSafe(hash === file.sha);
			result.push({ path: file.path, content: decode(data) });
		}
		return result;
	} catch {
		throw new RangeError("INVALID_REPOSITORY_INPUT");
	} finally {
		clearTimeout(timer);
		controller.abort();
	}
}
