import { slug, text } from "./catalog.ts";
import type { DiscoveryCatalog } from "./release.ts";

export type ProviderIdentity = readonly [
	id: string,
	name: string,
	originalPlan: string,
	...aliases: string[],
];
// ZC-162. Persist identifiers, never regenerate them from current display names.
// Keep historical names as aliases when changing a display name.
const directory: readonly ProviderIdentity[] = [
	["aiven", "Aiven", "aiven-sample"],
	["anon-li", "anon.li", "index-anon-li"],
	["aserto", "Aserto", "index-aserto-com"],
	["auth0", "Auth0", "index-auth0-com"],
	["aws", "AWS", "aws-sample"],
	["backblaze", "Backblaze", "backblaze-sample"],
	["bitbucket-pipelines", "Bitbucket Pipelines", "index-bitbucket-org"],
	["bugsnag", "Bugsnag", "index-bugsnag-com"],
	["circleci", "CircleCI", "index-circleci-com"],
	["clerk", "Clerk", "clerk-sample"],
	["cloudamqp", "CloudAMQP", "index-cloudamqp-com"],
	["cloudflare", "Cloudflare", "cloudflare-workers-free"],
	["cockroach-labs", "Cockroach Labs", "cockroach-labs-sample"],
	["codemagic", "Codemagic", "index-codemagic-io"],
	["convex", "Convex", "convex-sample"],
	["deno", "Deno", "deno-sample"],
	["descope", "Descope", "index-descope-com"],
	["digitalocean", "DigitalOcean", "digitalocean-sample"],
	["elastic-apm", "Elastic APM", "index-elastic-co"],
	["elastic-email", "Elastic Email", "index-elasticemail-com"],
	["emaillabs", "Emaillabs", "index-emaillabs-io"],
	["fairvalid", "FairValid", "index-fairvalid-com"],
	["fastly", "Fastly", "fastly-sample"],
	["firebase", "Firebase", "firebase-spark"],
	["fly-io", "Fly.io", "fly-io-sample"],
	["github", "GitHub", "github-free"],
	["gitlab", "GitLab", "gitlab-sample"],
	["google-app-engine", "Google App Engine", "index-cloud-google-com"],
	["grafana-labs", "Grafana Labs", "grafana-labs-sample"],
	["honeycomb", "Honeycomb", "honeycomb-sample"],
	["ibm-cloud", "IBM Cloud", "ibm-cloud-sample"],
	["koyeb", "Koyeb", "koyeb-sample"],
	["logbrew", "LogBrew", "index-logbrew-co"],
	["mailazy", "Mailazy", "index-mailazy-com"],
	["mailtrap", "Mailtrap", "index-mailtrap-io"],
	["microsoft-azure", "Microsoft Azure", "microsoft-azure-sample"],
	["mongodb", "MongoDB", "mongodb-sample"],
	["motomarks", "Motomarks", "index-motomarks-io"],
	["muscula", "Muscula", "index-muscula-com"],
	["neon", "Neon", "neon-free"],
	["netlify", "Netlify", "netlify-free"],
	["oracle-cloud", "Oracle Cloud", "oracle-always-free"],
	["posthog", "PostHog", "posthog-sample"],
	["postmark", "Postmark", "index-postmarkapp-com"],
	["pubnub", "PubNub", "index-pubnub-com"],
	["render", "Render", "render-free-web"],
	["resend", "Resend", "resend-sample"],
	["rollbar", "Rollbar", "index-rollbar-com"],
	["sendgrid", "SendGrid", "index-sendgrid-com"],
	["sentry", "Sentry", "sentry-sample"],
	["sparkpost", "SparkPost", "index-sparkpost-com"],
	["supabase", "Supabase", "supabase-free"],
	["turso", "Turso", "turso-free"],
	["upstash", "Upstash", "upstash-redis-free"],
	["vercel", "Vercel", "vercel-hobby"],
	["zuplo", "Zuplo", "index-zuplo-com"],
];
function compare(a: string, b: string) {
	return a < b ? -1 : a > b ? 1 : 0;
}
function key(name: string) {
	return text.parse(name).normalize("NFKC").toLowerCase();
}
function checkedSet(map: Map<string, string>, k: string, v: string) {
	if (map.has(k) && map.get(k) !== v)
		throw new Error("PROVIDER_IDENTITY_CONFLICT");
	map.set(k, v);
}
export type ProviderSummary = {
	provider_id: string;
	name: string;
	plan_ids: string[];
	plan_count: number;
	categories: string[];
	source_urls: string[];
};

export function providerIndex(
	catalog: DiscoveryCatalog,
	identities: readonly ProviderIdentity[] = directory,
): ProviderSummary[] {
	const names = new Map<string, string>(),
		aliases = new Map<string, string>(),
		plans = new Map<string, string>(),
		organizations = new Map<string, string>();
	if ("reference" in catalog) {
		for (const [id, name, original, ...other] of identities) {
			if (names.has(id)) throw new Error("PROVIDER_IDENTITY_CONFLICT");
			names.set(slug.parse(id), name);
			for (const label of [name, ...other]) checkedSet(aliases, key(label), id);
			checkedSet(plans, slug.parse(original), id);
		}
	}
	const groups = new Map<
		string,
		{ ids: string[]; capabilities: Set<string>; sources: Set<string> }
	>();
	const seen = new Set<string>();
	for (const plan of catalog.plans) {
		if (seen.has(plan.id)) throw new Error("DUPLICATE_PLAN");
		seen.add(plan.id);
		const label = key(plan.provider);
		let id: string;
		if ("reference" in catalog) {
			const known = aliases.get(label);
			if (!known) throw new Error("UNMAPPED_PROVIDER");
			id = known;
			checkedSet(plans, plan.id, id);
		} else if (catalog.synthetic) {
			id = slug.parse(label.replace(/[^a-z0-9]+/g, "-"));
			checkedSet(names, id, plan.provider);
		} else {
			if (!("review" in plan)) throw new Error("UNMAPPED_PROVIDER");
			const d = plan.review.decision;
			id = d.providerId;
			checkedSet(organizations, id, d.organizationId);
			checkedSet(aliases, label, id);
			const previous = names.get(id);
			if (!previous || compare(plan.provider, previous) < 0)
				names.set(id, plan.provider);
		}
		const group = groups.get(id) ?? {
			ids: [] as string[],
			capabilities: new Set<string>(),
			sources: new Set<string>(),
		};
		group.ids.push(plan.id);
		for (const c of plan.capabilities) group.capabilities.add(c);
		group.sources.add(plan.source.url);
		groups.set(id, group);
	}
	return [...groups.keys()].sort(compare).map((provider_id) => {
		const g = groups.get(provider_id);
		const name = names.get(provider_id);
		if (!g || !name) throw new Error("UNMAPPED_PROVIDER");
		return {
			provider_id,
			name,
			plan_ids: g.ids.sort(compare),
			plan_count: g.ids.length,
			categories: [...g.capabilities].sort(compare),
			source_urls: [...g.sources].sort(compare),
		};
	});
}
