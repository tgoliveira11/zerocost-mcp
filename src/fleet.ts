import { createHmac, randomBytes } from "node:crypto";
import { isIPv6 } from "node:net";
import { operationClass, toolBudget } from "./budgets.ts";

// Only the verified production build replaces this sentinel in compiled output.
// Once pinned, missing runtime settings cannot silently disable admission.
const revision: string = "__ZEROCOST_PRODUCTION_REVISION__";
const built = !revision.startsWith("__");
type Kind = "read" | "other" | "export";
// No request-derived routing. Both credentials and the reviewed TLS origin live
// outside the artifact. A partial configuration cannot select the disabled path.
export function fleetConfigured() {
	if (built) return true;
	return [
		"ZEROCOST_FLEET",
		"ZEROCOST_FLEET_ORIGIN",
		"ZEROCOST_FLEET_TOKEN",
		"ZEROCOST_FLEET_SHA",
	].some((name) => process.env[name] !== undefined);
}
export function serviceKind(operation: string): Kind {
	return operationClass(operation) === "read" ? "read" : "other";
}
export async function reserve(kind: Kind): Promise<boolean> {
	if (operationsMode())
		return (
			kind === "export" &&
			(await reserveOperation("export", false)).status === 204
		);
	const env = process.env;
	const origin = env.ZEROCOST_FLEET_ORIGIN;
	const token = env.ZEROCOST_FLEET_TOKEN;
	if (
		env.ZEROCOST_FLEET !== "enforce-v1" ||
		env.ZEROCOST_FLEET_SHA !== undefined ||
		env.VERCEL !== "1" ||
		env.VERCEL_ENV !== "production" ||
		env.VERCEL_GIT_COMMIT_REF !== "vercel-production" ||
		!/^[0-9a-f]{40}$/.test(env.VERCEL_GIT_COMMIT_SHA ?? "") ||
		!origin ||
		!/^https:\/\/zerocost-fleet\.[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.workers\.dev$/.test(
			origin,
		) ||
		!token ||
		token === env.ZEROCOST_PEER_KEY ||
		!/^[a-f0-9]{64}$/.test(token)
	)
		return false;
	try {
		const id = randomBytes(16).toString("hex");
		const start = performance.now();
		const response = await fetch(origin + "/reserve/" + kind, {
			method: "POST",
			redirect: "error",
			cache: "no-store",
			credentials: "omit",
			signal: AbortSignal.timeout(1200),
			headers: { authorization: "Bearer " + token, "x-reservation-id": id },
		});
		if (response.body) await response.body.cancel();
		return (
			performance.now() - start < 1200 &&
			response.status === 204 &&
			!response.redirected &&
			response.headers.get("x-reservation-id") === id
		);
	} catch {
		return false;
	}
}

export function operationsMode() {
	return built || process.env.ZEROCOST_FLEET === "operations-v1";
}

const pinnedOrigin = "https://zerocost-fleet.tgoliveira11.workers.dev";
type Peer = { window: number; token: string };
type Decision = {
	status: 204 | 429 | 503;
	exportGranted: boolean;
	peerRetry?: number;
};

// This root must never reach the coordinator, even as its credential.
function peerRoot() {
	const { ZEROCOST_PEER_KEY: key, ZEROCOST_FLEET_TOKEN: token } = process.env;
	return key &&
		/^[a-f0-9]{64}$/.test(key) &&
		token &&
		/^[a-f0-9]{64}$/.test(token) &&
		token !== key
		? key
		: undefined;
}

// The adapter has already validated direct ingress and normalized IPv4 to
// mapped IPv6. Only this minute's project-specific pseudonym leaves the handler.
export function sharedPeer(
	canonical: string,
	now = Date.now(),
): Peer | undefined {
	const root = peerRoot();
	if (
		!root ||
		!Number.isSafeInteger(now) ||
		now < 0 ||
		typeof canonical !== "string" ||
		!canonical.startsWith("[") ||
		!canonical.endsWith("]") ||
		canonical.includes("%") ||
		!isIPv6(canonical.slice(1, -1)) ||
		new URL(`http://${canonical}/`).hostname !== canonical
	)
		return undefined;
	const window = Math.floor(now / 60000);
	const key = createHmac("sha256", Buffer.from(root, "hex"))
		.update(`zerocost-mcp|shared-v1|peer|${window}`)
		.digest();
	return {
		window,
		token: createHmac("sha256", key).update(canonical).digest("hex"),
	};
}

function acknowledged(
	headers: Headers,
	peer: Peer | undefined,
	id: string,
	status: number,
) {
	for (const name of headers.keys()) {
		if (
			name.startsWith("x-peer-") &&
			(!peer || (name !== "x-peer-policy" && name !== "x-peer-retry"))
		)
			return false;
	}
	if (!peer) return true;
	return (
		headers.get("x-peer-policy") === "shared-v1" &&
		headers.get("x-reservation-id") === id &&
		(!headers.has("x-peer-retry") ||
			(status === 429 &&
				/^(?:[1-9]|[1-5][0-9]|60)$/.test(headers.get("x-peer-retry") ?? "")))
	);
}
const unavailable: Decision = { status: 503, exportGranted: false };
export async function reserveOperation(
	operation: string,
	bundle: boolean,
	peer?: Peer,
): Promise<Decision> {
	const env = process.env,
		sha = env.VERCEL_GIT_COMMIT_SHA,
		token = env.ZEROCOST_FLEET_TOKEN;
	if (
		env.ZEROCOST_FLEET !== "operations-v1" ||
		(peer !== undefined &&
			(!peer ||
				!peerRoot() ||
				peer.token === token ||
				peer.token === process.env.ZEROCOST_PEER_KEY ||
				!Number.isSafeInteger(peer.window) ||
				peer.window < 0 ||
				typeof peer.token !== "string" ||
				!/^[a-f0-9]{64}$/.test(peer.token))) ||
		(operation === "health" || operation === "export"
			? peer !== undefined
			: built && (!peer || env.ZEROCOST_PEER_POLICY !== "direct-vercel-v1")) ||
		env.VERCEL !== "1" ||
		env.VERCEL_ENV !== "production" ||
		env.VERCEL_GIT_COMMIT_REF !== "vercel-production" ||
		!sha ||
		!/^[a-f0-9]{40}$/.test(sha) ||
		(built ? revision : env.ZEROCOST_FLEET_SHA) !== sha ||
		env.ZEROCOST_FLEET_ORIGIN !== pinnedOrigin ||
		!token ||
		token === env.ZEROCOST_PEER_KEY ||
		!/^[a-f0-9]{64}$/.test(token) ||
		(!toolBudget(operation) &&
			(bundle || !["health", "control", "export"].includes(operation)))
	)
		return unavailable;
	try {
		const id = randomBytes(16).toString("hex");
		const start = performance.now();
		const response = await fetch(
			pinnedOrigin + "/operations/reserve/" + operation,
			{
				method: "POST",
				redirect: "error",
				cache: "no-store",
				credentials: "omit",
				signal: AbortSignal.timeout(1200),
				headers: {
					authorization: "Bearer " + token,
					"x-reservation-id": id,
					"x-release-sha": sha,
					...(peer
						? {
								"x-peer-token": peer.token,
								"x-peer-window": String(peer.window),
							}
						: {}),
					...(bundle ? { "x-reserve-export": "1" } : {}),
				},
			},
		);
		if (response.body) await response.body.cancel();
		if (performance.now() - start >= 1200 || response.redirected)
			return unavailable;
		const { headers, status } = response;
		if (
			!acknowledged(headers, peer, id, status) ||
			(peer &&
				headers.has("x-export-granted") &&
				(!bundle || status !== 204 || headers.get("x-export-granted") !== "1"))
		)
			return unavailable;
		if (status === 429) {
			const retry = headers.get("x-peer-retry");
			return {
				status,
				exportGranted: false,
				...(retry === null ? {} : { peerRetry: Number(retry) }),
			};
		}
		if (
			response.status !== 204 ||
			response.headers.get("x-reservation-id") !== id
		)
			return unavailable;
		return {
			status: 204,
			exportGranted: bundle && response.headers.get("x-export-granted") === "1",
		};
	} catch {
		return unavailable;
	}
}
