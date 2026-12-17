// A workflow may preflight and stage a published revision. No rollback or owner methods.

import { shaOk } from "./handover.mjs";
import { credentialsValid } from "./operations.mjs";

const host = "https://zerocost-fleet.tgoliveira11.workers.dev";
const repo = "tgoliveira11/zerocost-mcp";
const encoder = new TextEncoder();
const requireValid = (ok) => {
	if (!ok) throw Error();
};
const noStore = { "cache-control": "no-store" };

async function publicEvidence(path) {
	const response = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
		redirect: "manual",
		headers: {
			accept: "application/vnd.github+json",
			"user-agent": "ZeroCost-MCP-Release/1.0",
			"cache-control": "no-cache",
		},
		signal: AbortSignal.timeout(5000),
	});
	requireValid(response.status === 200 && !response.redirected);
	const reader = response.body.getReader(),
		chunks = [];
	let size = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.length;
			requireValid(size <= 524288);
			chunks.push(value);
		}
		return JSON.parse(await new Blob(chunks).text());
	} finally {
		reader.releaseLock();
	}
}
async function reference(read, ref) {
	const item = await read(`git/ref/${ref}`);
	requireValid(
		item.ref === `refs/${ref}` &&
			item.object.type === "commit" &&
			shaOk(item.object.sha),
	);
	return item.object.sha;
}
async function verify(read, sha, version) {
	const tag = `v${version}`;
	const release = await read(`releases/tags/${tag}`);
	requireValid(
		Number.isSafeInteger(release.id) &&
			release.id > 0 &&
			release.draft === false &&
			release.published_at &&
			release.name === tag &&
			release.tag_name === tag &&
			release.prerelease === version.includes("-rc.") &&
			release.target_commitish === sha &&
			release.author.id === 41898282 &&
			release.author.login === "github-actions[bot]" &&
			release.body.trimEnd().endsWith(`\nPublished commit ${sha}`) &&
			release.assets.length === 2,
	);
	const names = new Set(["SHA256SUMS", `zerocost-mcp-${version}.tgz`]);
	for (const asset of release.assets)
		requireValid(
			names.delete(asset.name) &&
				asset.state === "uploaded" &&
				asset.size > 0 &&
				/^sha256:[0-9a-f]{64}$/.test(asset.digest),
		);
	requireValid((await reference(read, `tags/${tag}`)) === sha);
	return release.id;
}

async function authorize(h, env, previous, sha, version, action, production) {
	const expires = h.get("x-authorization-expires");
	const sig = h.get("x-authorization-proof");
	const now = Math.floor(Date.now() / 1000);
	requireValid(
		/^\d{10}$/.test(expires) &&
			+expires > now &&
			+expires <= now + 900 &&
			/^[0-9a-f]{64}$/.test(sig) &&
			credentialsValid(env),
	);
	const key = await crypto.subtle.importKey(
		"raw",
		encoder.encode(env.OPS_OWNER),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["verify"],
	);
	const message = [
		"zc-release-v1",
		repo,
		previous,
		sha,
		version,
		expires,
		action,
		...(production === null ? [] : [production]),
	].join("|");
	requireValid(
		await crypto.subtle.verify(
			"HMAC",
			key,
			Uint8Array.from(sig.match(/../g), (x) => Number.parseInt(x, 16)),
			encoder.encode(message),
		),
	);
}

export async function publication(
	request,
	env,
	execute,
	read = publicEvidence,
) {
	try {
		const h = request.headers;
		const action =
			request.url === `${host}/publication/preflight`
				? "preflight"
				: request.url === `${host}/publication/stage`
					? "stage"
					: null;
		const production = h.get("x-production-sha");
		const pin = production === null ? {} : { production };
		const sha = h.get("x-candidate-sha"),
			previous = h.get("x-release-sha"),
			version = h.get("x-release-version");
		requireValid(
			action &&
				request.method === "POST" &&
				(h.get("content-length") ?? "0") === "0" &&
				!h.has("transfer-encoding") &&
				!h.has("cookie") &&
				shaOk(sha) &&
				shaOk(previous) &&
				(production === null || shaOk(production)) &&
				sha !== previous &&
				/^\d+\.\d+\.\d+(?:-rc\.\d+)?$/.test(version) &&
				version.length < 64,
		);
		await authorize(h, env, previous, sha, version, action, production);
		if (request.body !== null) {
			requireValid(h.get("content-length") === "0");
			const reader = request.body.getReader();
			try {
				requireValid((await reader.read()).done);
			} finally {
				reader.releaseLock();
			}
		}
		const expires = Number(h.get("x-authorization-expires"));
		const { state, readAt } = await execute({ action: "inspect" });
		const same =
			state.previous === previous &&
			state.candidate === sha &&
			["staged", "confirmed"].includes(state.phase);
		requireValid(
			same ||
				(state.primary === previous &&
					state.phase !== "staged" &&
					readAt >= state.expiresAt),
		);
		requireValid(
			(await execute({ action: "check", sha: state.primary })).until === 0,
		);
		const prod = await reference(read, "heads/vercel-production");
		const recovery =
			state.phase === "rolled_back" &&
			state.primary === previous &&
			state.previous === previous &&
			state.candidate === production &&
			production !== sha &&
			readAt >= state.expiresAt;
		requireValid(
			production === null
				? prod === previous || (same && prod === sha)
				: prod === production && (prod === previous || same || recovery),
		);
		requireValid((await reference(read, "heads/main")) === sha);
		if (action === "preflight") {
			requireValid(
				(await execute({
					action,
					sha: previous,
					candidate: sha,
					expires,
					...pin,
				})) === 204,
			);
		} else {
			const releaseId = await verify(read, sha, version);
			requireValid(
				(await execute({
					action: "stage",
					...pin,
					expires,
					sha: previous,
					candidate: sha,
					releaseId,
				})) === 204,
			);
		}
		return new Response(null, { status: 204, headers: noStore });
	} catch {
		return new Response(null, { status: 503, headers: noStore });
	}
}
