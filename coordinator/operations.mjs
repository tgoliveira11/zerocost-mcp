import { toolBudget } from "../src/budgets.ts";

const independent = { control: 2000, health: 1000, export: 12000 };
const limits = { read: 1500, quota: 750, validate: 400, design: 150 };
const pool = 8000;
const admin = new Set(["init", "status", "resume", "pause"]);
const idHeader = "x-reservation-id";
const headers = { "cache-control": "no-store" };
const encoder = new TextEncoder();

function cap(name) {
	if (Object.hasOwn(independent, name)) return independent[name];
	const budget = toolBudget(name);
	return budget && limits[budget.category];
}

function authorized(env, auth, reserve, compare) {
	const roles = [env.OPS_TOKEN, env.OPS_OWNER];
	const finance = [env.FLEET_TOKEN, env.FLEET_READER, env.FLEET_OWNER];
	return (
		roles.every(
			(key) =>
				typeof key === "string" &&
				/^[a-f0-9]{64}$/.test(key) &&
				!finance.includes(key),
		) &&
		roles[0] !== roles[1] &&
		/^Bearer [a-f0-9]{64}$/.test(auth) &&
		compare(
			encoder.encode(auth.slice(7)),
			encoder.encode(reserve ? roles[0] : roles[1]),
		)
	);
}

const response = (status, id, grant = false) =>
	new Response(null, {
		status,
		headers: id
			? {
					...headers,
					[idHeader]: id,
					...(grant ? { "x-export-granted": "1" } : {}),
				}
			: headers,
	});

export async function operations(
	request,
	env,
	execute,
	compare = (a, b) => crypto.subtle.timingSafeEqual(a, b),
) {
	try {
		const url = new URL(request.url);
		const h = request.headers;
		const sha = h.get("x-release-sha");
		const match =
			/^\/operations\/(init|status|pause|resume|reserve\/([a-z_]+))$/.exec(
				url.pathname,
			);
		const name = match?.[2];
		const id = h.get(idHeader);
		const bundle = h.get("x-reserve-export");
		if (
			!match ||
			url.origin !== "https://zerocost-fleet.tgoliveira11.workers.dev" ||
			(bundle !== null && (bundle !== "1" || !name || !toolBudget(name))) ||
			url.href !== url.origin + url.pathname ||
			request.method !== "POST" ||
			(h.get("content-length") ?? "0") !== "0" ||
			h.has("transfer-encoding") ||
			h.has("content-encoding") ||
			h.has("cookie") ||
			h.has("proxy-authorization") ||
			!(/^[a-f0-9]{40}$/.test(sha) && sha === env.OPS_SHA) ||
			(name ? !cap(name) || !/^[a-f0-9]{32}$/.test(id) : id !== null) ||
			!authorized(env, h.get("authorization"), !!name, compare)
		)
			return response(503);
		if (request.body !== null) {
			if (h.get("content-length") !== "0") return response(503);
			const reader = request.body.getReader();
			try {
				if (!(await reader.read()).done) return response(503);
			} finally {
				reader.releaseLock();
			}
		}
		// Every successful attempt is charged, including retries. Never persist the correlation ID.
		const result = await execute(
			name
				? { action: "reserve", name, bundle: bundle === "1" }
				: { action: match[1] },
		);
		if (name && result === 429) return response(429);
		if (match[1] === "status" && Number.isSafeInteger(result?.readAt))
			return Response.json(result.state, {
				headers: { ...headers, "x-ledger-read-at": String(result.readAt) },
			});
		if (result === "bundled" && bundle === "1") return response(204, id, true);
		if (result === 204 && match[1] !== "status") return response(204, id);
	} catch {
		/* No logs or retries. */
	}
	return response(503);
}

function dayOf(timestamp) {
	if (!Number.isSafeInteger(timestamp) || timestamp < 0) throw Error();
	return new Date(timestamp).toISOString().slice(0, 10);
}

function empty(clock, paused) {
	return { version: 1, day: dayOf(clock), clock, paused, tools: 0, counts: {} };
}

function decode(raw, now) {
	const s = JSON.parse(raw);
	if (
		s.version !== 1 ||
		s.day !== dayOf(s.clock) ||
		now < s.clock ||
		typeof s.paused !== "boolean" ||
		!s.counts ||
		Object.getPrototypeOf(s.counts) !== Object.prototype ||
		Object.keys(s).length !== 6 ||
		JSON.stringify(s) !== raw
	)
		throw Error();
	let tools = 0;
	for (const [name, count] of Object.entries(s.counts)) {
		const max = cap(name);
		if (!max || !Number.isSafeInteger(count) || count < 1 || count > max)
			throw Error();
		if (!Object.hasOwn(independent, name)) tools += count;
	}
	if (tools !== s.tools || tools > pool) throw Error();
	return s;
}

export function operate(storage, command) {
	return storage.transactionSync(() => {
		const now = Date.now();
		const db = storage.sql;
		const { action, name } = command;
		if (action === "init") {
			db.exec(
				"CREATE TABLE operations (id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL)",
			);
			db.exec(
				"INSERT INTO operations VALUES(1, ?)",
				JSON.stringify(empty(now, true)),
			);
			return 204;
		}
		const raw = db.exec("SELECT state FROM operations WHERE id=1").one().state;
		let state = decode(raw, now);
		const rollover = state.day !== dayOf(now);
		if (rollover) state = empty(now, state.paused);
		let result = 204;
		if (action === "reserve") {
			const max = cap(name);
			if (!max || state.paused) return 503;
			const shared = !Object.hasOwn(independent, name);
			const used = state.counts[name] ?? 0;
			if (used >= max || (shared && state.tools >= pool)) return 429;
			state.counts[name] = used + 1;
			if (shared) state.tools++;
			if (
				shared &&
				command.bundle === true &&
				(state.counts.export ?? 0) < independent.export
			) {
				state.counts.export = (state.counts.export ?? 0) + 1;
				result = "bundled";
			}
		} else if (!admin.has(action)) throw Error();
		else if (action === "status") {
			result = { state, readAt: now };
			if (!rollover) return result;
		} else state.paused = action === "pause";
		state.clock = now;
		if (
			db.exec("UPDATE operations SET state=? WHERE id=1", JSON.stringify(state))
				.rowsWritten !== 1
		)
			throw Error();
		return result;
	});
}
