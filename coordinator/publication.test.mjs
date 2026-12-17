import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { operate } from "./operations.mjs";
import { publication } from "./publication.mjs";

const root = "https://zerocost-fleet.tgoliveira11.workers.dev/publication/";
const repo = "tgoliveira11/zerocost-mcp";
const previous = "a".repeat(40),
	sha = "b".repeat(40),
	other = "c".repeat(40);
const env = { OPS_OWNER: "d".repeat(64), OPS_TOKEN: "e".repeat(64) };
const start = 1800000000;
const version = "1.7.0-rc.1";
const tag = `v${version}`;
const main = "git/ref/heads/main",
	prod = "git/ref/heads/vercel-production",
	published = `releases/tags/${tag}`,
	ref = `git/ref/tags/${tag}`;

function proof(
	expires = start + 600,
	key = env.OPS_OWNER,
	project = repo,
	action = "stage",
	production,
) {
	const message = [
		"zc-release-v1",
		project,
		previous,
		sha,
		version,
		String(expires),
		action,
		...(production ? [production] : []),
	].join("|");
	return {
		...(production ? { "x-production-sha": production } : {}),
		"x-authorization-expires": String(expires),
		"x-authorization-proof": createHmac("sha256", key)
			.update(message)
			.digest("hex"),
	};
}
function fixture(t) {
	let now = start * 1000;
	t.mock.method(Date, "now", () => now);
	const reads = [],
		commands = [];
	const bot = { login: "github-actions[bot]", id: 41898282, type: "Bot" };
	const release = {
		id: 42,
		name: tag,
		tag_name: tag,
		target_commitish: sha,
		draft: false,
		prerelease: true,
		body: `Release notes\n\nPublished commit ${sha}\n`,
		author: bot,
		published_at: "2026-12-17T12:00:00Z",
		assets: ["SHA256SUMS", `zerocost-mcp-${version}.tgz`].map((name, i) => ({
			name,
			id: i + 1,
			size: 100,
			state: "uploaded",
			digest: `sha256:${String(i).repeat(64)}`,
			uploader: bot,
		})),
	};
	const evidence = { [published]: release };
	for (const path of [main, prod, ref])
		evidence[path] = {
			ref: `refs/${path.slice("git/ref/".length)}`,
			object: { type: "commit", sha: path === prod ? previous : sha },
		};
	const db = new DatabaseSync(":memory:");
	t.after(() => db.close());
	const storage = {
		transactionSync(fn) {
			db.exec("BEGIN");
			try {
				const result = fn();
				db.exec("COMMIT");
				return result;
			} catch (e) {
				db.exec("ROLLBACK");
				throw e;
			}
		},
		sql: {
			exec(query, ...args) {
				const statement = db.prepare(query);
				if (query.startsWith("SELECT"))
					return { one: () => statement.get(...args) };
				return { rowsWritten: statement.run(...args).changes };
			},
		},
	};
	const run = (c) => operate(storage, c, previous);
	for (const action of ["init", "resume"])
		assert.equal(run({ action, sha: previous }), 204);
	const execute = (c) => {
		commands.push(c);
		return run(c);
	};
	const read = (path) => {
		reads.push(path);
		return evidence[path];
	};
	async function send(action = "stage", headers = {}, options = {}) {
		const request = new Request((options.root ?? root) + action, {
			method: options.method ?? "POST",
			body: options.body,
			headers: {
				"x-candidate-sha": sha,
				"x-release-sha": previous,
				"x-release-version": version,
				...proof(start + 600, env.OPS_OWNER, repo, action),
				...headers,
			},
		});
		const result = await publication(
			request,
			options.env ?? env,
			options.execute ?? execute,
			options.read ?? read,
		);
		assert.equal(result.headers.get("cache-control"), "no-store");
		assert.equal(await result.text(), "");
		return result.status;
	}
	return {
		send,
		evidence,
		commands,
		reads,
		release,
		read,
		execute,
		at: (seconds) => {
			now = (start + seconds) * 1000;
		},
		get: () => run({ action: "inspect" }).state,
		run,
	};
}

test("publication preflight reads only branch evidence, staging pins the official pair and exact release ID", async (t) => {
	const f = fixture(t);
	assert.equal(await f.send("preflight"), 204);
	assert.deepEqual(f.reads, [prod, main]);
	assert.deepEqual(f.commands, [
		{ action: "inspect" },
		{ action: "check", sha: previous },
		{
			action: "preflight",
			sha: previous,
			candidate: sha,
			expires: start + 600,
		},
	]);
	assert.equal(await f.send(), 204);
	assert.deepEqual(f.reads.slice(2), [prod, main, published, ref]);
	assert.deepEqual(f.commands.at(-1), {
		action: "stage",
		sha: previous,
		candidate: sha,
		releaseId: 42,
		expires: start + 600,
	});
	assert.equal(f.get().phase, "staged");
	f.evidence[prod].object.sha = sha;
	assert.equal(
		f.run({ action: "confirm", sha: previous, candidate: sha, releaseId: 42 }),
		204,
	);
	const confirmed = f.get();
	f.at(2);
	assert.equal(await f.send(), 503);
	assert.equal(await f.send("preflight"), 503);
	assert.equal(
		await f.send(
			"preflight",
			proof(start + 602, env.OPS_OWNER, repo, "preflight"),
		),
		204,
	);
	assert.equal(await f.send("stage", proof(start + 602)), 204);
	assert.deepEqual(f.get(), confirmed);
	assert.equal(
		JSON.stringify([f.reads, f.commands]).includes(env.OPS_OWNER),
		false,
	);
});

