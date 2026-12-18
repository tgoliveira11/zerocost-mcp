import assert from "node:assert/strict";
import { test } from "node:test";
import { candidateCoverage, loadCatalog, planDigest } from "../src/catalog.ts";
import { callTool } from "../src/discovery.ts";
import {
	loadActiveCatalog,
	outputPlan,
	prepareRelease,
	verifyRelease,
} from "../src/release.ts";
import { fixtures } from "./release-fixture.ts";

const today = "2026-12-16";
test("AT-CAT-06 reviewed rehearsal is deterministic and cannot activate itself", () => {
	const data = fixtures();
	const { digest, payload } = prepareRelease(data, today);
	data.plans.reverse();
	data.reviews.reverse();
	data.policies.reverse();
	data.reviews[1].fields.reverse();
	assert.equal(prepareRelease(data, today).digest, digest);
	const catalog = verifyRelease(payload, digest, today);
	assert.equal(catalog.synthetic, false);
	for (const p of catalog.plans) {
		assert.equal(outputPlan.parse(p).source.rights, "approved");
		assert.ok("review" in p && p.review.decision.planId === p.id);
	}
	const status = callTool(catalog, "get_catalog_status", {});
	assert.deepEqual(status.result, { plan_count: 20, provider_count: 20 });
	assert.equal(
		callTool(catalog, "get_plan", { plan_id: "mock-1" }).status,
		"UNKNOWN",
	);
	const page = callTool(catalog, "find_free_services", { limit: 3 }).result;
	assert.ok("plans" in page && page.plans.length === 3 && page.next_cursor);
	assert.deepEqual(loadActiveCatalog(), loadCatalog());
	assert.throws(() => verifyRelease(payload, digest, "2027-01-01"));
	payload.reviews[0].fields[0].attribution = "Changed";
	assert.throws(
		() => verifyRelease(payload, digest, today),
		/INVALID_RELEASE_PIN/,
	);
});
test("AT-QA-01 incomplete, disputed or misbound evidence stops release", () => {
	const changes: ((d: ReturnType<typeof fixtures>) => void)[] = [
		(d) => d.reviews[0].fields.pop(),
		(d) => {
			d.reviews[0].fields[0].url = "https://example.org/other";
		},
		(d) => {
			d.reviews[0].fields[0].reviewDue = today;
		},
		(d) => {
			d.reviews[0].decision.conflict = true;
		},
		(d) => {
			d.reviews[0].decision.mode = "reference_only";
		},
		(d) => {
			d.policies[0].organizationId = "another";
		},
		(d) => {
			d.policies.shift();
		},
		(d) => {
			d.plans[0].rules[0].limit = "2";
		},
		(d) => {
			d.reviews.pop();
		},
		(d) => {
			d.plans[0].rules[0].resetZone = "";
		},
		(d) => {
			d.plans[0].regions = ["unknown"];
			d.reviews[0].fields = d.reviews[0].fields.filter(
				(f) => f.field !== "regions",
			);
			d.reviews[0].decision.digest = planDigest(d.plans[0]);
		},
		(d) => {
			d.plans[0].card = "no";
			d.reviews[0].decision.digest = planDigest(d.plans[0]);
		},
	];
	for (const change of changes) {
		const data = fixtures();
		change(data);
		assert.throws(() => prepareRelease(data, today), String(change));
	}
});

import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

