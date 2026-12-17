import { DurableObject } from "cloudflare:workers";
import { apply, initial } from "../scripts/fleet-policy.ts";
import { operate, operations } from "./operations.mjs";
import { publication } from "./publication.mjs";
import { dispatch, transact } from "./transport.mjs";

export class Fleet extends DurableObject {
	operate(command) {
		return operate(this.ctx.storage, command, this.env.OPS_SHA);
	}
	execute(command) {
		return transact(this.ctx.storage, command, initial, apply);
	}
}

export default {
	async fetch(request, env) {
		if (new URL(request.url).pathname.startsWith("/publication/"))
			return publication(request, env, (command) =>
				env.FLEET.getByName("zerocost-mcp").operate(command),
			);
		if (new URL(request.url).pathname.startsWith("/operations/"))
			return operations(request, env, (command) =>
				env.FLEET.getByName("zerocost-mcp").operate(command),
			);
		return dispatch(request, env, (command) =>
			env.FLEET.getByName("zerocost-mcp").execute(command),
		);
	},
};
