import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadCatalog } from "../src/catalog.ts";
import { type ProviderIdentity, providerIndex } from "../src/providers.ts";
import { parseReferenceCatalog, publicCatalog } from "../src/release.ts";

test("ZC-162 exact plan coverage, historical identity and ordering without snapshot changes", () => {
	const current = publicCatalog();
	const prior = parseReferenceCatalog(
		readFileSync("data/references-previous.json"),
	);
	const assignments = new Map<string, string>();
	for (const c of [prior, current]) {
		const bytes = JSON.stringify(c);
		const rows = providerIndex(c);
		assert.equal(rows.length, 56);
		assert.deepEqual(
			rows.flatMap((r) => r.plan_ids).sort(),
			c.plans.map((p) => p.id).sort(),
		);
		for (const row of rows) {
			for (const id of row.plan_ids) {
				const previous = assignments.get(id);
				if (previous) assert.equal(row.provider_id, previous);
				assignments.set(id, row.provider_id);
			}
		}
		assert.deepEqual(
			providerIndex({ ...c, plans: [...c.plans].reverse() }),
			rows,
		);
		assert.equal(JSON.stringify(c), bytes);
	}
	assert.equal(assignments.get("grafana-labs-sample"), "grafana-labs");
});
const c = publicCatalog();
const original = c.plans[0];
const renamed = { ...original, provider: "Example New" };
const single = { ...c, plans: [original] };
const updated: ProviderIdentity = [
	"example",
	"Example New",
	original.id,
	original.provider,
];
test("ZC-162 explicit rename and two plans retain identity and aggregate distinct references", () => {
	const old = providerIndex(single, [
		["example", original.provider, original.id],
	]);
	const next = providerIndex({ ...c, plans: [renamed] }, [updated]);
	assert.equal(next[0].provider_id, old[0].provider_id);
	assert.equal(next[0].name, "Example New");
	const grouped = providerIndex(
		{
			...c,
			plans: [original, { ...renamed, id: "extra", capabilities: ["extra"] }],
		},
		[updated],
	);
	assert.equal(grouped.length, 1);
	assert.equal(grouped[0].plan_count, 2);
	assert.deepEqual(grouped[0].plan_ids, [original.id, "extra"].sort());
	assert.ok(grouped[0].categories.includes("extra"));
	assert.deepEqual(grouped[0].source_urls, [original.source.url]);
});
test("ZC-162 ambiguous aliases, duplicated or reassigned plans and missing registrations fail closed", () => {
	assert.throws(
		() =>
			providerIndex(single, [
				updated,
				["other", original.provider.toUpperCase(), "other"],
			]),
		/CONFLICT/,
	);
	assert.throws(() => providerIndex(single, [updated, updated]), /CONFLICT/);
	assert.throws(
		() => providerIndex({ ...c, plans: [original, original] }),
		/DUPLICATE_PLAN/,
	);
	assert.throws(
		() =>
			providerIndex({
				...c,
				plans: [{ ...original, provider: c.plans[1].provider }],
			}),
		/CONFLICT/,
	);
	assert.throws(() => providerIndex(single, []), /UNMAPPED_PROVIDER/);
	assert.deepEqual(providerIndex({ ...c, plans: [] }), []);
});
test("ZC-162 fixtures remain isolated from public aliases", () => {
	const fixtures = loadCatalog();
	assert.deepEqual(
		providerIndex(fixtures)
			.flatMap((r) => r.plan_ids)
			.sort(),
		fixtures.plans.map((p) => p.id).sort(),
	);
});
