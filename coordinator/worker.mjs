import { DurableObject } from "cloudflare:workers";
import { apply, initial } from "../scripts/fleet-policy.ts";
import { dispatch, transact } from "./transport.mjs";

export class Fleet extends DurableObject {
	execute(command) {
		return transact(this.ctx.storage, command, initial, apply);
	}
}

export default {
	async fetch(request, env) {
		return dispatch(request, env, (command) =>
			env.FLEET.getByName("zerocost-mcp").execute(command),
		);
	},
};
