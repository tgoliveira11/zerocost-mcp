// Explicit manual verification. Never run as part of offline tests.
import assert from "node:assert/strict";
import {Client,StreamableHTTPClientTransport} from "@modelcontextprotocol/client";
import {examples} from "../test/examples.ts";
import {callTool,inputs} from "../src/discovery.ts";
import {loadCatalog} from "../src/catalog.ts";
import spec from "../contracts/openapi-v1.json" with {type:"json"};
const root="https://zerocost-mcp.vercel.app";
const catalog=loadCatalog();
const requests={...examples,get_plan:{plan_id:"synthetic-api"},get_catalog_status:{},estimate_quota:{},find_free_services:{limit:1},get_plan_changes:{...examples.get_plan_changes,planId:"synthetic-api"}};
const client=new Client({name:"zerocost-public-test",version:"1.0.0"},{versionNegotiation:{mode:{pin:"2026-07-28"}}});
try {
 await client.connect(new StreamableHTTPClientTransport(new URL("/mcp",root),{requestInit:{redirect:"error"}}));
 const {tools}=await client.listTools();
 assert.deepEqual(tools.map(t=>t.name).sort(),Object.keys(inputs).sort());
 for(const [p,methods] of Object.entries(spec.paths)){
 const name=(methods.get??methods.post).operationId;
 const args=requests[name];
 const url=new URL(p.replace("{id}","synthetic-api"),root);
 if(methods.get)for(const [k,v] of Object.entries(args??{}))if(!["planId","plan_id"].includes(k))url.searchParams.set(k,v);
 const res=await fetch(url,{redirect:"error",...methods.post?{method:"POST",headers:{"content-type":"application/json",origin:root},body:JSON.stringify(args)}:{}});
 console.log(name,res.status);
 assert.equal(res.status,200);
 const data=await res.json();
 if(!args){assert.equal(data.ok,true);continue}
 const expected=JSON.parse(JSON.stringify(callTool(catalog,name,args)));
 assert.equal(data.synthetic,true);
 assert.deepEqual(data,expected);
 const rpc=await client.callTool({name,arguments:args});
 assert.deepEqual(rpc.structuredContent,expected);
 }
}finally{await client.close()}
