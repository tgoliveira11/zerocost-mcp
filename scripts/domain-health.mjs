// ZC-237. Manual, read-only point observations. No HTTP to either application host.
import { Resolver } from "node:dns/promises";
import { get } from "node:https";
import { checkServerIdentity, connect } from "node:tls";

const parent = "tgoliveira11.tech";
const primary = `zerocost.${parent}`;
const legacy = "zerocost-mcp.vercel.app";
const target = "ef29dd94be69263a.vercel-dns-016.com";
const bootstrap = "https://data.iana.org/rdap/dns.json";
const registry = "https://rdap.radix.host/rdap/";
const timeout = 5000;
const day = 86400000;
const unknown = { state: "unknown" };
const critical = { state: "critical" };
const states = ["healthy", "unknown", "warning", "critical"];

async function cname() {
	const resolver = new Resolver({ timeout: 2000, tries: 2 });
	const timer = setTimeout(() => resolver.cancel(), timeout);
	try {
		return await resolver.resolveCname(primary);
	} finally {
		clearTimeout(timer);
	}
}

function tlsExpiry(host) {
	return new Promise((resolve, reject) => {
		const socket = connect({
			host,
			port: 443,
			servername: host,
			rejectUnauthorized: true,
			checkServerIdentity,
			signal: AbortSignal.timeout(timeout),
		});
		socket.once("error", reject);
		socket.once("secureConnect", () => {
			const cert = socket.getPeerCertificate();
			socket.destroy();
			if (
				!socket.authorized ||
				!cert.subjectaltname ||
				checkServerIdentity(host, cert)
			)
				return resolve(0);
			resolve(Date.parse(cert.valid_to));
		});
	});
}

function readJson(url) {
	return new Promise((resolve, reject) => {
		const req = get(
			url,
			{
				agent: false,
				rejectUnauthorized: true,
				signal: AbortSignal.timeout(timeout),
				headers: { accept: "application/rdap+json, application/json" },
			},
			(res) => {
				res.once("error", reject);
				if (res.statusCode !== 200) {
					res.destroy();
					reject(new Error("Unavailable"));
					return;
				}
				const chunks = [];
				let bytes = 0;
				res.on("data", (chunk) => {
					bytes += chunk.length;
					if (bytes > 524288) {
						res.destroy(new Error("Oversize"));
						return;
					}
					chunks.push(chunk);
				});
				res.once("end", () => {
					try {
						resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
					} catch {
						reject(new Error("Invalid JSON"));
					}
				});
			},
		);
		req.once("error", reject);
	});
}

async function registration(read) {
	const data = await read(bootstrap);
	const matches = data.services.filter(
		([zones]) => Array.isArray(zones) && zones.includes("tech"),
	);
	if (
		matches.length !== 1 ||
		!Array.isArray(matches[0][1]) ||
		!matches[0][1].includes(registry)
	)
		return;
	const record = await read(`${registry}domain/${parent}`);
	if (
		record.objectClassName !== "domain" ||
		record.ldhName?.toLowerCase() !== parent
	)
		return;
	const events = record.events.filter(
		(event) => event.eventAction === "expiration",
	);
	if (events.length !== 1) return;
	const date = events[0].eventDate;
	if (
		typeof date !== "string" ||
		!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(date)
	)
		return;
	const expiry = Date.parse(date);
	if (
		Number.isFinite(expiry) &&
		new Date(expiry).toISOString().slice(0, 19) === date.slice(0, 19)
	)
		return expiry;
}

async function observe(read) {
	try {
		return await read();
	} catch (error) {
		if (
			/^(?:CERT_|ERR_TLS_CERT_|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT|ENOTFOUND|ENODATA)/.test(
				error?.code,
			)
		)
			return critical;
		return unknown;
	}
}

export async function domainHealth({
	resolve = cname,
	certificate = tlsExpiry,
	read = readJson,
	now = Date.now,
} = {}) {
	const start = now();
	function expiry(ms, threshold) {
		if (!Number.isFinite(ms)) return unknown;
		if (ms === 0) return critical;
		const remaining = ms - now();
		return {
			state:
				remaining <= 7 * day
					? "critical"
					: remaining <= threshold * day
						? "warning"
						: "healthy",
			expiresAt: new Date(ms).toISOString(),
		};
	}
	const [dns, primaryTls, legacyTls, registrationExpiry] = await Promise.all([
		observe(async () => {
			const names = await resolve(primary);
			return names.length === 1 &&
				names[0].toLowerCase().replace(/\.$/, "") === target
				? { state: "healthy" }
				: critical;
		}),
		...[primary, legacy].map((host) =>
			observe(async () => expiry(await certificate(host), 21)),
		),
		observe(async () => {
			try {
				return expiry(await registration(read), 30);
			} catch {
				return unknown;
			}
		}),
	]);
	const signals = { dns, primaryTls, legacyTls, registrationExpiry };
	const state =
		states[
			Math.max(
				...Object.values(signals).map((signal) => states.indexOf(signal.state)),
			)
		];
	return { observedAt: new Date(start).toISOString(), state, signals };
}

if (import.meta.main) {
	if (process.argv.length !== 2)
		throw new Error("Usage: node scripts/domain-health.mjs");
	const report = await domainHealth();
	console.log(JSON.stringify(report, null, 2));
	process.exitCode = { healthy: 0, warning: 1, critical: 2, unknown: 3 }[
		report.state
	];
}
