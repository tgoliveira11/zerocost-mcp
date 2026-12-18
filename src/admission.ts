import { createHmac, randomBytes } from "node:crypto";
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
export function platformAddress(req: Pick<IncomingMessage, "headersDistinct">) {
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
	return new URL(`http://[${v6}]/`).hostname;
}
export function platformPeerKey(
	req: Pick<IncomingMessage, "headersDistinct">,
	secret: Buffer,
) {
	const canonical = platformAddress(req);
	if (canonical === null) return null;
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
