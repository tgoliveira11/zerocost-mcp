import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
	existsSync,
	linkSync,
	mkdtempSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readLocal, readPublic } from "../src/repo-local.ts";

const repo = "example/app",
	sha = "a".repeat(40),
	tree = "b".repeat(40),
	path = "package.json";
const body = '{"scripts":{"install":"never-run"}}';
const hash = createHash("sha1")
	.update(`blob ${body.length}\0`)
	.update(body)
	.digest("hex");
function fixture() {
	return [
		{ private: false, visibility: "public", full_name: repo },
		{ sha, tree: { sha: tree } },
		{
			sha: tree,
			truncated: false,
			tree: [
				{ sha: hash, path, size: body.length, mode: "100644", type: "blob" },
			],
		},
		{
			sha: hash,
			encoding: "base64",
			size: body.length,
			content: Buffer.from(body).toString("base64"),
		},
	];
}
test("AT-REP-02 local selection rejects traversal, symlinks, hard links and oversized files without execution", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "zc-repo-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const canary = join(dir, "executed");
	const content = JSON.stringify({ scripts: { install: `touch ${canary}` } });
	writeFileSync(join(dir, path), content);
	assert.deepEqual(readLocal(dir, [path]), [{ path, content }]);
	assert.ok(!existsSync(canary));
	for (const list of [
		["../package.json"],
		[".env"],
		["/package.json"],
		[],
		[path, path],
		Array(13).fill(path),
	])
		assert.throws(() => readLocal(dir, list), /INVALID_REPOSITORY_INPUT/);
	symlinkSync(join(dir, path), join(dir, "Dockerfile"));
	assert.throws(() => readLocal(dir, ["Dockerfile"]));
	linkSync(join(dir, path), join(dir, "vercel.json"));
	assert.throws(() => readLocal(dir, [path]));
	const paths = ["main.tf", "wrangler.toml", "compose.yaml", "cdk.json"];
	for (const name of paths) writeFileSync(join(dir, name), "a".repeat(16384));
	assert.equal(readLocal(dir, paths.slice(0, 3)).length, 3);
	assert.throws(() => readLocal(dir, paths));
	writeFileSync(join(dir, "main.tf"), "a".repeat(16385));
	assert.throws(() => readLocal(dir, ["main.tf"]));
});
test("AT-REP-05 pinned public fixture and local files have identical output", async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "zc-repo-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	writeFileSync(join(dir, path), body);
	const responses = fixture();
	const urls: string[] = [];
	const files = await readPublic(repo, sha, [path], async (url, init) => {
		urls.push(url);
		assert.equal(new URL(url).origin, "https://api.github.com");
		assert.equal(init.credentials, "omit");
		assert.equal(init.redirect, "error");
		assert.ok(init.signal);
		assert.equal(new Headers(init.headers).has("authorization"), false);
		return Response.json(responses.shift());
	});
	assert.equal(urls.length, 4);
	assert.ok(
		urls[1].endsWith(sha) && urls[2].includes(tree) && urls[3].endsWith(hash),
	);
	assert.deepEqual(files, readLocal(dir, [path]));
});
test("AT-REP-01 reject arbitrary URLs, unpinned revisions and unsafe paths before transport", async () => {
	let calls = 0;
	for (const [name, rev, file] of [
		["https://github.com/a/b", sha, path],
		["a/..", sha, path],
		[repo, "main", path],
		[repo, sha, ".env"],
		[repo, sha, "../package.json"],
	]) {
		await assert.rejects(
			readPublic(name, rev, [file], async () => {
				calls++;
				return new Response();
			}),
		);
	}
	assert.equal(calls, 0);
});
test("AT-QA-06 fail closed on private, moved, truncated, oversized, substituted and linked Git objects", async () => {
	for (const [n, patch] of [
		[0, { private: true }],
		[0, { full_name: "elsewhere" }],
		[1, { sha: tree }],
		[2, { truncated: true }],
		[2, { sha: hash }],
		[
			2,
			{
				tree: [
					{ sha: hash, type: "blob", mode: "120000", size: body.length, path },
				],
			},
		],
		[
			2,
			{
				tree: [{ sha: hash, type: "blob", mode: "100644", size: 16385, path }],
			},
		],
		[3, { content: `${Buffer.from(body).toString("base64")}!` }],
		[3, { content: Buffer.alloc(body.length).toString("base64") }],
	] as const) {
		const responses = fixture();
		Object.assign(responses[n], patch);
		await assert.rejects(
			readPublic(repo, sha, [path], async () =>
				Response.json(responses.shift()),
			),
			/INVALID_REPOSITORY_INPUT/,
		);
		assert.equal(responses.length, 3 - n);
	}
	for (const response of [
		Response.redirect("https://example.invalid"),
		new Response(null, { status: 429 }),
		Response.json("x".repeat(70000)),
	]) {
		let calls = 0;
		await assert.rejects(
			readPublic(repo, sha, [path], async () => {
				calls++;
				return response;
			}),
		);
		assert.equal(calls, 1);
	}
});