test("invalid proofs, altered bindings and privileged routes fail before any ledger or evidence access", async (t) => {
	const f = fixture(t);
	assert.equal(await f.send("preflight", proof()), 503);
	assert.equal(
		await f.send("stage", { "content-length": "0" }, { body: "secret" }),
		503,
	);
	for (const headers of [
		proof(start + 600, env.OPS_OWNER, repo, "preflight"),
		proof(start),
		proof(start - 1),
		proof(start + 901),
		proof(start + 600, env.OPS_TOKEN),
		proof(start + 600, env.OPS_OWNER, "other/project"),
		{ "x-authorization-proof": "" },
		{ "x-authorization-proof": "0".repeat(64) },
		{ "x-authorization-expires": String(start + 601) },
		{ "x-release-sha": other },
		{ "x-candidate-sha": other },
		{ "x-candidate-sha": previous },
		{ "x-candidate-sha": sha.toUpperCase() },
		{ "x-release-version": "1.7.0" },
		{ "x-release-version": "../main" },
		{ cookie: "secret" },
	])
		assert.equal(await f.send("stage", headers), 503);
	for (const action of [
		"confirm",
		"rollback",
		"inspect",
		"stage?x",
		"stage/",
		"stage/other",
	])
		assert.equal(await f.send(action), 503);
	for (const options of [
		{ root: "http://zerocost-fleet.tgoliveira11.workers.dev/publication/" },
		{ env: { ...env, OPS_TOKEN: env.OPS_OWNER } },
		{ method: "GET" },
	])
		assert.equal(await f.send("stage", {}, options), 503);
	f.at(600);
	assert.equal(await f.send(), 503);
	assert.deepEqual(f.commands, []);
	assert.deepEqual(f.reads, []);
});

test("inconsistent public release and asset evidence cannot reach the stage command", async (t) => {
	const f = fixture(t);
	const asset = f.release.assets[0];
	for (const invalid of [
		{ id: 0 },
		{ id: 1.5 },
		{ name: "other" },
		{ draft: true },
		{ prerelease: false },
		{ published_at: null },
		{ target_commitish: "main" },
		{ tag_name: "v1.7.0" },
		{ author: { ...f.release.author, login: "other" } },
		{ author: { ...f.release.author, id: 1 } },
		{ body: `Published commit ${other}` },
		{ assets: [] },
		{ assets: [asset, asset] },
		...[
			{ size: 0 },
			{ state: "missing" },
			{ digest: "bad" },
			{ name: "other" },
		].map((change) => ({
			assets: [{ ...asset, ...change }, f.release.assets[1]],
		})),
	]) {
		f.evidence[published] = { ...f.release, ...invalid };
		assert.equal(await f.send(), 503, JSON.stringify(invalid));
	}
	f.evidence[published] = f.release;
	for (const path of [prod, main, ref]) {
		const expected = f.evidence[path];
		for (const invalid of [
			{ ref: "refs/heads/other" },
			{ object: { type: "tag", sha } },
			{ object: { type: "commit", sha: other } },
		]) {
			f.evidence[path] = { ...expected, ...invalid };
			assert.equal(await f.send(), 503);
		}
		f.evidence[path] = expected;
	}
	assert.equal(
		await f.send(
			"stage",
			{},
			{
				read: () => {
					throw Error("private");
				},
			},
		),
		503,
	);
	assert.equal(
		f.commands.some((c) => c.action === "stage"),
		false,
	);
});

