import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

import { endpoint } from "./public-base.mjs";

const url = process.argv[2] === "--remote" ? endpoint : process.argv[2];
const transport = url
  ? new StreamableHTTPClientTransport(new URL(url), {requestInit: {redirect: "error"}})
  : new StdioClientTransport({command: process.execPath, args: ["src/mcp.ts"]});
const client = new Client({name: "zerocost-example", version: "1.0.0"}, {
  versionNegotiation: {mode: {pin: "2026-07-28"}}
});
try {
  await client.connect(transport);
  const {tools} = await client.listTools();
  console.log(tools.map(tool => tool.name));
  const response = await client.callTool({name: "get_catalog_status", arguments: {}});
  if (response.isError) throw new Error("Catalog lookup failed");
  console.log(response.structuredContent);
} finally {
  await client.close();
}
