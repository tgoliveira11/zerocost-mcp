// Reviewed release input. Never infer public links from a request or environment.
export const legacy = "https://zerocost-mcp.vercel.app";
export const custom = "https://zerocost.tgoliveira11.tech";

export function selectBase(input = legacy) {
	if (input !== custom && input !== legacy)
		throw new Error("Invalid public origin");
	return input;
}

export const publicBase = selectBase(custom);
export const endpoint = publicBase + "/mcp";
