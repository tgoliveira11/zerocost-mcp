import { closeSync, lstatSync, openSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { apply, initial } from "./fleet-policy.ts";
export function initLedger(file: string) {
	closeSync(openSync(file, "wx", 0o600));
	const db = new DatabaseSync(file);
	try {
		db.exec(
			"PRAGMA synchronous=FULL; CREATE TABLE ledger (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL)",
		);
		db.prepare("INSERT INTO ledger VALUES(1,?)").run(
			JSON.stringify(initial(Date.now())),
		);
	} finally {
		db.close();
	}
}
export function openLedger(file: string) {
	const stat = lstatSync(file);
	if (
		!stat.isFile() ||
		stat.nlink !== 1 ||
		(stat.mode & 0o077) !== 0 ||
		stat.uid !== process.getuid?.()
	)
		throw Error("Private ledger required");
	const db = new DatabaseSync(file, { timeout: 1000 });
	db.exec("PRAGMA synchronous=FULL");
	const read = db.prepare("SELECT payload FROM ledger WHERE id=1");
	const write = db.prepare("UPDATE ledger SET payload=? WHERE id=1");
	function transact(command: unknown) {
		db.exec("BEGIN IMMEDIATE");
		try {
			const raw = read.get()?.payload;
			if (typeof raw !== "string") throw Error("Missing ledger");
			const { state, result } = apply(JSON.parse(raw), command, Date.now());
			if (write.run(JSON.stringify(state)).changes !== 1)
				throw Error("Ledger write failed");
			db.exec("COMMIT");
			return result;
		} catch {
			db.exec("ROLLBACK");
			throw Error("Ledger unavailable");
		}
	}
	return {
		reserve: (kind: "read" | "other" | "export") =>
			transact({ action: "reserve", kind }) === true,
		ingest: (input: unknown) => String(transact({ action: "ingest", input })),
		recover: (first: number, second: number) =>
			transact({ action: "recover", first, second }) === true,
		rotate: () => transact({ action: "rotate" }) === true,
		status: () => transact({ action: "status" }),
		close: () => db.close(),
	};
}
