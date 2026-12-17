// Use the raw Node stream for bounded requests and SDK protocol handling.
export const config = { api: { bodyParser: false } };
export { hosted as default } from "../dist/http.js";
