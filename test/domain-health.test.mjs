import assert from "node:assert/strict";
import { test } from "node:test";
import { domainHealth } from "../scripts/domain-health.mjs";

const now = Date.parse("2026-01-01T00:00:00Z");
const day = 86400000;
const registry = "https://rdap.radix.host/rdap/";
const target = "ef29dd94be69263a.vercel-dns-016.com";
const record = {
	objectClassName: "domain",
	ldhName: "TGOLIVEIRA11.TECH",
	entities: [{ private: "CANARY" }],
	events: [{ eventAction: "expiration", eventDate: "2026-02-01T00:00:00Z" }],
};
function fixture(overrides = {}) {
	return domainHealth({
		now: () => now,
		resolve: async () => [target],
		certificate: async () => now + 22 * day,
		read: async (url) =>
			url.includes("iana.org")
				? { services: [[["tech"], [registry]]] }
				: record,
		...overrides,
	});
}

test("ZC-237 checks only fixed public names and emits no registry payload", async () => {
	const hosts = [],
		urls = [];
	const result = await fixture({
		certificate: async (host) => {
			hosts.push(host);
			return now + 22 * day;
		},
		read: async (url) => {
			urls.push(url);
			return urls.length === 1
				? { services: [[["tech"], [registry]]] }
				: record;
		},
	});
	assert.deepEqual(hosts, [
		"zerocost.tgoliveira11.tech",
		"zerocost-mcp.vercel.app",
	]);
	assert.deepEqual(urls, [
		"https://data.iana.org/rdap/dns.json",
		`${registry}domain/tgoliveira11.tech`,
	]);
	assert.equal(result.state, "healthy");
	assert.doesNotMatch(JSON.stringify(result), /CANARY|entities/);
});

test("ZC-237 critical TLS and CNAME faults survive unavailable registration", async () => {
	const result = await fixture({
		resolve: async () => [`${target}.invalid`],
		certificate: async (host) => now + (host.endsWith(".tech") ? 7 : 21) * day,
		read: async () => {
			throw new Error("CANARY");
		},
	});
	assert.equal(result.state, "critical");
	assert.equal(result.signals.primaryTls.state, "critical");
	assert.equal(result.signals.legacyTls.state, "warning");
	assert.equal(result.signals.dns.state, "critical");
	assert.equal(result.signals.registrationExpiry.state, "unknown");
	assert.doesNotMatch(JSON.stringify(result), /CANARY/);
});

test("ZC-237 registry drift never causes an arbitrary connection", async () => {
	let calls = 0;
	const result = await fixture({
		read: async () => {
			calls++;
			return { services: [[["tech"], ["https://wrong.invalid/"]]] };
		},
	});
	assert.equal(calls, 1);
	assert.equal(result.state, "unknown");
});

test("ZC-237 expiry boundaries, ambiguous evidence and certificate failures", async () => {
	for (const [days, state] of [
		[30, "warning"],
		[7, "critical"],
		[-1, "critical"],
	]) {
		const result = await fixture({
			read: async (url) =>
				url.includes("iana.org")
					? { services: [[["tech"], [registry]]] }
					: {
							...record,
							events: [
								{
									eventAction: "expiration",
									eventDate: new Date(now + days * day).toISOString(),
								},
							],
						},
		});
		assert.equal(result.state, state);
	}
	for (const override of [
		{ events: [] },
		{ events: [...record.events, ...record.events] },
		{ ldhName: "other.invalid" },
	]) {
		const result = await fixture({
			read: async (url) =>
				url.includes("iana.org")
					? { services: [[["tech"], [registry]]] }
					: { ...record, ...override },
		});
		assert.equal(result.state, "unknown");
	}
	const result = await fixture({
		certificate: async () => {
			throw Object.assign(new Error("CANARY"), {
				code: "ERR_TLS_CERT_ALTNAME_INVALID",
			});
		},
		resolve: async () => {
			throw new Error("timeout");
		},
	});
	assert.equal(result.state, "critical");
	assert.equal(result.signals.dns.state, "unknown");
});
