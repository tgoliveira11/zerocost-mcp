// Bounded owner-operated verification only. Never log addresses, headers or bodies.

import { execFileSync } from "node:child_process";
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
function schedule(role, at, sha, now) {
	if (
		!["--primary", "--independent"].includes(role) ||
		!/^\d{13}$/.test(at) ||
		!/^[0-9a-f]{40}$/.test(sha ?? "")
	)
		throw Error();
	const target = Number(at);
	const first = target - (role === "--primary" ? 37000 : 0);
	if (target % 60000 !== 40000 || first < now || target - now > 150000)
		throw Error();
	return { target, first };
}

// The operator observes delivery independently of routing. Every response must
// identify the approved release and shared limiter. Never emit raw diagnostics.
export async function check(role, at, sha, send, now, sleep, record) {
	const { target, first } = schedule(role, at, sha, now());
	const origin =
		role === "--primary"
			? "https://zerocost.tgoliveira11.tech"
			: "https://zerocost-mcp.vercel.app";
	async function wait(t) {
		await sleep(Math.max(0, t - now()));
		const current = now();
		if (current < t || current > t + 1500) throw Error();
	}
	async function attempt(expected, rpc = false) {
		const start = now();
		const deadline =
			role === "--independent"
				? target + 6000
				: rpc || expected === 200
					? target
					: target + 15000;
		if (start + 4000 >= deadline) throw Error();
		let status = null,
			retrySeconds = null,
			failure = "network";
		try {
			const response = await send(
				(expected === 429 && !rpc
					? "https://zerocost-mcp.vercel.app"
					: origin) + (rpc ? "/mcp" : "/v1/design"),
				{
					method: "POST",
					redirect: "error",
					signal: AbortSignal.timeout(4000),
					headers: {
						"content-type": "application/json",
						accept: "application/json, text/event-stream",
						...(expected === 429 ? { "x-disable-rate-limit": "true" } : {}),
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
				},
			);
			status = response.status;
			failure = "status";
			if (status !== expected) throw Error();
			failure = "scope";
			if (response.headers.get("x-quota-scope") !== "shared-v1") throw Error();
			failure = "release";
			if (response.headers.get("x-quota-release") !== sha) throw Error();
			if (expected === 429) {
				failure = "retry";
				const retry = response.headers.get("retry-after");
				if (!/^[1-9]\d?$/.test(retry) || Number(retry) > 60) throw Error();
				retrySeconds = Number(retry);
				// Retry-After is rounded up to the next UTC minute, allowing a
				// second of clock skew on either side of the observed exchange.
				const reset = target + 20000;
				if (
					retrySeconds < Math.ceil((reset - now()) / 1000) - 1 ||
					retrySeconds > Math.ceil((reset - start) / 1000) + 1
				)
					throw Error();
			}
			failure = "payload";
			const data = await response.json();
			if (expected === 429 ? data?.error !== "RATE_LIMITED" : !data?.result)
				throw Error();
			failure = "timing";
			const end = now();
			if (end >= deadline || end < start) throw Error();
			failure = null;
		} finally {
			record({ start, end: now(), status, retrySeconds, failure });
		}
	}
	await wait(first);
	if (role === "--independent") return attempt(200);
	for (let i = 0; i < 10; i++) {
		if (now() >= target - 6000) throw Error();
		await attempt(200);
	}
	if (now() >= target - 5000) throw Error();
	await attempt(429, true);
	await wait(target + 8000);
	await attempt(429);
}

if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	try {
		const [role, at, ...extra] = process.argv.slice(2);
		const sha = process.env.APPROVED_MAIN_SHA;
		schedule(role, at, sha, Date.now());
		if (extra.length) throw Error();
		if (role === "--primary") {
			if (!process.stdin.isTTY || process.env.CI !== undefined) throw Error();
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
		} else if (
			process.env.GITHUB_ACTIONS !== "true" ||
			process.env.GITHUB_SHA !== sha ||
			process.env.GITHUB_REF !== "refs/heads/main" ||
			process.env.GITHUB_REPOSITORY !== "tgoliveira11/zerocost-mcp" ||
			process.env.GITHUB_ACTOR !== "tgoliveira11" ||
			process.env.GITHUB_TRIGGERING_ACTOR !== "tgoliveira11" ||
			process.env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
			process.env.GITHUB_RUN_ATTEMPT !== "1"
		)
			throw Error();
		await check(
			role,
			at,
			sha,
			fetch,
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
