import { randomBytes } from "node:crypto";
import { operationClass } from "./budgets.ts";

type Kind = "read" | "other" | "export";
// No request-derived routing. Both credentials and the reviewed TLS origin live
// outside the artifact. A partial configuration cannot select the disabled path.
export function fleetConfigured() {
	return [
		"ZEROCOST_FLEET",
		"ZEROCOST_FLEET_ORIGIN",
		"ZEROCOST_FLEET_TOKEN",
	].some((name) => process.env[name] !== undefined);
}
export function serviceKind(operation: string): Kind {
	return operationClass(operation) === "read" ? "read" : "other";
}
export async function reserve(kind: Kind): Promise<boolean> {
	const env = process.env;
	const origin = env.ZEROCOST_FLEET_ORIGIN;
	const token = env.ZEROCOST_FLEET_TOKEN;
	if (
		env.ZEROCOST_FLEET !== "enforce-v1" ||
		env.VERCEL !== "1" ||
		env.VERCEL_ENV !== "production" ||
		env.VERCEL_GIT_COMMIT_REF !== "vercel-production" ||
		!/^[0-9a-f]{40}$/.test(env.VERCEL_GIT_COMMIT_SHA ?? "") ||
		!origin ||
		!/^https:\/\/zerocost-fleet\.[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.workers\.dev$/.test(
			origin,
		) ||
		!token ||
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
