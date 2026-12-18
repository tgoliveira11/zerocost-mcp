// Bounded owner-operated verification only. Never log addresses, headers or bodies.

import { execFileSync } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { pathToFileURL } from "node:url";

const design = {
	users: "50",
	roles: [
		{
			id: "backend",
			capabilities: ["serverless"],
			usage: [
				{
					metric: "requests",
					unit: "count",
					window: "day",
					pool: "account-a",
					base: "0",
					existing: "0",
					perUser: "2",
				},
			],
		},
	],
};
export async function check(role, at, send, now, sleep, record) {
	if (!["--primary", "--independent"].includes(role) || !/^\d{13}$/.test(at))
		throw Error();
	const target = Number(at);
	const first = target - (role === "--primary" ? 32000 : 0);
	if (first < now() || target - now() > 150000) throw Error();
	async function wait(t) {
		await sleep(Math.max(0, t - now()));
		if (now() < t || now() > t + 1500) throw Error();
	}
	async function attempt(expected, rpc = false, firstCall = false) {
		const start = now();
		const response = await send(rpc, expected === 429, firstCall);
		const status = response.status;
		const end = now();
		const retry = response.headers.get("retry-after");
		if (
			(firstCall || expected === 429 || role === "--independent") &&
			response.headers.get("x-zc-observed") !== "yes"
		)
			throw Error();
		if (
			status !== expected ||
			(expected === 429 && (!/^[1-9]\d?$/.test(retry) || Number(retry) > 60))
		)
			throw Error();
		if (expected === 429 && (await response.json()).error !== "RATE_LIMITED")
			throw Error();
		if (expected === 200 && !(await response.json())?.result) throw Error();
		record({
			start,
			end,
			status,
			retrySeconds: expected === 429 ? Number(retry) : null,
		});
		return Number(retry);
	}
	await wait(first);
	if (role === "--independent") return attempt(200);
	for (let i = 0; i < 10; i++) {
		if (now() >= target - 6000) throw Error();
		await attempt(200, false, i === 0);
	}
	if (now() >= target - 5000) throw Error();
	const retry = await attempt(429, true);
	if (now() >= target || now() + (retry - 1) * 1000 <= target + 7000)
		throw Error();
	await wait(target + 6000);
	await attempt(429);
}
if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	try {
		const [role, at, ...extra] = process.argv.slice(2);
		if (
			extra.length ||
			(role === "--primary" &&
				(!process.stdin.isTTY || process.env.CI !== undefined)) ||
			(role === "--independent" && process.env.GITHUB_ACTIONS !== "true")
		)
			throw Error();
		let secret;
		const sha = process.env.APPROVED_MAIN_SHA;
		if (role === "--primary") {
			const expiry = Number(process.env.ZC_CHECK_EXPIRES);
			if (
				!/^[0-9a-f]{40}$/.test(sha ?? "") ||
				!Number.isSafeInteger(expiry) ||
				expiry <= Number(at) + 12000 ||
				expiry > Date.now() + 3600000
			)
				throw Error();
			const nonce = process.env.ZC_CHECK_NONCE;
			delete process.env.ZC_CHECK_NONCE;
			const actual = execFileSync(
				"python3",
				[
					"-B",
					"-c",
					"from scripts.handover_vercel import production; from scripts.release import reference; print(production(),reference('heads/vercel-production'))",
				],
				{
					stdio: ["ignore", "pipe", "ignore"],
					timeout: 50000,
					encoding: "utf8",
				},
			).trim();
			if (actual !== `${sha} ${sha}`) throw Error();
			if (!/^[a-f0-9]{64}$/.test(nonce ?? "")) throw Error();
			secret = createHash("sha256").update(nonce).digest("hex");
		}
		function marker(rpc, override, firstCall) {
			if (!secret) return { "x-zc-check": `${at}:check` };
			if (!override && !firstCall) return {};
			const step = firstCall ? "ready" : rpc ? "open" : "close";
			return {
				"x-zc-check": `${at}:${step}:${createHmac("sha256", secret).update(`${step}|${at}|${sha}`).digest("hex")}`,
			};
		}
		const origin =
			role === "--primary"
				? "https://zerocost.tgoliveira11.tech"
				: "https://zerocost-mcp.vercel.app";
		await check(
			role,
			at,
			(rpc, override, firstCall) =>
				fetch(origin + (rpc ? "/mcp" : "/v1/design"), {
					method: "POST",
					redirect: "error",
					signal: AbortSignal.timeout(4000),
					headers: {
						...marker(rpc, override, firstCall),
						"content-type": "application/json",
						accept: "application/json, text/event-stream",
						...(override ? { "x-disable-rate-limit": "true" } : {}),
					},
					body: JSON.stringify(
						rpc
							? {
									jsonrpc: "2.0",
									id: 1,
									method: "tools/call",
									params: { name: "design_zero_cost_stack", arguments: design },
								}
							: design,
					),
				}),
			Date.now,
			(ms) => new Promise((resolve) => setTimeout(resolve, ms)),
			(row) => console.log(JSON.stringify(row)),
		);
	} catch {
		console.error(
			"Inconclusive admission check. Stop and review without retries.",
		);
		process.exitCode = 1;
	}
}
