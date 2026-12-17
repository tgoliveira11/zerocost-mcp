// Use the raw Node stream for bounded requests and SDK protocol handling.
import { metric } from "@vercel/functions";
import { hosted } from "../dist/http.js";
import { withPilot } from "../dist/pilot.js";
export const config = { api: { bodyParser: false } };
export default function handler(req, res) {
	return withPilot(metric, () => hosted(req, res));
}
