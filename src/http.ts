import { once } from "node:events";
import {
	createServer as httpServer,
	type IncomingMessage,
	type ServerResponse,
} from "node:http";
import { createMcpHandler } from "@modelcontextprotocol/server";
import {
	admission,
	instanceSecret,
	peerKey,
	platformAddress,
	platformPeerKey,
	rpcOperation,
} from "./admission.ts";
import { toolBudget } from "./budgets.ts";
import { concurrency } from "./concurrency.ts";
import { callTool, DiscoveryError } from "./discovery.ts";
import {
	fleetConfigured,
	operationsMode,
	reserve,
	reserveOperation,
	serviceKind,
	sharedPeer,
} from "./fleet.ts";
import { canCountCall, settleBundle } from "./hosted-metrics.ts";
import { serverFor } from "./mcp.ts";
import { loadActiveCatalog, publicCatalog } from "./release.ts";
import { observe, observeRejection } from "./telemetry.ts";
import { matches, validator } from "./validators.ts";

type Guard = { allows(operation: string): boolean };
function permitted(guard: Guard, operation: string) {
	try {
		const decision = guard.allows(operation);
		if (decision === true) return true;
		// A malformed asynchronous guard can never authorize a request.
		if (typeof decision !== "boolean")
			void Promise.resolve(decision).catch(() => {});
	} catch {
		/* Fail closed without exposing the cause. */
	}
	return false;
}
const host = "127.0.0.1";
// A hosted handler reaches this branch after verifying the production environment and ref.
// The platform's preferred production URL can change when a domain is attached.
function acceptsAuthority(authority: string) {
	if (
		process.env.VERCEL === "1" &&
		(authority === "zerocost-mcp.vercel.app" ||
			authority === "zerocost.tgoliveira11.tech")
	)
		return true;
	return (
		authority === process.env.VERCEL_URL ||
		authority === process.env.VERCEL_PROJECT_PRODUCTION_URL
	);
}
const bodyLimit = 65536;
export const postRoutes = new Map([
	["/v1/quota", "estimate_quota"],
	["/v1/validate", "validate_architecture"],
	["/v1/capacity", "estimate_free_capacity"],
	["/v1/bottlenecks", "find_bottlenecks"],
	["/v1/threshold", "estimate_cost_threshold"],
	["/v1/design", "design_zero_cost_stack"],
	["/v1/compare", "compare_architectures"],
	["/v1/deployment-plan", "generate_deployment_plan"],
	["/v1/change-impact", "assess_change_impact"],
	["/v1/inspect", "inspect_repository"],
]);

