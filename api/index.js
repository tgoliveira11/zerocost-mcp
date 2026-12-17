// Use the raw Node stream for bounded requests and SDK protocol handling.
import { metric, waitUntil } from "@vercel/functions";
import { hosted } from "../dist/http.js";
import { withReservedMetrics } from "../dist/hosted-metrics.js";
export const config = { api: { bodyParser: false } };
export default function handler(req, res) {
	return withReservedMetrics(metric, () => hosted(req, res), waitUntil);
}
