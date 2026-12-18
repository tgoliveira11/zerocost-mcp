import { toolBudget } from "../src/budgets.ts";
import {
	parseRelease,
	releaseView,
	shaOk,
	transition,
	validateRelease,
	validUntil,
} from "./handover.mjs";

import { debitPeer, parsePeer, validatePeer } from "./peers.mjs";

const peerHeader = { "x-peer-policy": "shared-v1" };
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

export function credentialsValid(env) {
	const roles = [env.OPS_TOKEN, env.OPS_OWNER];
	const finance = [env.FLEET_TOKEN, env.FLEET_READER, env.FLEET_OWNER];
	return (
		roles.every(
			(key) =>
				typeof key === "string" &&
				/^[a-f0-9]{64}$/.test(key) &&
				!finance.includes(key),
		) && roles[0] !== roles[1]
	);
}
function authorized(env, auth, reserve, compare) {
	return (
		credentialsValid(env) &&
		/^Bearer [a-f0-9]{64}$/.test(auth) &&
		compare(
			encoder.encode(auth.slice(7)),
			encoder.encode(reserve ? env.OPS_TOKEN : env.OPS_OWNER),
		)
	);
}

const response = (status, id, grant = false, peer = false, retry = 0) =>
	new Response(null, {
		status,
		headers: id
			? {
					...headers,
					[idHeader]: id,
					...(peer ? peerHeader : {}),
					...(retry ? { "x-peer-retry": String(retry) } : {}),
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

		const match =
			/^\/operations\/(init|status|pause|resume|check|handover\/(?:confirm|rollback|inspect)|reserve\/([a-z_]+))$/.exec(
				url.pathname,
			);
		const name = match?.[2];
		const action = name ? "reserve" : match?.[1].replace("handover/", "");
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
			(name ? !cap(name) || !/^[a-f0-9]{32}$/.test(id) : id !== null) ||
			!authorized(
				env,
				h.get("authorization"),
				!!name || action === "check",
				compare,
			)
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
		const command = parseRelease(action, h);
		const requestCommand = parsePeer(
			h,
			name ? { ...command, name, bundle: bundle === "1" } : command,
		);
		const peer = !!requestCommand.peer;
		const result = await execute(requestCommand);
		if (action === "check") {
			if (!Number.isSafeInteger(result?.until) || result.until < 0)
				return response(503);
			return new Response(null, {
				status: 204,
				headers: {
					...headers,
					...peerHeader,
					"x-valid-until": String(result.until),
				},
			});
		}
		if (name && result === 429)
			return response(429, peer ? id : undefined, false, peer);
		if (
			peer &&
			Number.isInteger(result?.peerRetry) &&
			result.peerRetry >= 1 &&
			result.peerRetry <= 60
		)
			return response(429, id, false, true, result.peerRetry);
		if (
			(action === "status" || action === "inspect") &&
			Number.isSafeInteger(result?.readAt)
		)
			return Response.json(result.state, {
				headers: { ...headers, "x-ledger-read-at": String(result.readAt) },
			});
		if (result === "bundled" && bundle === "1")
			return response(204, id, true, peer);
		if (result === 204 && action !== "status" && action !== "inspect")
			return response(204, id, false, peer);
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
		(s.version !== 1 && s.version !== 2) ||
		s.day !== dayOf(s.clock) ||
		now < s.clock ||
		typeof s.paused !== "boolean" ||
		!s.counts ||
		Object.getPrototypeOf(s.counts) !== Object.prototype ||
		Object.keys(s).length !== (s.version === 2 ? 7 : 6) ||
		JSON.stringify(s) !== raw
	)
		throw Error();
	if (s.version === 2) validateRelease(s.release, s.clock);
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

export function operate(storage, command, pin) {
	return storage.transactionSync(() => {
		const now = Date.now();
		const db = storage.sql;
		const { action, name } = command;
		validatePeer(command, now);
		if (action === "init") {
			if (!shaOk(pin) || pin !== command.sha) return 503;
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
		if (rollover)
			state = { ...state, ...empty(now, state.paused), version: state.version };
		const release = releaseView(state.release, pin);
		if (
			action === "preflight" ||
			(action === "stage" && command.expires !== undefined)
		) {
			const { expires, sha, candidate } = command;
			const seconds = Math.floor(now / 1000);
			if (
				state.paused ||
				!Number.isSafeInteger(expires) ||
				expires <= seconds ||
				expires > seconds + 900 ||
				!shaOk(sha) ||
				!shaOk(candidate) ||
				sha === candidate
			)
				return 503;
			// Disjoint receipt keys bind both steps to the same optional production SHA.
			// Bare SHAs preserve legacy receipts. No account data or proof is persisted.
			const production = command.production;
			if (production !== undefined && !shaOk(production)) return 503;
			const receipt = production === undefined ? sha : `${sha}|${production}`;
			const retry =
				release.previous === sha &&
				release.candidate === candidate &&
				["staged", "confirmed"].includes(release.phase);
			if (production !== undefined && production !== sha) {
				const recovery =
					release.phase === "rolled_back" &&
					release.previous === sha &&
					release.primary === sha &&
					release.candidate === production &&
					candidate !== production &&
					now >= release.expiresAt;
				if (!recovery && !retry) return 503;
				if (retry && production !== candidate) {
					// The original rolled-back SHA is no longer in the two live slots.
					// Require the previous receipt for this exact forward-recovery pair.
					const row = db.exec("SELECT old,next FROM dispatch WHERE id=1").one();
					if (row.old !== receipt || row.next !== candidate) return 503;
				}
			}
			if (action === "preflight") {
				if (
					!retry &&
					(release.primary !== sha ||
						release.phase === "staged" ||
						now < release.expiresAt)
				)
					return 503;
				db.exec(
					"CREATE TABLE IF NOT EXISTS dispatch (id INTEGER PRIMARY KEY CHECK(id=1), expiry INTEGER NOT NULL, old TEXT NOT NULL, next TEXT NOT NULL, spent INTEGER NOT NULL)",
				);
				const written = db.exec(
					"INSERT INTO dispatch VALUES(1,?,?,?,0) ON CONFLICT(id) DO UPDATE SET expiry=excluded.expiry,old=excluded.old,next=excluded.next,spent=0 WHERE dispatch.expiry<excluded.expiry AND (dispatch.expiry<=? OR dispatch.spent=1 OR (dispatch.old=excluded.old AND dispatch.next=excluded.next))",
					expires,
					receipt,
					candidate,
					seconds,
				).rowsWritten;
				return written === 1 ? 204 : 503;
			}
			if (
				db.exec(
					"UPDATE dispatch SET spent=1 WHERE id=1 AND expiry=? AND old=? AND next=? AND spent=0",
					expires,
					receipt,
					candidate,
				).rowsWritten !== 1
			)
				return 503;
		}
		if (action === "inspect") return { state: release, readAt: now };
		if (action === "check" || action === "reserve") {
			const until = validUntil(release, command.sha, now);
			if (state.paused || until === null) return 503;
			if (action === "check") return { until };
		}
		if (admin.has(action) && command.sha !== release.primary) return 503;
		let result = 204;
		if (["stage", "confirm", "rollback"].includes(action)) {
			if (state.paused && action !== "rollback") return 503;
			const next = transition(release, command, now);
			if (next === release) return 204;
			validateRelease(next, now);
			state.version = 2;
			state.release = next;
		} else if (action === "reserve") {
			const max = cap(name);
			if (!max || state.paused) return 503;
			const shared = !Object.hasOwn(independent, name);
			const used = state.counts[name] ?? 0;
			if (used >= max || (shared && state.tools >= pool)) return 429;
			if (command.peer) {
				const peerRetry = debitPeer(db, command, now);
				if (peerRetry) return { peerRetry };
			}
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
			const { day, clock, paused, tools, counts } = state;
			result = {
				state: {
					version: 1,
					day,
					clock: rollover ? now : clock,
					paused,
					tools,
					counts,
				},
				readAt: now,
			};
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
