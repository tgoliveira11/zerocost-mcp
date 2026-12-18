import { toolBudget } from "../src/budgets.ts";

const legacy = new Set([
	"716510c9120f632c0c9af03dc2afffaf4c8f960d",
	"6f1c72bb9f5bd3d4d644e781f37a8992ec3cbf5b",
]);
const caps = { read: 60, quota: 30, validate: 20, design: 10 };
const period = 60000;
const batch = 256;
const minute = (now) => Math.floor(now / period);
const category = (name) =>
	name === "control" ? "read" : toolBudget(name)?.category;

// Legacy exemptions apply only after the normal release check. Never accept
// partial keys or allow the caller to choose a class or an alternate window.
export function validatePeer(command, now) {
	const { action, sha, name, peer } = command;
	if (peer === undefined) {
		if (action === "reserve" && category(name) && !legacy.has(sha))
			throw Error();
		return;
	}
	if (
		action !== "reserve" ||
		!category(name) ||
		typeof peer.token !== "string" ||
		!/^[a-f0-9]{64}$/.test(peer.token) ||
		peer.window !== String(minute(now))
	)
		throw Error();
}

export function parsePeer(headers, command) {
	const token = headers.get("x-peer-token"),
		window = headers.get("x-peer-window");
	if (token !== null || window !== null) command.peer = { token, window };
	validatePeer(command, Date.now());
	return command;
}

function table(db) {
	db.exec(
		"CREATE TABLE IF NOT EXISTS peer_counts (minute INTEGER NOT NULL, token TEXT NOT NULL, kind TEXT NOT NULL, used INTEGER NOT NULL CHECK(used BETWEEN 1 AND 60), PRIMARY KEY(minute,token,kind)) WITHOUT ROWID",
	);
}

// Called inside the same transaction as the daily ledger. The key deliberately
// excludes the release, alias, protocol and tool name. Never return it.
export function debitPeer(db, command, now) {
	const kind = category(command.name);
	const key = [minute(now), command.peer.token, kind];
	table(db);
	const { used } = db
		.exec(
			"SELECT COALESCE((SELECT used FROM peer_counts WHERE minute=? AND token=? AND kind=?),0) AS used",
			...key,
		)
		.one();
	if (!Number.isSafeInteger(used) || used < 0 || used > caps[kind])
		throw Error();
	if (used === caps[kind]) return Math.ceil((period - (now % period)) / 1000);
	if (
		db.exec(
			"INSERT INTO peer_counts VALUES(?,?,?,1) ON CONFLICT(minute,token,kind) DO UPDATE SET used=used+1",
			...key,
		).rowsWritten !== 1
	)
		throw Error();
	return 0;
}

// Arm the idle cleanup before accepting a write. A pending earlier alarm also
// covers a newly opened minute. Recheck the clock inside the synchronous debit.
export async function schedulePeerCleanup(storage, command) {
	if (!command.peer) return;
	const now = Date.now();
	validatePeer(command, now);
	const expiry = (minute(now) + 1) * period;
	const existing = await storage.getAlarm();
	if (existing === null || existing > expiry) await storage.setAlarm(expiry);
}

export async function cleanPeers(storage) {
	const next = storage.transactionSync(() => {
		const db = storage.sql,
			now = Date.now();
		table(db);
		db.exec(
			"DELETE FROM peer_counts WHERE (minute,token,kind) IN (SELECT minute,token,kind FROM peer_counts WHERE minute < ? ORDER BY minute LIMIT ?)",
			minute(now),
			batch,
		);
		const { oldest } = db
			.exec("SELECT MIN(minute) AS oldest FROM peer_counts")
			.one();
		if (oldest === null) return null;
		return Math.max(now + 1000, (oldest + 1) * period);
	});
	if (next !== null) await storage.setAlarm(next);
}
