import { z } from "zod";
import { slug } from "./catalog.ts";
import type { DiscoveryCatalog } from "./release.ts";
import { evaluate, evaluation, snapshot, workload } from "./validation.ts";

const allowed = new Set([
	"package.json",
	"package-lock.json",
	"vercel.json",
	"wrangler.toml",
	"wrangler.json",
	"Dockerfile",
	"docker-compose.yml",
	"compose.yaml",
	"main.tf",
	"cdk.json",
]);
export function safePath(path: string) {
	return allowed.has(path);
}
function parseJson(text: string): Record<string, unknown> {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		throw new RangeError("INVALID_MANIFEST");
	}
	if (!data || typeof data !== "object" || Array.isArray(data))
		throw new RangeError("INVALID_MANIFEST");
	const stack: [object, number][] = [[data, 0]];
	let count = 0;
	while (stack.length) {
		const pair = stack.pop();
		if (!pair) break;
		const [obj, depth] = pair;
		if (depth > 20) throw new RangeError("DEPTH_LIMIT");
		for (const [key, v] of Object.entries(obj)) {
			if (
				++count > 2048 ||
				["__proto__", "constructor", "prototype"].includes(key)
			)
				throw new RangeError("INVALID_MANIFEST");
			if (v && typeof v === "object") stack.push([v, depth + 1]);
		}
	}
	return data as Record<string, unknown>;
}
const file = z.strictObject(
	{
		path: z.string().max(64).refine(safePath),
		content: z
			.string()
			.max(16384)
			.refine((s) => Buffer.byteLength(s) <= 16384 && !s.includes("\0")),
	},
	{ error: "INVALID_INPUT" },
);
export const inspectInput = z.strictObject(
	{
		snapshot,
		files: z
			.array(file)
			.min(1)
			.max(12)
			.refine(
				(fs) =>
					new Set(fs.map((f) => f.path)).size === fs.length &&
					fs.reduce((n, f) => n + Buffer.byteLength(f.content), 0) <= 49152,
			),
		workload: workload.optional(),
	},
	{ error: "INVALID_INPUT" },
);
const component = z.strictObject({
	path: z.string(),
	line: z.int().positive().nullable(),
	capability: slug,
	confidence: z.enum(["hint", "declared"]),
	planIds: z.array(slug),
});
export const inspectOutput = z.strictObject({
	status: z.literal("UNKNOWN"),
	components: z.array(component),
	missing: z.array(z.string()),
	validation: evaluation.nullable(),
	assumptions: z.array(z.string()),
});
const packages = new Map([
	["next", "web"],
	["react", "web"],
	["express", "api"],
	["fastify", "api"],
	["pg", "postgres"],
	["@supabase/supabase-js", "postgres"],
	["firebase", "document-database"],
	["wrangler", "serverless"],
	["@clerk/nextjs", "authentication"],
	["resend", "transactional-email"],
	["@aws-sdk/client-s3", "storage"],
]);
export function inspect(
	catalog: DiscoveryCatalog,
	input: z.infer<typeof inspectInput>,
): z.infer<typeof inspectOutput> {
	const components: z.infer<typeof component>[] = [];
	const missing = new Set([
		"verify-deployment-topology",
		"verify-plan-selection",
		"confirm-regions-and-billing",
	]);
	if (!input.workload)
		missing.add("supply-usage-and-existing-account-consumption");
	for (const { path, content: raw } of [...input.files].sort((a, b) =>
		a.path.localeCompare(b.path),
	)) {
		const content = raw.replace(/^\uFEFF/, "");
		function keyLine(name: string) {
			const matches = Array.from(
				content.matchAll(/"(?:\\.|[^"\\])*"(?=\s*:)/g),
			).filter((m) => JSON.parse(m[0]) === name);
			const key = matches[0];
			return matches.length === 1 && key
				? content.slice(0, key.index).split(/\r?\n/).length - 1
				: -1;
		}
		const lines = content.split(/\r?\n/);
		const found = new Set<string>();
		function add(
			capability: string,
			index: number,
			confidence: "hint" | "declared" = "hint",
		) {
			if (found.has(capability)) return;
			found.add(capability);
			const planIds = catalog.plans
				.filter((p) => p.capabilities.includes(capability))
				.map((p) => p.id)
				.sort()
				.slice(0, 10);
			components.push({
				path,
				line: index < 0 ? null : index + 1,
				capability,
				confidence,
				planIds,
			});
		}
		if (path.endsWith(".json")) {
			const data = parseJson(content);
			if (path.startsWith("package")) {
				const root =
					path === "package-lock.json"
						? (
								data.packages as
									| Record<string, Record<string, unknown>>
									| undefined
							)?.[""]
						: data;
				for (const field of [
					"dependencies",
					"devDependencies",
					"optionalDependencies",
				]) {
					const deps = root?.[field];
					if (!deps || typeof deps !== "object" || Array.isArray(deps))
						continue;
					for (const [name, cap] of packages)
						if (Object.hasOwn(deps, name)) add(cap, keyLine(name));
				}
			} else if (path === "vercel.json") {
				add("web", 0);
				if (Object.hasOwn(data, "functions"))
					add("serverless", keyLine("functions"), "declared");
			} else if (path === "wrangler.json") add("serverless", 0);
			else missing.add("dynamic-cdk-unknown");
		} else {
			for (const [i, line] of lines.entries()) {
				if (path === "wrangler.toml" && /^\s*(name|main)\s*=/.test(line))
					add("serverless", i);
				if (path === "Dockerfile" && /^\s*FROM\s+/i.test(line))
					add("container", i, "declared");
				if (path.endsWith("yml") || path.endsWith("yaml")) {
					if (/^services:\s*/.test(line)) add("container", i);
					if (/^\s+image:\s*["']?postgres(?:[:@\s]|$)/.test(line))
						add("postgres", i);
				}
				if (path === "main.tf") {
					if (/^\s*resource\s+"aws_lambda_function"/.test(line))
						add("serverless", i);
					if (/^\s*resource\s+"aws_s3_bucket"/.test(line)) add("storage", i);
					if (/\$\{|\b(module|for_each|count|var|local)\b/.test(line))
						missing.add("dynamic-terraform-unknown");
				}
			}
		}
		if (!found.size) missing.add(path + ":no-static-mapping");
	}
	const validation = input.workload ? evaluate(catalog, input.workload) : null;
	return {
		status: "UNKNOWN",
		components,
		missing: [...missing].sort(),
		validation,
		assumptions: [
			"Static hints only. Optional validation applies only to the supplied workload. Confirm provider information before use.",
		],
	};
}
