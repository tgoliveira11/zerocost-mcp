import assert from "node:assert/strict";
import test from "node:test";
import { loadCatalog } from "../src/catalog.ts";
import {
	getProvider,
	getProviderInput,
	getProviderOutput,
	listProviders,
	listProvidersInput,
	listProvidersOutput,
	providerPlans,
	providerPlansInput,
	providerPlansOutput,
} from "../src/provider-api.ts";
import { publicCatalog } from "../src/release.ts";

const catalog = publicCatalog();
test("ZC-163 traverse all references once and retrieve matching plan sources", () => {
	for (const limit of [1, 10, 50]) {
		let cursor: string | null = null;
		const ids: string[] = [];
		do {
			const result = listProvidersOutput.parse(
				listProviders(catalog, {
					limit,
					cursor: cursor ?? undefined,
					snapshot: catalog.digest,
				}),
			);
			assert.equal(result.status, "UNKNOWN");
			ids.push(...result.providers.map((p) => p.provider_id));
			cursor = result.next_cursor;
		} while (cursor);
		assert.equal(new Set(ids).size, 56);
		assert.deepEqual(ids, [...new Set(ids)].sort());
	}
	const row = listProviders(catalog, { search: "gRaFana" }).providers[0];
	assert.equal(row.provider_id, "grafana-labs");
	const args = { provider_id: row.provider_id };
	assert.deepEqual(
		getProviderOutput.parse(getProvider(catalog, args)).provider,
		row,
	);
	const plans = providerPlansOutput.parse(providerPlans(catalog, args)).plans;
	assert.deepEqual(
		plans.map((p) => p.id),
		row.plan_ids,
	);
	assert.deepEqual(
		plans.map((p) => p.source.url),
		row.source_urls,
	);
	assert.deepEqual(
		listProviders(catalog, { category: "missing-category" }).providers,
		[],
	);
});
test("ZC-163 reject invalid lookup, filters and mixed pagination contexts", () => {
	for (const input of [
		{ limit: 51 },
		{ search: " " },
		{ category: "INVALID" },
		{ search: "a\nb" },
		{ cursor: "bad" },
		{ extra: true },
	]) {
		assert.equal(listProvidersInput.safeParse(input).success, false);
	}
	assert.equal(
		getProviderInput.safeParse({ provider_id: "../" }).success,
		false,
	);
	assert.equal(
		providerPlansInput.safeParse({ provider_id: "test", limit: 0 }).success,
		false,
	);
	assert.throws(
		() => getProvider(catalog, { provider_id: "missing" }),
		/PROVIDER_NOT_FOUND/,
	);
	assert.throws(
		() => listProviders(catalog, { snapshot: "0".repeat(64) }),
		/SNAPSHOT_NOT_FOUND/,
	);
	const cursor = listProviders(catalog, { limit: 1 }).next_cursor;
	assert.ok(cursor);
	assert.throws(
		() =>
			listProviders(
				{ ...catalog, digest: "0".repeat(64) },
				{ cursor, limit: 1 },
			),
		/INVALID_INPUT/,
	);
	for (const changed of [{ limit: 2 }, { search: "a" }, { category: "api" }])
		assert.throws(
			() => listProviders(catalog, { limit: 1, cursor, ...changed }),
			/INVALID_INPUT/,
		);
});
test("ZC-163 plan previews never silently drop plans", () => {
	const fixture = loadCatalog();
	const multi = {
		...fixture,
		plans: Array.from({ length: 11 }, (_, i) => ({
			...fixture.plans[0],
			id: `extra-${i}`,
		})),
	};
	const row = listProviders(multi, {}).providers[0];
	assert.equal(row.plan_count, 11);
	assert.equal(row.plan_ids.length, 10);
	assert.equal(row.details_truncated, true);
	const args = { provider_id: row.provider_id };
	const first = providerPlans(multi, args);
	assert.ok(first.next_cursor);
	const last = providerPlans(multi, { ...args, cursor: first.next_cursor });
	assert.equal(last.next_cursor, null);
	assert.deepEqual(
		[...first.plans, ...last.plans].map((p) => p.id),
		multi.plans.map((p) => p.id).sort(),
	);
});