function send(res: ServerResponse, status: number, result: unknown) {
	res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
	res.end(JSON.stringify(result));
}
function fail(res: ServerResponse, status: number, error: string) {
	const target = res.req?.url;
	observeRejection(
		target === "/mcp" || target?.startsWith("/mcp?") ? "mcp" : "rest",
		status,
	);
	if (status === 413) res.setHeader("Connection", "close");
	send(res, status, { error });
}
function query(params: URLSearchParams) {
	const args: Record<string, unknown> = Object.create(null);
	for (const [key, value] of params) {
		if (key === "capabilities") {
			args.capabilities ??= params.getAll(key);
			continue;
		}
		if (
			Object.hasOwn(args, key) ||
			["plan_id", "planId", "provider_id"].includes(key)
		)
			throw new DiscoveryError("INVALID_INPUT");
		if (key === "limit" && /^[1-9][0-9]*$/.test(value))
			args[key] = Number(value);
		else if (
			["commercial", "card", "trial", "overage"].includes(key) &&
			["true", "false"].includes(value)
		)
			args[key] = value === "true";
		else args[key] = value;
	}
	return args;
}
async function receive(req: IncomingMessage) {
	let size = 0;
	const parts: Buffer[] = [];
	for await (const chunk of req.iterator({ destroyOnReturn: false })) {
		size += chunk.length;
		if (size > bodyLimit) throw new DiscoveryError("REQUEST_TOO_LARGE");
		parts.push(chunk);
	}
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(
			Buffer.concat(parts),
		);
	} catch {
		throw new SyntaxError();
	}
}
async function operationGate(
	res: ServerResponse,
	name: string,
	direct = false,
) {
	const address = direct ? platformAddress(res.req) : null;
	const peer = address ? sharedPeer(address) : undefined;
	if (direct && !peer) {
		settleBundle(false);
		fail(res, 503, "RESOURCE_LIMIT_USE_OFFLINE_CLI");
		return false;
	}
	const bundle = !!toolBudget(name) && canCountCall();
	const result = await reserveOperation(name, bundle, peer);
	if (peer && (result.status === 204 || result.peerRetry !== undefined)) {
		res.setHeader("X-Quota-Scope", "shared-v1");
		res.setHeader("X-Quota-Release", process.env.VERCEL_GIT_COMMIT_SHA ?? "");
	}
	// A denied service grant has no export debit. Never retry an ambiguous debit.
	if ((bundle && result.status === 204) || result.status === 503)
		settleBundle(result.exportGranted);
	if (result.status === 204) return true;
	if (result.status === 429) {
		res.setHeader(
			"Retry-After",
			result.peerRetry ??
				Math.ceil((86400000 - (Date.now() % 86400000)) / 1000),
		);
		fail(res, 429, "RATE_LIMITED");
	} else fail(res, 503, "RESOURCE_LIMIT_USE_OFFLINE_CLI");
	return false;
}
async function handle(
	req: IncomingMessage,
	res: ServerResponse,
	mcp: ReturnType<typeof createMcpHandler>,
	remote: boolean,
	charge: (tool: string) => number,
	direct: boolean,
	guard?: Guard,
) {
	const authority = remote
		? req.headers.host
		: `${host}:${req.socket.localPort}`;
	const origin = (remote ? "https://" : "http://") + authority;
	if (remote && (!authority || !acceptsAuthority(authority)))
		return fail(res, 403, "FORBIDDEN");
	const load = remote ? publicCatalog : loadActiveCatalog;
	const headers = req.headers;
	if (
		(!remote && req.socket.remoteAddress !== host) ||
		headers.host !== authority ||
		req.headersDistinct.host?.length !== 1 ||
		(req.headersDistinct.origin?.length ?? 0) > 1 ||
		(headers.origin !== undefined && headers.origin !== origin) ||
		headers.authorization !== undefined ||
		headers["proxy-authorization"] !== undefined ||
		headers.cookie !== undefined
	)
		return fail(res, 403, "FORBIDDEN");
	const raw = req.url ?? "";
	if (!/^\/[a-zA-Z0-9/-]*(?:\?[^#]*)?$/.test(raw) || raw.startsWith("//"))
		return fail(res, 400, "INVALID_INPUT");
	const url = new URL(origin + raw);
	const path = url.pathname;
	const rpc = path === "/mcp";
	const tool = postRoutes.get(path);
	const provider = /^\/v1\/providers\/([a-z0-9-]+)(\/plans)?$/.exec(path);
	const lookup = provider
		? provider[2]
			? "list_provider_plans"
			: "get_provider"
		: path === "/v1/providers"
			? "list_providers"
			: path === "/v1/catalog/coverage"
				? "get_catalog_coverage"
				: undefined;
	const plan = /^\/v1\/plans\/([a-z0-9-]+)(\/changes)?$/.exec(path);
	// Vercel rewrites can append the matched path parameter to the query.
	if (
		remote &&
		(plan || provider) &&
		url.searchParams.getAll("id").length === 1 &&
		url.searchParams.get("id") === (plan ?? provider)?.[1]
	)
		url.searchParams.delete("id");
	const health = path === "/healthz" || path === "/readyz";
	if (
		!rpc &&
		!tool &&
		!plan &&
		!lookup &&
		!health &&
		path !== "/v1/catalog/status" &&
		path !== "/v1/plans"
	)
		return fail(res, 404, "NOT_FOUND");
	const isPost = rpc || !!tool;
	if (req.method !== (isPost ? "POST" : "GET")) {
		res.setHeader("Allow", isPost ? "POST" : "GET");
		return fail(res, 405, "METHOD_NOT_ALLOWED");
	}
	if ((health || isPost) && url.search) return fail(res, 400, "INVALID_INPUT");
	if (Number(headers["content-length"]) > bodyLimit)
		return fail(res, 413, "REQUEST_TOO_LARGE");
	if (headers["content-encoding"] !== undefined)
		return fail(res, 415, "UNSUPPORTED_MEDIA_TYPE");
	if (
		!isPost &&
		(headers["transfer-encoding"] || Number(headers["content-length"]) > 0)
	)
		return fail(res, 400, "INVALID_INPUT");
	if (health) {
		if (remote && operationsMode() && !(await operationGate(res, "health")))
			return;
		if (path === "/readyz") load();
		return send(res, 200, { ok: true });
	}
	if (
		isPost &&
		(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
			headers["content-type"] ?? "",
		) ||
			req.headersDistinct["content-type"]?.length !== 1)
	)
		return fail(res, 415, "UNSUPPORTED_MEDIA_TYPE");
	const body = isPost ? await receive(req) : "";
	const name =
		lookup ??
		tool ??
		(plan
			? plan[2]
				? "get_plan_changes"
				: "get_plan"
			: path === "/v1/plans"
				? "find_free_services"
				: "get_catalog_status");
	const operation = rpc ? rpcOperation(body) : name;
	if (
		(guard && !permitted(guard, operation)) ||
		(remote &&
			fleetConfigured() &&
			!operationsMode() &&
			!(await reserve(serviceKind(operation))))
	)
		return fail(res, 503, "RESOURCE_LIMIT_USE_OFFLINE_CLI");
	const retry = charge(operation);
	if (retry) {
		res.setHeader("Retry-After", retry);
		return fail(res, 429, "RATE_LIMITED");
	}
	if (remote && operationsMode()) {
		let key = operation;
		if (rpc) {
			const message = JSON.parse(body);
			if (message?.method !== "tools/call") key = "control";
			else if (
				typeof message.params?.name !== "string" ||
				!toolBudget(operation)
			)
				return fail(res, 400, "INVALID_INPUT");
		}
		if (!(await operationGate(res, key, direct))) return;
	}
	if (rpc) {
		const webHeaders = new Headers();
		for (const [name, value] of Object.entries(headers)) {
			if (
				typeof value === "string" &&
				(name.startsWith("mcp-") ||
					["accept", "content-type", "origin", "last-event-id"].includes(name))
			)
				webHeaders.set(name, value);
		}
		const response = await mcp.fetch(
			new Request(url, {
				method: "POST",
				headers: webHeaders,
				body,
				signal: AbortSignal.timeout(15000),
			}),
		);
		const bytes = Buffer.from(await response.arrayBuffer());
		if (bytes.length > 1024 * 1024) return fail(res, 413, "RESPONSE_TOO_LARGE");
		for (const [key, value] of response.headers)
			if (key === "content-type" || key.startsWith("mcp-"))
				res.setHeader(key, value);
		res.writeHead(response.status);
		res.end(bytes);
		return;
	}
	const args = tool ? JSON.parse(body) : query(url.searchParams);
	if (provider) args.provider_id = provider[1];
	if (plan) args[plan[2] ? "planId" : "plan_id"] = plan[1];
	const catalog = load();
	const report = observe("rest", name, () => callTool(catalog, name, args));
	if (!isPost && (remote || catalog.synthetic)) {
		const tag = validator(path, url.searchParams, report);
		res.setHeader("Cache-Control", "private, no-cache");
		res.setHeader("ETag", tag);
		if (matches(headers["if-none-match"], tag)) {
			res.writeHead(304);
			res.end();
			return;
		}
	}
	send(res, 200, report);
}
function makeHandler(
	remote: boolean,
	limits: Parameters<typeof admission>[0] = {},
	guard?: Guard,
	direct = false,
) {
	const mcp = createMcpHandler(
		() => serverFor(remote ? publicCatalog : loadActiveCatalog, "mcp"),
		{
			responseMode: "json",
			maxSubscriptions: 0,
			maxRequestBodySize: bodyLimit,
			logger: {},
		},
	);
	const reserve = concurrency();
	const policy = admission(limits),
		secret = instanceSecret();
	const serve = async (req: IncomingMessage, res: ServerResponse) => {
		res.setHeader("Cache-Control", "no-store");
		res.setHeader("X-Content-Type-Options", "nosniff");
		if (remote && !validDeployment(direct))
			return fail(res, 503, "SERVICE_UNAVAILABLE");
		const wait = policy.request();
		if (wait) {
			res.setHeader("Retry-After", wait);
			return fail(res, 429, "RATE_LIMITED");
		}
		const key = direct ? platformPeerKey(req, secret) : peerKey(req, secret);
		if (key === null) return fail(res, 403, "FORBIDDEN");
		const release = reserve(key);
		if (!release) {
			res.setHeader("Retry-After", 1);
			return fail(res, 429, "CONCURRENCY_LIMITED");
		}
		try {
			await handle(
				req,
				res,
				mcp,
				remote,
				// The shared UTC window replaces the default instance-relative peer
				// window. Retain the independent request cap, concurrency and any stricter
				// explicitly injected local limits.
				(tool) =>
					direct && operationsMode() && Object.keys(limits).length === 0
						? 0
						: policy.tool(key, tool),
				direct,
				guard,
			);
		} catch (error) {
			if (res.headersSent) {
				res.destroy();
				return;
			}
			if (error instanceof SyntaxError) return fail(res, 400, "INVALID_INPUT");
			if (error instanceof DiscoveryError) {
				const status = [
					"PLAN_NOT_FOUND",
					"PROVIDER_NOT_FOUND",
					"SNAPSHOT_NOT_FOUND",
				].includes(error.message)
					? 404
					: error.message.endsWith("_TOO_LARGE")
						? 413
						: 422;
				return fail(res, status, error.message);
			}
			fail(res, 503, "SERVICE_UNAVAILABLE");
		} finally {
			release();
		}
	};
	return { serve, close: () => mcp.close() };
}
// Only trusted operator code can configure controls. No request option.
export function createHostedHandler({
	limits = {},
	guard,
	directVercel = false,
}: {
	limits?: Parameters<typeof admission>[0];
	guard?: Guard;
	directVercel?: boolean;
} = {}) {
	if (
		typeof directVercel !== "boolean" ||
		(directVercel && !validDeployment(true))
	)
		throw Error("UNVERIFIED_INGRESS");
	if (guard !== undefined && (!guard || typeof guard.allows !== "function"))
		throw Error("INVALID_GUARD");
	return makeHandler(true, limits, guard, directVercel);
}
function validDeployment(direct: boolean) {
	const { VERCEL, VERCEL_ENV, VERCEL_GIT_COMMIT_REF, VERCEL_GIT_COMMIT_SHA } =
		process.env;
	if (
		!direct &&
		[VERCEL, VERCEL_ENV, VERCEL_GIT_COMMIT_REF, VERCEL_GIT_COMMIT_SHA].every(
			(value) => value === undefined,
		)
	)
		return true;
	return (
		VERCEL === "1" &&
		VERCEL_ENV === "production" &&
		VERCEL_GIT_COMMIT_REF === "vercel-production" &&
		(!direct || /^[0-9a-f]{40}$/.test(VERCEL_GIT_COMMIT_SHA ?? ""))
	);
}
let deployedDirect: boolean | undefined;
let deployment: ReturnType<typeof makeHandler> | undefined;
export function hosted(req: IncomingMessage, res: ServerResponse) {
	const setting = process.env.ZEROCOST_PEER_POLICY;
	if (setting !== undefined && setting !== "direct-vercel-v1")
		return fail(res, 503, "SERVICE_UNAVAILABLE");
	const directVercel = setting === "direct-vercel-v1";
	if (directVercel && !validDeployment(true))
		return fail(res, 503, "SERVICE_UNAVAILABLE");
	if (deployment && deployedDirect !== directVercel)
		return fail(res, 503, "SERVICE_UNAVAILABLE");
	deployedDirect = directVercel;
	deployment ??= createHostedHandler({ directVercel });
	return deployment.serve(req, res);
}
export async function startHttp(
	port = 0,
	limits: Parameters<typeof admission>[0] = {},
	guard?: Guard,
) {
	if (!Number.isInteger(port) || port < 0 || port > 65535)
		throw new RangeError("INVALID_PORT");
	const mcp = makeHandler(false, limits, guard);
	const server = httpServer(
		{
			maxHeaderSize: 16384,
			requestTimeout: 15000,
			headersTimeout: 10000,
			keepAliveTimeout: 3000,
		},
		mcp.serve,
	);
	// Keep the byte cap, but never silently drop security headers after a field count.
	server.maxHeadersCount = 0;
	server.maxConnections = 32;
	server.setTimeout(15000);
	server.on("close", () => void mcp.close());
	server.listen(port, host);
	await once(server, "listening");
	return server;
}
if (import.meta.main) await startHttp(8787);
