// DISC-070. Public synthetic stress assumptions only. No provider or account inputs.
import { pathToFileURL } from "node:url";

const scenarios = {
	baseline: {
		sessions: 10,
		instances: 1,
		retries: 0,
		denied: 0,
		delayMinutes: 0,
		evidence: "illustrative",
	},
	surge: {
		sessions: 100,
		instances: 20,
		retries: 1,
		denied: 300,
		delayMinutes: 0,
		evidence: "breach",
	},
	missing: {
		sessions: 10,
		instances: 2,
		retries: 0,
		denied: 0,
		delayMinutes: 0,
		evidence: "missing",
	},
	delayed: {
		sessions: 100,
		instances: 20,
		retries: 1,
		denied: 300,
		delayMinutes: 15,
		evidence: "stale",
	},
};

export function capacity(name) {
	if (typeof name !== "string" || !Object.hasOwn(scenarios, name))
		throw Error("UNKNOWN_SCENARIO");
	const input = scenarios[name];
	const { sessions, instances, retries, denied, delayMinutes, evidence } =
		input;
	// One minute. Three MCP control messages per session and two tool calls.
	// Each tool can generate an additional client retry. Denials are assumed.
	const controlRequests = sessions * 3;
	const intendedTools = sessions * 2;
	const toolAttempts = intendedTools * (1 + retries);
	const requests = controlRequests + toolAttempts;
	const admitted = toolAttempts - denied;
	const responseBytes = controlRequests * 1024 + admitted * 4096 + denied * 256;
	const restriction = evidence === "breach" || denied > 0;
	return {
		scenario: name,
		synthetic: true,
		windowSeconds: 60,
		assumptions: { ...input },
		controlRequests,
		intendedTools,
		toolAttempts,
		requests,
		requestsPerIntendedTool: requests / intendedTools,
		balancedRequestsPerInstance: requests / instances,
		coincidentStartsPerInstance: sessions / instances,
		admittedTools: admitted,
		responseBytes,
		// One reservation attempt per message plus one optional standalone
		// export request per definitive denial. This excludes platform overhead.
		coordinatorAttempts: requests + denied,
		counterAttempts: toolAttempts,
		unobservedDuringDelay: {
			requests: requests * delayMinutes,
			responseBytes: responseBytes * delayMinutes,
		},
		sharedHeadroom: null,
		incrementalUsd: null,
		decision: "HOLD",
		reasons: [
			"ZC-155 cancelled",
			"Independent zero incremental cost proof missing",
			evidence,
		],
		action: restriction
			? "Restrict distribution and restore the prior exposure policy"
			: "Keep new channels disabled",
		recovery:
			"Reconcile current shared capacity and delayed usage, resolve the cancelled dependency and obtain independent review and owner approval before reopening.",
	};
}

if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	if (process.argv.length !== 2) {
		console.error("No arguments accepted. Use the built-in scenarios only.");
		process.exitCode = 1;
	} else
		console.log(JSON.stringify(Object.keys(scenarios).map(capacity), null, 2));
}
