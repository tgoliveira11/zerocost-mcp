import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const canonical = "https://zerocost.tgoliveira11.tech/about";
const html = readFileSync("demo/public/about.html", "utf8");
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];

// Exercise the shipped inline script without a network, Google SDK or storage.
function visit({
	url = canonical,
	referrer = "",
	cookie = "",
	navigator = {},
	framed = false,
	source = scripts[0][1],
} = {}) {
	const requests = [];
	const clicks = new Map();
	const elements = new Map();
	function element(id) {
		if (!elements.has(id))
			elements.set(id, {
				addEventListener(event, listener) {
					assert.equal(event, "click");
					clicks.set(id, listener);
				},
			});
		return elements.get(id);
	}
	function intercept(tag) {
		assert.equal(tag.referrerPolicy, "no-referrer");
		requests.push(tag.src);
		tag.onload?.();
	}
	const context = {
		location: new URL(url),
		navigator,
		document: {
			referrer,
			cookie,
			getElementById: element,

			createElement(name) {
				assert.equal(name, "script");
				return {};
			},
			head: { appendChild: intercept },
		},
	};
	context.window = context;
	context.self = context;
	context.top = framed ? {} : context;
	assert.equal(scripts.length, 1);
	runInNewContext(source, context, { timeout: 1000 });
	return {
		requests,
		location: context.location,
		click(id) {
			if (!element(id).disabled) clicks.get(id)?.({ isTrusted: true });
		},
		commands: () =>
			Array.from(context.dataLayer ?? [], (item) => Array.from(item)),
	};
}

function silent(page) {
	assert.deepEqual(page.requests, []);
	assert.deepEqual(page.commands(), []);
}

test("The public overview never preloads Google or sends analytics after declining", () => {
	assert.match(html, /<div id="choice" hidden>/);
	assert.doesNotMatch(
		html,
		/<script[^>]+src=|<link[^>]+(?:preconnect|prefetch|preload)/i,
	);
	const page = visit();
	silent(page);
	page.click("decline");
	page.click("allow");
	silent(page);
});

test("Analytics is restricted to a clean canonical page without privacy signals", () => {
	for (const input of [
		...["?token=secret", "#private", "/", ".html", "/extra"].map((suffix) => ({
			url: canonical + suffix,
		})),
		{ url: "https://zerocost-mcp.vercel.app/about" },
		{ url: "http://zerocost.tgoliveira11.tech/about" },
		{ url: "https://zerocost.tgoliveira11.tech.evil.invalid/about" },
		{ url: "https://zerocost.tgoliveira11.tech/" },
		{ url: "https://zerocost.tgoliveira11.tech/mcp" },
		{ framed: true },
		{
			source: scripts[0][1].replace(
				/const id = "[^"]+";/,
				'const id = "invalid";',
			),
		},
		{ referrer: "https://example.org/private?token=secret" },
		{ cookie: "session=private" },
		{ navigator: { doNotTrack: "1" } },
		{ navigator: { globalPrivacyControl: true } },
	]) {
		const page = visit(input);
		page.click("allow");
		silent(page);
	}
});

test("A fragment added before consent disqualifies the view", () => {
	const page = visit();
	page.location.hash = "#sensitive";
	page.click("allow");
	silent(page);
});

test("A per-visit opt-in queues exactly one explicit page view", () => {
	const page = visit();
	silent(page);
	page.click("allow");
	page.click("allow");
	assert.equal(page.requests.length, 1);
	assert.match(
		page.requests[0],
		/^https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=G-[A-Z0-9]+$/,
	);
	const commands = page.commands();
	assert.deepEqual(
		commands.map(([name]) => name),
		["consent", "js", "config", "event"],
	);
	assert.equal(commands[0][1], "default");
	assert.deepEqual(
		{ ...commands[0][2] },
		{
			analytics_storage: "denied",
			ad_storage: "denied",
			ad_user_data: "denied",
			ad_personalization: "denied",
		},
	);
	const [, id, config] = commands[2];
	assert.equal(id, "G-ZMY45SF319");
	assert.equal(id, new URL(page.requests[0]).searchParams.get("id"));
	const fields = {
		page_location: canonical,
		page_referrer: "",
		page_title: "ZeroCost MCP",
	};
	assert.deepEqual(
		{ ...config },
		{
			...fields,
			send_page_view: false,
			allow_google_signals: false,
			allow_ad_personalization_signals: false,
			ads_data_redaction: true,
		},
	);
	assert.equal(commands[3][1], "page_view");
	assert.deepEqual({ ...commands[3][2] }, { ...fields, send_to: id });
	silent(visit());
});