test("paused, conflicting, stale or rolled back releases cannot be authorized by a replay", async (t) => {
	const f = fixture(t);
	assert.equal(
		await f.send(
			"preflight",
			{},
			{ execute: (c) => (c.action === "check" ? 503 : f.execute(c)) },
		),
		503,
	);
	assert.deepEqual(f.reads, []);
	assert.equal(await f.send(), 503);
	assert.equal(await f.send("preflight"), 204);
	assert.equal(await f.send("preflight"), 503);
	assert.equal(await f.send("stage", proof(start + 601)), 503);
	assert.equal(await f.send(), 204);
	assert.equal(await f.send(), 503);
	assert.equal(
		f.run({ action: "rollback", sha: previous, candidate: sha, releaseId: 42 }),
		204,
	);
	assert.equal(await f.send(), 503);
	f.at(1800);
	assert.equal(
		await f.send(
			"preflight",
			proof(start + 2100, env.OPS_OWNER, repo, "preflight"),
		),
		204,
	);
	for (const id of [41, 42]) {
		f.evidence[published].id = id;
		assert.equal(await f.send("stage", proof(start + 2100)), 503);
	}
	assert.equal(f.get().phase, "rolled_back");
	assert.equal(
		f.run({ action: "stage", sha: previous, candidate: other, releaseId: 43 }),
		204,
	);
	assert.equal(await f.send("stage", proof(start + 2100)), 503);
	assert.equal(f.get().candidate, other);
});

test("proof expiration during evidence reads prevents staging", async (t) => {
	const f = fixture(t);
	assert.equal(await f.send("preflight"), 204);
	assert.equal(
		await f.send(
			"stage",
			{},
			{
				read: (path) => {
					if (path === ref) f.at(600);
					return f.read(path);
				},
			},
		),
		503,
	);
	assert.equal(f.get().phase, "stable");
});

test("both operation secrets must be valid and isolated from every finance credential before RPC or GitHub", async (t) => {
	const f = fixture(t);
	for (const key of [env.OPS_TOKEN, env.OPS_OWNER]) {
		for (const finance of ["FLEET_TOKEN", "FLEET_OWNER", "FLEET_READER"]) {
			for (const action of ["stage", "preflight"])
				assert.equal(
					await f.send(action, {}, { env: { ...env, [finance]: key } }),
					503,
				);
		}
	}
	for (const role of ["OPS_OWNER", "OPS_TOKEN"]) {
		for (const value of [undefined, env.OPS_TOKEN.toUpperCase(), "bad"]) {
			assert.equal(
				await f.send("preflight", {}, { env: { ...env, [role]: value } }),
				503,
			);
		}
	}
	assert.deepEqual(f.reads, []);
	assert.deepEqual(f.commands, []);
});

test("production header is proof-bound and preflight and stage must agree even for a normal release", async (t) => {
	const f = fixture(t);
	const signed = (action) =>
		proof(start + 600, env.OPS_OWNER, repo, action, previous);
	assert.equal(
		await f.send("preflight", { "x-production-sha": previous }),
		503,
	);
	const stripped = signed("preflight");
	delete stripped["x-production-sha"];
	assert.equal(await f.send("preflight", stripped), 503);
	assert.deepEqual(f.commands, []);
	assert.equal(await f.send("preflight", signed("preflight")), 204);
	assert.equal(await f.send("stage"), 503);
	assert.equal(await f.send("stage", signed("stage")), 204);
});

test("forward recovery pins the former candidate through both steps and retries, never a third Git ref", async (t) => {
	const f = fixture(t);
	const stray = "f".repeat(40);
	const signed = (action, production = other, expires = start + 2100) =>
		proof(expires, env.OPS_OWNER, repo, action, production);
	const former = { sha: previous, candidate: other, releaseId: 41 };
	f.evidence[prod].object.sha = other;
	assert.equal(
		await f.send("preflight", signed("preflight", other, start + 600)),
		503,
	);
	for (const action of ["stage", "confirm", "rollback"])
		assert.equal(f.run({ action, ...former }), 204);
	f.at(1799);
	assert.equal(await f.send("preflight", signed("preflight")), 503);
	f.at(1800);
	assert.equal(
		await f.send(
			"preflight",
			proof(start + 2100, env.OPS_OWNER, repo, "preflight"),
		),
		503,
	);
	f.evidence[prod].object.sha = stray;
	assert.equal(await f.send("preflight", signed("preflight", stray)), 503);
	assert.equal(await f.send("preflight", signed("preflight")), 503);
	f.evidence[prod].object.sha = other;
	assert.equal(await f.send("preflight", signed("preflight")), 204);
	f.evidence[prod].object.sha = previous;
	assert.equal(await f.send("stage", signed("stage")), 503);
	assert.equal(await f.send("stage", signed("stage", previous)), 503);
	f.evidence[prod].object.sha = other;
	assert.equal(await f.send("stage", signed("stage")), 204);
	assert.equal(await f.send("stage", signed("stage")), 503);
	const expected = f.get();
	assert.equal(expected.phase, "staged");
	assert.equal(expected.candidate, sha);
	f.evidence[prod].object.sha = stray;
	assert.equal(
		await f.send("preflight", signed("preflight", stray, start + 2101)),
		503,
	);
	f.evidence[prod].object.sha = other;
	for (const action of ["preflight", "stage"])
		assert.equal(
			await f.send(action, signed(action, other, start + 2101)),
			204,
		);
	assert.deepEqual(f.get(), expected);
});
