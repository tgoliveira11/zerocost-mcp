/** Offline adapter boundary. The registry contains only reserved fixture targets.
 * Production approvals are empty. No URL input, environment configuration or publishing capability. */
import { createHash } from "node:crypto";
import { z } from "zod";
import { amount } from "../src/math.ts";

const fixtureHost = "example.invalid";
const fixtureAddress = "192.0.2.1"; // TEST-NET-1, usable only by the fixture transport.
const formats = {
	json: "application/json",
	markdown: "text/markdown",
	html: "text/html",
};
type Format = keyof typeof formats;
const fixtures = new Map<string, Format>([
	["fixture-json", "json"],
	["fixture-markdown", "markdown"],
	["fixture-html", "html"],
]);
// Only source-controlled, independently reviewed DNS pins may enter this map.
const approved = new Map<
	string,
	{
		format: Format;
		host: string;
		path: string;
		ipv4: string;
		reviewDue: string;
		collectionPermitted: true;
	}
>();
const maximumBytes = 2 * 1024 * 1024;
const validators = z.strictObject({
	etag: z
		.string()
		.regex(/^(W\/)?"[A-Za-z0-9_.-]{1,128}"$/)
		.optional(),
	lastModified: z
		.string()
		.max(40)
		.refine(
			(s) => new Date(s).toUTCString() === s && Number.isFinite(Date.parse(s)),
		)
		.optional(),
});
type Validators = z.infer<typeof validators>;
export type FixtureTransport = {
	resolve: (host: string, signal: AbortSignal) => Promise<string[]>;
	request: (
		url: string,
		init: RequestInit & { address: string },
	) => Promise<{ peer: string; response: Response }>;
};

class CollectionError extends Error {}
function failure(reason: string): never {
	throw new CollectionError(reason);
}
// Only an exact, single-row quota layout is accepted. No general markup,
// interpolation, entities, dynamic content or duplicate JSON members.
function parseFact(format: Format, body: string) {
	const text = body.trim();
	let raw: string | undefined;
	if (format === "json") {
		if (!/^\{\s*"requests"\s*:\s*"[0-9.]{1,40}"\s*\}$/.test(text))
			failure("LAYOUT_DRIFT");
		raw = JSON.parse(text).requests;
	} else if (format === "markdown") {
		raw =
			/^\| Requests per day \| Limit \|\r?\n\| --- \| --- \|\r?\n\| Free \| ([0-9.]{1,40}) \|$/.exec(
				text,
			)?.[1];
	} else {
		raw =
			/^<table><tr><th>Requests per day<\/th><td>([0-9.]{1,40})<\/td><\/tr><\/table>$/.exec(
				text,
			)?.[1];
	}
	const value = amount.safeParse(raw);
	if (!value.success) failure("LAYOUT_DRIFT");
	return {
		metric: "requests",
		unit: "count",
		window: "day",
		limit: value.data,
	} as const;
}

async function read(response: Response, format: Format, signal: AbortSignal) {
	const mime = response.headers
		.get("content-type")
		?.toLowerCase()
		.replaceAll(" ", "");
	if (mime !== formats[format] && mime !== `${formats[format]};charset=utf-8`)
		failure("INVALID_TYPE");
	if ((response.headers.get("content-encoding") ?? "identity") !== "identity")
		failure("ENCODING_DENIED");
	const len = response.headers.get("content-length");
	if (len !== null && (!/^\d{1,8}$/.test(len) || Number(len) > maximumBytes))
		failure("SIZE_LIMIT");
	const reader = response.body?.getReader();
	if (!reader) failure("EMPTY");
	const cancel = () => {
		void reader.cancel().catch(() => {});
	};
	signal.addEventListener("abort", cancel, { once: true });
	const decoder = new TextDecoder("utf-8", { fatal: true });
	let text = "",
		bytes = 0,
		chunks = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			signal.throwIfAborted();
			if (done) break;
			bytes += value.byteLength;
			if (bytes > maximumBytes || ++chunks > 8192) failure("SIZE_LIMIT");
			text += decoder.decode(value, { stream: true });
		}
		text += decoder.decode();
		if (len !== null && bytes !== Number(len)) failure("SIZE_MISMATCH");
		return parseFact(format, text);
	} finally {
		signal.removeEventListener("abort", cancel);
		cancel();
	}
}

