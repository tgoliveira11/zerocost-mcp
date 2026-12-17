import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
} from "node:fs";
import { type TestContext, test } from "node:test";
import { stageReviewedRelease, stageSuggestions } from "../scripts/staging.ts";
import { loadActiveCatalog, prepareRelease } from "../src/release.ts";
import { fixtures } from "./release-fixture.ts";

const asOf = "2026-12-16";
const row = {
	name: "Alpha",
	url: "https://alpha.invalid/free",
	capability: "db",
	observedAt: asOf,
	reviewDue: "2026-12-23",
	origin: "human",
	mode: "reference_only",
};
function sandbox(t: TestContext) {
	const workspace = `staging-${randomUUID()}`;
	const dir = new URL(`../.tmp/${workspace}/`, import.meta.url);
	t.after(() =>
		rmSync(new URL(dir.href.slice(0, -1)), { recursive: true, force: true }),
	);
	return { workspace, dir };
}

test("AT-MON-08 proposals merge aliases and keep references and trials outside coverage", (t) => {
	const { workspace, dir } = sandbox(t);
	const before = loadActiveCatalog();
	t.mock.method(globalThis, "fetch", () => {
		throw new Error("UNEXPECTED_NETWORK");
	});
	const rows = [
		row,
		row,
		{
			...row,
			name: "Beta",
			url: "https://beta.invalid",
			organizationId: "acme",
			origin: "registry",
			mode: "licensed_source",
			trial: "yes",
		},
		{
			...row,
			name: "Gamma",
			url: "https://gamma.invalid",
			aliases: ["A-lpha"],
			organizationId: "acme",
			mode: "independent_factual_record",
		},
		{ ...row, name: "Cloud Flare", url: "https://other.invalid" },
	];
	const packet = stageSuggestions(JSON.stringify(rows), asOf, workspace);
	assert.equal(packet.coverage, 0);
	assert.equal(packet.proposals.length, 2);
	assert.equal(packet.proposals[0].action, "review_new");
	assert.equal(packet.proposals[0].pointers.length, 3);
	assert.equal(packet.proposals[0].pointers[0].mode, "reference_only");
	assert.deepEqual(packet.proposals[1].matches, ["Cloudflare"]);
	assert.deepEqual(
		stageSuggestions(JSON.stringify(rows.reverse()), asOf, workspace),
		packet,
	);
	assert.equal(readdirSync(dir).length, 1);
	assert.deepEqual(loadActiveCatalog(), before);
});
test("AT-MON-08 malformed, stale, oversized or credential-bearing feeds cannot stage", (t) => {
	const { workspace } = sandbox(t);
	for (const input of [
		"[",
		" ".repeat(65537),
		JSON.stringify(Array(51).fill(row)),
		...[
			{ url: "http://a.invalid" },
			{ url: "https://127.0.0.1/path" },
			{ url: "https://a.invalid/?token=1" },
			{ url: "https://u:p@a.invalid" },
			{ reviewDue: asOf },
			{ observedAt: "2026-12-17" },
			{ status: "approved" },
			{ limit: "4" },
		].map((patch) => JSON.stringify([{ ...row, ...patch }])),
	])
		assert.throws(() => stageSuggestions(input, asOf, workspace));
	assert.throws(() => stageSuggestions(JSON.stringify([row]), asOf, "../data"));
});
test("AT-MON-04 avoid staging through directory symlinks", (t) => {
	const { workspace, dir } = sandbox(t);
	mkdirSync(new URL("../.tmp/", import.meta.url), { recursive: true });
	const target = sandbox(t).dir;
	mkdirSync(target);
	symlinkSync(
		new URL(target.href.slice(0, -1)),
		new URL(dir.href.slice(0, -1)),
	);
	assert.throws(
		() => stageSuggestions(JSON.stringify([row]), asOf, workspace),
		/UNSAFE_STAGING_DIRECTORY/,
	);
});
test("AT-MON-04 only reviewed, digest-bound immutable versions stage offline", (t) => {
	const { workspace, dir } = sandbox(t);
	const before = loadActiveCatalog();
	const data = fixtures();
	const { digest } = prepareRelease(data, asOf);
	assert.throws(() =>
		stageReviewedRelease(data, "0".repeat(64), asOf, workspace),
	);
	const first = stageReviewedRelease(data, digest, asOf, workspace);
	const bytes = readFileSync(first.path, "utf8");
	assert.deepEqual(stageReviewedRelease(data, digest, asOf, workspace), first);
	data.reviews[0].fields[0].changes = "Revised attribution";
	assert.throws(() => stageReviewedRelease(data, digest, asOf, workspace));
	assert.throws(
		() =>
			stageReviewedRelease(
				data,
				prepareRelease(data, asOf).digest,
				asOf,
				workspace,
			),
		/STAGING_CONFLICT/,
	);
	data.version = "1.2.3";
	stageReviewedRelease(
		data,
		prepareRelease(data, asOf).digest,
		asOf,
		workspace,
	);
	data.plans[0].rules[0].limit = "42";
	assert.throws(() => stageReviewedRelease(data, digest, asOf, workspace));
	assert.equal(readFileSync(first.path, "utf8"), bytes);
	assert.equal(readdirSync(dir).length, 2);
	assert.deepEqual(loadActiveCatalog(), before);
});
