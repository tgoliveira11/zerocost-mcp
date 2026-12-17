import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { listProviders, providerPlans } from "../src/provider-api.ts";
import { publicCatalog } from "../src/release.ts";

class ElementStub {
	children: ElementStub[] = [];
	textContent = "";
	value = "";
	hidden = false;
	disabled = false;
	href = "";
	rel = "";
	open = false;
	listeners = new Map<string, () => unknown>();
	append(...nodes: ElementStub[]) {
		this.children.push(...nodes);
	}
	replaceChildren(...nodes: ElementStub[]) {
		this.children = nodes;
	}
	get childElementCount() {
		return this.children.length;
	}
	addEventListener(type: string, fn: () => unknown) {
		this.listeners.set(type, fn);
	}
	removeEventListener(type: string) {
		this.listeners.delete(type);
	}
	setAttribute() {}
	querySelector() {
		return this;
	}
	focus() {}
}
const html = readFileSync("demo/public/providers.html", "utf8");
const script = html.split("<script>")[1].split("</script>")[0];
test("ZC-166 offline directory follows pinned pages, filters and renders references safely", async () => {
	const catalog = publicCatalog();
	const elements = new Map<string, ElementStub>();
	const get = (id: string) => {
		const e = elements.get(id) ?? new ElementStub();
		elements.set(id, e);
		return e;
	};
	let calls = 0;
	const context = {
		URL,
		URLSearchParams,
		queueMicrotask,
		document: { getElementById: get, createElement: () => new ElementStub() },
		fetch: async (path: string) => {
			const url = new URL(path, "https://example.invalid");
			const q = url.searchParams;
			calls++;
			const provider_id = url.pathname.split("/")[3];
			const args = {
				limit: Number(q.get("limit")),
				cursor: q.get("cursor") ?? undefined,
				snapshot: q.get("snapshot") ?? undefined,
			};
			if (args.cursor || provider_id)
				assert.equal(args.snapshot, catalog.digest);
			const result = provider_id
				? providerPlans(catalog, { ...args, provider_id })
				: listProviders(catalog, {
						...args,
						search: q.get("search") ?? undefined,
						category: q.get("category") ?? undefined,
					});
			return {
				ok: true,
				json: async () => ({ catalog_sha256: catalog.digest, result }),
			};
		},
	};
	await runInNewContext(script, context);
	for (let n = 0; n < 5 && !get("more").hidden; n++)
		await get("more").listeners.get("click")?.();
	assert.equal(calls, 5);
	assert.equal(get("cards").childElementCount, 56);
	assert.equal(get("more").hidden, true);
	get("search").value = "Grafana";
	await runInNewContext("browse(false)", context);
	assert.equal(get("cards").childElementCount, 1);
	const details = get("cards").children[0].children[2];
	details.open = true;
	details.listeners.get("toggle")?.();
	await new Promise<void>((resolve) => setImmediate(resolve));
	const plan = details.children[1].children[0];
	const actions = plan.children.at(-1);
	assert.equal(actions?.children[0].href, "/?plan=grafana-labs-sample");
	assert.equal(actions?.children[1].rel, "noopener noreferrer");
	assert.match(plan.children[1].textContent, /Review due/);
	const unsafe = runInNewContext(
		"planCard({id:'sample',name:'Sample',rules:[],source:{url:'javascript:bad',reviewDue:'2000-01-01'}})",
		context,
	);
	assert.equal(unsafe.children.at(-1).children.length, 1);
	assert.match(unsafe.children[2].textContent, /overdue/);
	get("category").value = "no-match";
	await runInNewContext("browse(false)", context);
	assert.match(get("status").textContent, /No matches/);
	assert.doesNotMatch(html, /innerHTML|onclick=/i);
	assert.match(html, /focus-visible/);
});
