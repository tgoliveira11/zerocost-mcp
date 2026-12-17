// ZC-155 / ZC-244. No caller controls the object name, clock, SQL or action.
const routes = new Map([
	["/reserve/read", ["FLEET_TOKEN", "reserve", "read"]],
	["/reserve/other", ["FLEET_TOKEN", "reserve", "other"]],
	["/reserve/export", ["FLEET_TOKEN", "reserve", "export"]],
	["/init", ["FLEET_OWNER", "init"]],
	["/rotate", ["FLEET_OWNER", "rotate"]],
	["/status", ["FLEET_OWNER", "status"]],
	["/recover", ["FLEET_OWNER", "recover"]],
	["/ingest", ["FLEET_READER", "ingest"]],
]);
const idHeader = "x-reservation-id";
const noStore = { "cache-control": "no-store" };
const deny = () => new Response(null, { status: 503, headers: noStore });
const encoder = new TextEncoder();

function authorized(env, role, auth, compare) {
	const keys = [env.FLEET_TOKEN, env.FLEET_READER, env.FLEET_OWNER];
	return (
		keys.every(
			(key) => typeof key === "string" && /^[a-f0-9]{64}$/.test(key),
		) &&
		new Set(keys).size === 3 &&
		!keys.includes(env.OPS_TOKEN) &&
		!keys.includes(env.OPS_OWNER) &&
		/^Bearer [a-f0-9]{64}$/.test(auth) &&
		compare(encoder.encode(auth.slice(7)), encoder.encode(env[role]))
	);
}

async function json(request) {
	const length = request.headers.get("content-length");
	if (
		!/^[1-9]\d{0,4}$/.test(length) ||
		Number(length) > 8192 ||
		request.headers.get("content-type") !== "application/json"
	)
		throw Error();
	const bytes = new Uint8Array(Number(length));
	const reader = request.body.getReader();
	let offset = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			bytes.set(value, offset);
			offset += value.length;
		}
		if (offset !== bytes.length) throw Error();
		return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
	} finally {
		reader.releaseLock();
	}
}

export async function dispatch(
	request,
	env,
	execute,
	compare = (a, b) => crypto.subtle.timingSafeEqual(a, b),
) {
	try {
		const url = new URL(request.url);
		const route = routes.get(url.pathname);
		const h = request.headers;
		if (
			url.protocol !== "https:" ||
			url.href !== url.origin + url.pathname ||
			request.method !== "POST" ||
			!route ||
			h.has("cookie") ||
			h.has("proxy-authorization") ||
			h.has("transfer-encoding") ||
			h.has("content-encoding") ||
			!authorized(env, route[0], h.get("authorization"), compare)
		)
			return deny();
		const [, action, kind] = route;
		const id = h.get(idHeader);
		if (kind ? !/^[a-f0-9]{32}$/.test(id) : id !== null) return deny();
		let command = { action };
		if (action === "ingest") {
			try {
				command.input = await json(request);
			} catch {
				await execute({ action: "ingest", input: null });
				return deny();
			}
		} else if (action === "recover") {
			const input = await json(request);
			if (
				!Number.isSafeInteger(input.first) ||
				!Number.isSafeInteger(input.second) ||
				Object.keys(input).length !== 2
			)
				return deny();
			command = { action, first: input.first, second: input.second };
		} else {
			if ((h.get("content-length") ?? "0") !== "0") return deny();
			// workerd exposes an empty stream for some zero-length POSTs.
			if (request.body !== null) {
				if (h.get("content-length") !== "0") return deny();
				const reader = request.body.getReader();
				try {
					if (!(await reader.read()).done) return deny();
				} finally {
					reader.releaseLock();
				}
			}
			if (kind) command.kind = kind;
		}
		const result = await execute(command);
		if (
			(action === "status" && result && typeof result === "object") ||
			(action === "ingest" && typeof result === "string")
		)
			return Response.json(result, { headers: noStore });
		if (result !== true) return deny();
		return new Response(null, {
			status: 204,
			headers: kind ? { ...noStore, [idHeader]: id } : noStore,
		});
	} catch {
		return deny();
	}
}

export function transact(storage, command, initial, apply) {
	return storage.transactionSync(() => {
		const db = storage.sql;
		const now = Date.now();
		if (command.action === "init") {
			// Deliberately no IF NOT EXISTS, UPSERT or automatic initialization.
			db.exec(
				"CREATE TABLE ledger (id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL)",
			);
			db.exec("INSERT INTO ledger VALUES(1, ?)", JSON.stringify(initial(now)));
			return true;
		}
		const current = db.exec("SELECT state FROM ledger WHERE id=1").one().state;
		const { state, result } = apply(JSON.parse(current), command, now);
		const next = JSON.stringify(state);
		if (
			current !== next &&
			db.exec("UPDATE ledger SET state=? WHERE id=1", next).rowsWritten !== 1
		)
			throw Error();
		return result;
	});
}
