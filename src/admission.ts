import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";
import { operationClass } from "./budgets.ts";

export function peerKey(req: Pick<IncomingMessage, "socket">, secret: Buffer) {
	return createHmac("sha256", secret)
		.update(req.socket.remoteAddress || "unknown")
		.digest("hex");
}
// Only after operator verification of direct Vercel ingress. Matching headers
// check consistency, not authenticity. A generic listener must use peerKey.
export function platformPeerKey(
	req: Pick<IncomingMessage, "headersDistinct">,
	secret: Buffer,
) {
	const fields = req.headersDistinct;
	if (!fields) return null;
	const primary = fields["x-forwarded-for"];
	const mirror = fields["x-vercel-forwarded-for"];
	const value = primary?.[0];
	if (
		!value ||
		primary?.length !== 1 ||
		mirror?.length !== 1 ||
		mirror[0] !== value ||
		value.includes("%") ||
		!isIP(value)
	)
		return null;
	// Normalize IPv6 compression and IPv4-mapped IPv6 to the same bucket.
	const v6 = isIP(value) === 4 ? `::ffff:${value}` : value;
	const canonical = new URL(`http://[${v6}]/`).hostname;
	return createHmac("sha256", secret).update(canonical).digest("hex");
}
export const instanceSecret = () => randomBytes(32);
const defaults = { read: 60, quota: 30, validate: 20, design: 10 };
type Class = keyof typeof defaults;
export function admission(
	limits: Partial<typeof defaults> = {},
	clock = () => performance.now(),
) {
	const caps = { ...defaults, ...limits };
	for (const cap of Object.values(caps))
		if (!Number.isInteger(cap) || cap < 1 || cap > 60)
			throw new Error("INVALID_ALLOWANCE");
	let until = 0,
		total = 0;
	const buckets = new Map<string, Record<Class, number>>();
	function tick() {
		const now = clock();
		if (now >= until) {
			until = now + 60000;
			total = 0;
			buckets.clear();
		}
		return Math.max(1, Math.ceil((until - now) / 1000));
	}
	return {
		request() {
			const retry = tick();
			if (total >= 60) return retry;
			total++;
			return 0;
		},
		tool(key: string, name: string) {
			const retry = tick();
			const kind = operationClass(name);
			let bucket = buckets.get(key);
			if (!bucket) {
				if (buckets.size >= 60) return retry;
				bucket = { read: 0, quota: 0, validate: 0, design: 0 };
				buckets.set(key, bucket);
			}
			if (bucket[kind] >= caps[kind]) return retry;
			bucket[kind]++;
			return 0;
		},
		size() {
			tick();
			return buckets.size;
		},
	};
}
export function rpcOperation(body: string): string {
	const rpc = JSON.parse(body);
	if (Array.isArray(rpc)) throw new SyntaxError();
	return rpc?.method === "tools/call" && typeof rpc?.params?.name === "string"
		? rpc.params.name
		: "get_catalog_status";
}

// One bounded, in-memory observation. This code never authorizes a request.
export function peerWitness(setting: string | undefined, clock = Date.now) {
	const config = /^(\d{13}):([a-f0-9]{64})$/.exec(setting ?? "");
	let seen:
		| { peer: string; at: number; until: number; crossed: boolean }
		| undefined;
	let used = false;
	return (
		key: string,
		name: string,
		retry: number,
		field: string | undefined,
	) => {
		if (!config || !field || name !== "design_zero_cost_stack") return false;
		const now = clock();
		const deadline = Number(config[1]);
		if (
			seen &&
			(now >= seen.until || now >= deadline || now >= seen.at + 12000)
		)
			seen = undefined;
		if (now >= deadline || deadline - now > 3600000) return false;
		const parts =
			/^(\d{13}):(ready|open|close|check)(?::([a-f0-9]{64}))?$/.exec(field);
		if (!parts) return false;
		const at = Number(parts[1]);
		const action = parts[2];
		if (at + 12000 > deadline) return false;
		if (action === "check") {
			if (
				!seen ||
				seen.at !== at ||
				seen.crossed ||
				now < at - 1000 ||
				now > at + 5000 ||
				key === seen.peer ||
				retry !== 0 ||
				parts[3]
			)
				return false;
			seen.crossed = true;
			return true;
		}
		if (!parts[3]) return false;
		const expected = createHmac("sha256", config[2])
			.update(`${action}|${at}|${process.env.VERCEL_GIT_COMMIT_SHA}`)
			.digest();
		if (!timingSafeEqual(expected, Buffer.from(parts[3], "hex"))) return false;
		if (action === "ready")
			return !used && !retry && at - now > 0 && at - now <= 35000;
		if (!retry) return false;
		if (action === "open") {
			if (
				used ||
				now >= at ||
				at - now > 35000 ||
				now + (retry - 1) * 1000 <= at + 7000
			)
				return false;
			used = true;
			setTimeout(
				() => {
					seen = undefined;
				},
				at + 12000 - now,
			).unref();
			seen = { peer: key, at, until: now + (retry - 1) * 1000, crossed: false };
			return true;
		}
		const verified =
			!!seen &&
			seen.at === at &&
			seen.peer === key &&
			seen.crossed &&
			now >= at &&
			now < seen.until &&
			now <= at + 12000;
		seen = undefined;
		return verified;
	};
}
