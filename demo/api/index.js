// Use the raw Node stream for bounded requests and SDK protocol handling.
import { metric } from "@vercel/functions";
import { hosted } from "../dist/http.js";
import { withMetrics } from "../dist/hosted-metrics.js";
export const config = { api: { bodyParser: false } };
export default function handler(req, res) {
	return withMetrics(metric, () => hosted(req, res));
}
