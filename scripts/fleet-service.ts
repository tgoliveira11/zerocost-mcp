// ZC-155 / ZC-244. Administrative commands are local only. Never forward request data to the ledger.
import { timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { lstatSync, realpathSync } from "node:fs";
import {
	createServer,
	type IncomingMessage,
	type ServerResponse,
} from "node:http";
import { dirname, isAbsolute, resolve } from "node:path";
import { initLedger, openLedger } from "./fleet-ledger.ts";

type Ledger = Pick<ReturnType<typeof openLedger>, "reserve">;
const identifier = "x-reservation-id";
const permitted = new Set([
	identifier,
	"authorization",
	"connection",
	"host",
	"content-length",
	"accept",
	"accept-language",
	"user-agent",
	"accept-encoding",
	"sec-fetch-mode",
	"cache-control",
	"pragma",
]);
function finish(res: ServerResponse, id?: string) {
	res.setHeader("Cache-Control", "no-store");
	res.setHeader("Connection", "close");
	if (id) res.setHeader(identifier, id);
	res.writeHead(id ? 204 : 503);
	res.end();
}

export async function serve(ledger: Ledger, token: string, port = 0) {
	if (!/^[0-9a-f]{64}$/.test(token)) throw new Error("Invalid configuration");
	const expected = Buffer.from(`Bearer ${token}`);
	function handle(req: IncomingMessage, res: ServerResponse) {
		const headers = req.headersDistinct;
		const auth = headers.authorization?.[0] ?? "";
		const id = headers[identifier]?.[0] ?? "";
		const kind =
			req.url === "/reserve/read"
				? "read"
				: req.url === "/reserve/other"
					? "other"
					: req.url === "/reserve/export"
						? "export"
						: null;
		if (
			req.method !== "POST" ||
			!kind ||
			headers.authorization?.length !== 1 ||
			headers[identifier]?.length !== 1 ||
			!/^[a-f0-9]{32}$/.test(id) ||
			Object.keys(headers).some((key) => !permitted.has(key)) ||
			(headers["content-length"] !== undefined &&
				headers["content-length"].join(",") !== "0") ||
			!/^Bearer [a-f0-9]{64}$/.test(auth) ||
			!timingSafeEqual(expected, Buffer.from(auth))
		)
			return finish(res);
		try {
			if (ledger.reserve(kind) === true) return finish(res, id);
		} catch {
			/* Deny on any storage fault. */
		}
		finish(res);
	}
	const server = createServer(
		{
			maxHeaderSize: 4096,
			connectionsCheckingInterval: 500,
			headersTimeout: 3000,
			requestTimeout: 4000,
			keepAliveTimeout: 1000,
		},
		handle,
	);
	server.maxHeadersCount = 0;
	server.maxConnections = 32;
	server.setTimeout(4000);
	server.on("checkContinue", (_, res) => finish(res));
	server.on("checkExpectation", (_, res) => finish(res));
	server.on("clientError", (_, socket) => socket.destroy());
	server.listen(port, "127.0.0.1");
	await once(server, "listening");
	return server;
}

function privatePath(file: string, init: boolean) {
	const uid = process.getuid?.();
	const parent = dirname(file);
	const dir = lstatSync(parent);
	if (
		uid === undefined ||
		!isAbsolute(file) ||
		resolve(file) !== file ||
		realpathSync(parent) !== parent ||
		!dir.isDirectory() ||
		dir.uid !== uid ||
		(dir.mode & 0o077) !== 0
	)
		throw new Error("Private directory required");
	const stat = lstatSync(file, { throwIfNoEntry: false });
	if (
		init
			? !stat
			: stat?.isFile() &&
				stat.uid === uid &&
				stat.nlink === 1 &&
				(stat.mode & 0o077) === 0
	)
		return;
	throw new Error("Invalid ledger");
}
function number(value: string) {
	if (!/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(Number(value)))
		throw new Error("Invalid number");
	return Number(value);
}
async function input() {
	const chunks: Buffer[] = [];
	let length = 0;
	for await (const chunk of process.stdin) {
		length += chunk.length;
		if (length > 16384) throw new Error("Oversize");
		chunks.push(chunk);
	}
	return JSON.parse(
		new TextDecoder("utf8", { fatal: true }).decode(Buffer.concat(chunks)),
	);
}
async function main([command, file, ...args]: string[]) {
	process.umask(0o077);
	if (
		!["init", "rotate", "recover", "ingest", "status", "serve"].includes(
			command,
		) ||
		args.length !== (command === "recover" ? 2 : command === "serve" ? 1 : 0)
	)
		throw new Error("Invalid usage");
	privatePath(file, command === "init");
	if (command === "init") return initLedger(file);
	const ledger = openLedger(file);
	let running = false;
	try {
		if (command === "serve") {
			const server = await serve(
				ledger,
				process.env.FLEET_TOKEN ?? "",
				number(args[0]),
			);
			server.once("close", () => ledger.close());
			process.once("SIGTERM", () => server.close());
			process.once("SIGINT", () => server.close());
			running = true;
			return;
		}
		if (command === "rotate") {
			if (!ledger.rotate()) process.exitCode = 1;
		} else if (command === "recover") {
			if (!ledger.recover(number(args[0]), number(args[1])))
				process.exitCode = 1;
		} else if (command === "ingest") {
			const timer = setTimeout(
				() => process.stdin.destroy(new Error("Timeout")),
				5000,
			);
			const data = await input()
				.catch(() => null)
				.finally(() => clearTimeout(timer));
			console.log(ledger.ingest(data));
			if (data === null) process.exitCode = 1;
		} else console.log(JSON.stringify(ledger.status()));
	} finally {
		if (!running) ledger.close();
	}
}
if (import.meta.main)
	main(process.argv.slice(2)).catch(() => {
		process.exitCode = 1;
	});