type Options = {
	now?: () => number;
	timeoutMs?: number;
	revoked?: ReadonlySet<string>;
};
// One instance owns the entire offline run. A future scheduler must persist
// attempts and retry deadlines before any real transport can be authorized.
export function createCollector(io: FixtureTransport, options: Options = {}) {
	const now = options.now ?? Date.now;
	const timeout = z
		.int()
		.min(1)
		.max(15000)
		.parse(options.timeoutMs ?? 15000);
	const counts = new Map<string, { day: string; used: number }>();
	const stopped = new Set<string>();
	let busy = false,
		retryAt = 0;
	return async function collect(id: string, cache: Validators = {}) {
		const target = approved.get(id);
		const format = target?.format ?? fixtures.get(id);
		const address = target?.ipv4 ?? fixtureAddress;
		const host = target?.host ?? fixtureHost;
		if (
			target &&
			(target.reviewDue <= new Date(now()).toISOString().slice(0, 10) ||
				!target.collectionPermitted)
		)
			failure("DENIED");
		if (!format || options.revoked?.has(id) || stopped.has(id))
			failure("DENIED");
		const parsed = validators.safeParse(cache);
		if (!parsed.success) failure("INVALID_VALIDATOR");
		const { etag, lastModified } = parsed.data;
		const url = `https://${host}/${target?.path ?? id}`;
		const time = now();
		const day = new Date(time).toISOString().slice(0, 10);
		if (busy) failure("BUSY");
		if (time < retryAt) failure("BACKOFF");
		const count = counts.get(id);
		const used = count?.day === day ? count.used : 0;
		if (used >= 2) failure("DAILY_LIMIT");
		counts.set(id, { day, used: used + 1 });
		busy = true;
		const controller = new AbortController();
		const { signal } = controller;
		const timer = setTimeout(() => controller.abort(), timeout);
		const deadline = new Promise<never>((_, reject) =>
			signal.addEventListener("abort", () => reject(new Error("TIMEOUT")), {
				once: true,
			}),
		);
		async function run(kind: Format) {
			const addresses = await io.resolve(host, signal);
			signal.throwIfAborted();
			if (addresses.length !== 1 || addresses[0] !== address)
				failure("ADDRESS_DENIED");
			if (options.revoked?.has(id)) failure("DENIED");
			const headers = new Headers({
				accept: formats[kind],
				"accept-encoding": "identity",
			});
			if (etag) headers.set("if-none-match", etag);
			if (lastModified) headers.set("if-modified-since", lastModified);
			const { peer, response: r } = await io.request(url, {
				method: "GET",
				headers,
				redirect: "error",
				credentials: "omit",
				address,
				signal,
			});
			try {
				signal.throwIfAborted();
				if (peer !== address) failure("ADDRESS_DENIED");
				if (
					r.redirected ||
					(r.url && r.url !== url) ||
					r.headers.has("location")
				)
					failure("REDIRECT_DENIED");
				if (r.status === 304) {
					if (!etag && !lastModified) failure("MISSING_VALIDATOR");
					return {
						state: "unchanged",
						id,
						checkedAt: new Date(time).toISOString(),
					} as const;
				}
				if (r.status === 401 || r.status === 403) stopped.add(id);
				if (r.status === 429 || r.status >= 500) {
					const after = r.headers.get("retry-after");
					const current = now();
					const until =
						after === null
							? current
							: /^\d+$/.test(after)
								? current + Number(after) * 1000
								: Date.parse(after);
					retryAt = Math.max(
						current + 1000 * 2 ** used,
						Number.isFinite(until) ? until : Infinity,
					);
				}
				if (r.status !== 200) failure(`HTTP_${r.status}`);
				const fact = await read(r, kind, signal);
				const next = validators.safeParse({
					etag: r.headers.get("etag") ?? undefined,
					lastModified: r.headers.get("last-modified") ?? undefined,
				});
				if (!next.success) failure("INVALID_VALIDATOR");
				return {
					state: "candidate",
					id,
					url,
					parser: `${kind}-v1`,
					observedAt: new Date(time).toISOString(),
					fact,
					digest: createHash("sha256")
						.update(JSON.stringify(fact))
						.digest("hex"),
					validators: next.data,
				} as const;
			} finally {
				if (!r.bodyUsed) void r.body?.cancel().catch(() => {});
			}
		}
		try {
			const result = await Promise.race([run(format), deadline]);
			if (options.revoked?.has(id)) failure("DENIED");
			return result;
		} catch (error) {
			if (signal.aborted) failure("TIMEOUT");
			if (error instanceof CollectionError) throw error;
			failure("TRANSPORT_ERROR");
		} finally {
			clearTimeout(timer);
			controller.abort();
			busy = false;
		}
	};
}

import { resolve4 } from "node:dns/promises";
import { get } from "node:https";
import { Readable } from "node:stream";
// The signed-off address is used for the actual connection and TLS uses the
// reviewed hostname. Neither discovery submissions nor runtime input add pins.
export function createApprovedCollector() {
	const io: FixtureTransport = {
		resolve: async (host) => {
			if (![...approved.values()].some((a) => a.host === host))
				failure("DENIED");
			return resolve4(host);
		},
		request: async (url, init) =>
			new Promise((resolve, reject) => {
				const u = new URL(url);
				const req = get(
					{
						hostname: init.address,
						servername: u.hostname,
						path: u.pathname,
						headers: {
							...Object.fromEntries(new Headers(init.headers)),
							host: u.hostname,
						},
						agent: false,
						signal: init.signal ?? undefined,
					},
					(res) => {
						const peer = res.socket.remoteAddress ?? "";
						const status = res.statusCode ?? 500;
						if (peer !== init.address) {
							res.destroy();
							reject(new Error("ADDRESS_DENIED"));
							return;
						}
						const headers = new Headers();
						for (const [k, v] of Object.entries(res.headers))
							if (typeof v === "string") headers.set(k, v);
						if (status !== 200) res.resume();
						try {
							resolve({
								peer,
								response: new Response(
									status === 200
										? (Readable.toWeb(res) as ReadableStream<Uint8Array>)
										: null,
									{ status, headers },
								),
							});
						} catch (error) {
							res.destroy();
							reject(error);
						}
					},
				);
				req.on("error", reject);
			}),
	};
	const collect = createCollector(io);
	return async (id: string, cache: Validators = {}) => {
		if (!approved.has(id)) failure("DENIED");
		return collect(id, cache);
	};
}