test("AT-CAT-07 isolated CLI and stdio enforce independent admissions on every call", {
	timeout: 20000,
}, async (t) => {
	const data = fixtures();
	const date = new Date().toISOString().slice(0, 10);
	for (const [i, p] of data.plans.entries()) {
		p.source.checkedAt = date;
		p.source.reviewDue = "2099-01-01";
		const r = data.reviews[i];
		r.decision.reviewedAt = date;
		r.decision.digest = planDigest(p);
		for (const f of r.fields) {
			f.checkedAt = date;
			f.reviewDue = p.source.reviewDue;
		}
	}
	const second = "https://example.org/secondary";
	data.policies[0].urls.push(second);
	data.reviews[0].fields[0].url = second;
	const { payload, digest } = prepareRelease(data, date);
	mkdirSync(".tmp", { recursive: true });
	const dir = mkdtempSync(".tmp/isolated-");
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	mkdirSync(`${dir}/src`);
	mkdirSync(`${dir}/data`);
	const write = (name: string, obj: unknown) =>
		writeFileSync(`${dir}/data/${name}.json`, JSON.stringify(obj));
	write("release-1.0.0", payload);
	const grants = data.policies.map((g) => ({
		...g,
		reviewers: ["mock-reviewer"],
		evidenceUrls: [...g.urls, "https://example.org/decision"],
	}));
	const queue = data.plans.map((p, i) => ({
		name: p.provider,
		url: p.source.url,
		mode: data.policies[i].mode,
		status: "source_approved",
	}));
	write("admissions", grants);
	write("source-queue", queue);
	for (const name of [
		"cli",
		"mcp",
		"release",
		"catalog",
		"field-evidence",
		"billing-cycle",
		"budgets",
		"providers",
		"provider-api",
		"coverage",
		"telemetry",
		"telemetry-policy",
		"hosted-metrics",
		"fleet",
		"windows",
		"discovery",
		"estimates",
		"tools",
		"eligibility",
		"math",
		"validation",
		"inspect",
		"repo-local",
		"history",
		"comparison",
		"deployment",
		"design",
		"rank",
	]) {
		const source = readFileSync(`src/${name}.ts`, "utf8");
		writeFileSync(
			`${dir}/src/${name}.ts`,
			source.replace(
				"const active: Pin | null = null;",
				`const active: Pin | null = ${JSON.stringify({ digest, version: data.version })};`,
			),
		);
	}
	const client = new Client(
		{ name: "acceptance", version: "1.0.0" },
		{ versionNegotiation: { mode: { pin: "2026-07-28" } } },
	);
	try {
		await client.connect(
			new StdioClientTransport({
				command: process.execPath,
				args: [`${dir}/src/mcp.ts`],
			}),
		);
		const status = () =>
			client.callTool({ name: "get_catalog_status", arguments: {} });
		for (const name of [
			"get_catalog_status",
			"get_plan",
			"find_free_services",
			"estimate_quota",
		]) {
			const args =
				name === "get_plan"
					? { plan_id: "mock-0" }
					: name === "estimate_quota"
						? {
								scenarios: [
									{
										provider: "Fixture 0",
										plan_id: "mock-0",
										rule_id: "rule-0",
										metric: "requests",
										unit: "count",
										scope: "account",
										window: "day",
										usage: "120",
									},
									{
										provider: "Fixture 1",
										plan_id: "mock-1",
										rule_id: "rule-1",
										metric: "requests",
										unit: "count",
										scope: "account",
										window: "month",
										usage: "120",
									},
								],
							}
						: {};
			const run = spawnSync(
				process.execPath,
				[`${dir}/src/cli.ts`, name, JSON.stringify(args)],
				{ encoding: "utf8", timeout: 5000 },
			);
			assert.equal(run.status, 0, run.stderr);
			const report = JSON.parse(run.stdout);
			assert.equal(report.synthetic, false);
			if (name === "estimate_quota") {
				assert.equal(report.result.providers[0].basis, "REVIEWED_LIMIT");
				assert.equal(report.result.providers[0].remaining, "3");
				assert.equal(report.result.providers[1].basis, "UNKNOWN");
			}
			const response = await client.callTool({ name, arguments: args });
			assert.deepEqual(response.structuredContent, report);
		}
		const revoked = structuredClone(grants);
		revoked[0].urls = revoked[0].urls.filter((s) => s !== second);
		write("admissions", revoked);
		assert.equal((await status()).isError, true);
		write("admissions", grants);
		assert.ok(!(await status()).isError);
		queue[0].status = "hold";
		write("source-queue", queue);
		assert.equal((await status()).isError, true);
	} finally {
		await client.close();
	}
});
test("AT-CAT-02 reject credential-shaped evidence URLs", () => {
	for (const url of [
		"https://example.org/?key=private",
		"https://example.org/#private",
		"https://user@example.org",
	]) {
		const data = fixtures();
		data.reviews[0].decision.decisionUrl = url;
		assert.throws(() => prepareRelease(data, today));
	}
});
test("AT-ENG-01 scope verification, catalog and manual release permissions", () => {
	const paths = spawnSync("git", ["ls-files", ".github/workflows"], {
		encoding: "utf8",
	});
	assert.equal(paths.status, 0);
	const files = paths.stdout.trim().split("\n");
	assert.deepEqual(files, [
		".github/workflows/catalog-monitor.yml",
		".github/workflows/distribution.yml",
		".github/workflows/peer-check.yml",
		".github/workflows/release.yml",
		".github/workflows/verify.yml",
	]);
	for (const file of files) {
		const original = readFileSync(file, "utf8");
		const distribution = file.endsWith("/distribution.yml");
		const yaml = distribution
			? original.replace("      id-token: write", "")
			: original;
		assert.doesNotMatch(
			yaml,
			/pull_request_target|workflow_run|write-all|secrets\.|self-hosted|id-token: write|packages: write|persist-credentials: true/,
		);
		for (const step of yaml.matchAll(/uses:\s+(\S+)/g)) {
			if (
				distribution &&
				step[1] ===
					"sigstore/cosign-installer@6f9f17788090df1f26f669e9d70d6ae9567deba6"
			)
				continue;
			assert.match(step[1], /^actions\/(checkout|setup-node)@[a-f0-9]{40}$/);
		}
		assert.match(yaml, /persist-credentials: false/);
		if (distribution) {
			assert.match(
				original,
				/  registry:\n    needs: verify\n    environment: mcp-registry\n    runs-on: ubuntu-latest\n    timeout-minutes: 8\n    permissions:\n      contents: read\n      id-token: write\n    steps:/,
			);
			assert.doesNotMatch(
				yaml,
				/: write|schedule:|pull_request|push:|secrets|^  release:/m,
			);
			assert.match(yaml, /workflow_dispatch:/);
			assert.match(yaml, /github.event.repository.private == false/);
			assert.match(yaml, /github.actor == 'tgoliveira11'/);
			assert.match(yaml, /github.triggering_actor == 'tgoliveira11'/);
			assert.match(yaml, /github.ref == 'refs\/heads\/main'/);
			assert.match(yaml, /vars.ZC_DISTRIBUTION == 'enabled-v1'/);
			assert.match(
				yaml,
				/vars.ZC_DISTRIBUTION_POLICY == 'approved-zero-increment-v1'/,
			);
			assert.match(yaml, /scripts.distribution_gate/);
			continue;
		}
		if (file.endsWith("verify.yml")) assert.doesNotMatch(yaml, /: write/);
		else if (file.endsWith("peer-check.yml")) {
			assert.match(yaml, /workflow_dispatch:/);
			assert.match(yaml, /github.actor == 'tgoliveira11'/);
			assert.match(yaml, /github.triggering_actor == 'tgoliveira11'/);
			assert.match(yaml, /github.ref == 'refs\/heads\/main'/);
			assert.doesNotMatch(
				yaml,
				/: write|schedule:|pull_request|push:|secrets|--primary/,
			);
		} else if (file.endsWith("release.yml")) {
			assert.match(yaml, /workflow_dispatch:/);
			assert.match(yaml, /github.actor == 'tgoliveira11'/);
			assert.match(yaml, /github.ref == 'refs\/heads\/main'/);
			assert.doesNotMatch(
				yaml,
				/push:|schedule:|pull_request|--admin|npm publish|vercel/i,
			);
		} else {
			assert.match(yaml, /github.ref == 'refs\/heads\/main'/);
			assert.match(yaml, /contents: write/);
			assert.match(yaml, /pull-requests: write/);
			assert.match(yaml, /scripts\/propose_catalog\.py --publish/);
			assert.doesNotMatch(
				yaml,
				/gh pr (merge|review)|issues: write|--admin|--approve/,
			);
			assert.ok(
				yaml.indexOf("GH_TOKEN:") >
					yaml.indexOf("node --test test/references.test.ts"),
			);
			assert.match(yaml, /github.event.repository.private == false/);
			assert.doesNotMatch(yaml, /pull_request|issues: *\[/);
		}
	}
	assert.equal(
		readFileSync(".github/CODEOWNERS", "utf8")
			.split("\n")
			.filter((x) => x && !x.startsWith("#"))
			.join(""),
		"* @tgoliveira11",
	);

	const pkg = JSON.parse(readFileSync("package.json", "utf8"));
	assert.equal(pkg.private, true);
	for (const hook of [
		"preinstall",
		"install",
		"postinstall",
		"prepublish",
		"prepare",
		"deploy",
	]) {
		assert.equal(Object.hasOwn(pkg.scripts, hook), false);
	}
	const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
	for (const [id, entry] of Object.entries(lock.packages)) {
		if (!id) continue;
		assert.ok(
			entry &&
				typeof entry === "object" &&
				"resolved" in entry &&
				typeof entry.resolved === "string" &&
				new URL(entry.resolved).origin === "https://registry.npmjs.org",
		);
		assert.ok(
			"integrity" in entry &&
				typeof entry.integrity === "string" &&
				entry.integrity.startsWith("sha512-"),
		);
		assert.ok(!("hasInstallScript" in entry && entry.hasInstallScript));
	}
});

test("G1-D09 matching rules cannot bypass source holds", () => {
	const { digest, payload } = prepareRelease(fixtures(), today);
	const catalog = verifyRelease(payload, digest, today);
	assert.equal(catalog.synthetic, false);
	const p = catalog.plans[0],
		r = p.rules[0];
	for (const provider of ["Netlify", "Supabase", "Neon", "Cloudflare"]) {
		const { result } = callTool(
			{ ...catalog, plans: [{ ...p, provider }] },
			"estimate_quota",
			{
				scenarios: [
					{
						provider,
						usage: "1",
						metric: r.metric,
						unit: r.unit,
						scope: r.scope,
						window: r.window,
						plan_id: p.id,
						rule_id: r.id,
					},
				],
			},
		);
		assert.ok("queue_sha256" in result);
		const row = result.providers.find((x) => x.provider === provider);
		assert.equal(
			row?.basis,
			provider === "Cloudflare" ? "REVIEWED_LIMIT" : "UNKNOWN",
		);
		assert.equal(row?.remaining, provider === "Cloudflare" ? "122" : null);
	}
});

test("G1-D19 region markers remain discoverable without a geographic match", () => {
	for (const marker of ["unknown", "automatic", "not-applicable"]) {
		const d = fixtures();
		d.plans[0].regions = [marker];
		d.reviews[0].decision.digest = planDigest(d.plans[0]);
		const { payload, digest } = prepareRelease(d, today);
		const catalog = verifyRelease(payload, digest, today);
		for (const region of [marker, "us-east-1", undefined]) {
			const { result } = callTool(catalog, "find_free_services", {
				region,
				limit: 50,
			});
			assert.ok("plans" in result);
			assert.equal(
				result.plans.some((p) => p.id === "mock-0"),
				region === undefined,
			);
		}
		d.plans[0].regions.push("us-east-1");
		assert.throws(() => planDigest(d.plans[0]));
	}
});
test("G1-D20 explicit uncertainty preserves the reviewed limit and blocks balances", () => {
	for (const [aggregation, resetZone, window = "day"] of [
		["sum", "unknown", "hour"],
		["pending", "UTC"],
		["sum", "unknown"],
		["pending", "unknown"],
	]) {
		const d = fixtures();
		const p = d.plans[0],
			r = p.rules[0];
		Object.assign(r, { aggregation, resetZone, window });
		d.reviews[0].decision.digest = planDigest(p);
		const { payload, digest } = prepareRelease(d, today);
		const catalog = verifyRelease(payload, digest, today);
		const provider = "Cloudflare";
		assert.equal(catalog.synthetic, false);
		const plan = catalog.plans.find((x) => x.id === p.id);
		assert.ok(plan);
		const { result } = callTool(
			{ ...catalog, plans: [{ ...plan, provider }] },
			"estimate_quota",
			{
				scenarios: [
					{
						provider,
						metric: r.metric,
						scope: r.scope,
						window: r.window,
						unit: r.unit,
						usage: "1",
						plan_id: p.id,
						rule_id: r.id,
					},
				],
			},
		);
		assert.ok("queue_sha256" in result);
		const row = result.providers.find((x) => x.provider === provider);
		assert.equal(row?.basis, "REVIEWED_LIMIT");
		assert.equal(row?.limit, r.limit);
		assert.equal(row?.remaining, null);
		if (aggregation === "pending")
			assert.match(row?.notice ?? "", /Aggregation pending/);
		if (resetZone === "unknown")
			assert.match(row?.notice ?? "", /Reset time unknown/);
	}
	for (const field of ["aggregation", "resetZone"] as const) {
		const d = fixtures();
		Reflect.deleteProperty(d.plans[0].rules[0], field);
		d.reviews[0].decision.digest = planDigest(d.plans[0]);
		assert.throws(() => prepareRelease(d, today), /MISSING_RULE_SEMANTICS/);
	}
});

test("AT-CAT-01 coverage requires every candidate and rejects inconsistent ownership", () => {
	const q = ["GitHub", "Microsoft Azure", "Turso"].map((name) => ({
		name,
		mode: "licensed_source",
	}));
	const queue = [...q, { name: "Reference", mode: "reference_only" }];
	const plans = q.map((v) => ({ provider: v.name }));
	assert.deepEqual(candidateCoverage(queue, plans), {
		candidateProviders: 3,
		maximumOrganizations: 2,
	});
	assert.throws(
		() => candidateCoverage(queue, [plans[0], plans[1], plans[1]]),
		/MISSING_CANDIDATE/,
	);
	assert.throws(
		() => candidateCoverage([...queue, { ...q[0], name: "github" }], plans),
		/AMBIGUOUS_QUEUE/,
	);
	assert.throws(
		() => candidateCoverage(queue, [...plans, { provider: "Reference" }]),
		/INVALID_RESEARCH_SOURCE/,
	);
	const d = fixtures();
	for (const [i, name] of ["GitHub", "Microsoft Azure"].entries()) {
		d.plans[i].provider = name;
		d.policies[i].provider = name;
		d.reviews[i].decision.digest = planDigest(d.plans[i]);
	}
	assert.throws(() => prepareRelease(d, today), /CONFLICTING_ORGANIZATION/);
	d.policies[1].organizationId = d.reviews[1].decision.organizationId =
		d.policies[0].organizationId;
	assert.throws(() => prepareRelease(d, today), /INCOMPLETE_REVIEW/);
});

test("AT-CAT-07 long evidence pages fail safely and smaller pages retrieve every record", () => {
	const d = fixtures();
	for (const review of d.reviews)
		for (const field of review.fields) {
			field.attribution = "A".repeat(500);
			field.changes = "B".repeat(500);
		}
	const { payload, digest } = prepareRelease(d, today);
	const catalog = verifyRelease(payload, digest, today);
	assert.throws(
		() => callTool(catalog, "find_free_services", {}),
		/RESPONSE_TOO_LARGE/,
	);
	const ids = new Set<string>();
	let cursor: string | null = null;
	do {
		const { result } = callTool(catalog, "find_free_services", {
			limit: 3,
			cursor: cursor ?? undefined,
			snapshot: digest,
		});
		assert.ok("plans" in result);
		for (const p of result.plans) {
			assert.ok(!ids.has(p.id));
			ids.add(p.id);
		}
		cursor = result.next_cursor;
	} while (cursor);
	assert.equal(ids.size, 20);
});

test("ZC-259 release version replacement preserves MCP formatting across digit boundaries", () => {
	const { version } = JSON.parse(readFileSync("package.json", "utf8"));
	const source = readFileSync("src/mcp.ts", "utf8");
	assert.ok(source.includes(version));
	for (const next of [
		"1.9.0-rc.1",
		"1.10.0-rc.1",
		"1.10.0",
		"10.100.100-rc.123",
	]) {
		const input = source.replaceAll(version, next);
		const formatted = spawnSync(
			process.execPath,
			[
				"node_modules/@biomejs/biome/bin/biome",
				"format",
				"--stdin-file-path=src/mcp.ts",
			],
			{ input, encoding: "utf8" },
		);
		assert.equal(formatted.status, 0, formatted.stderr);
		assert.equal(formatted.stdout, input, next);
	}
});
