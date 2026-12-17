// Reproducible planning sample. Separate cold parsing from hot report time.
import {readFileSync} from "node:fs"
import {performance} from "node:perf_hooks"
import {parseReferenceCatalog} from "../src/release.ts"
import {callTool} from "../src/discovery.ts"
const seed=JSON.parse(readFileSync("data/references.json")).plans
function time(fn,n){
 const times=[]
 for(let i=0;i<n;i++){const start=performance.now();fn();times.push(performance.now()-start)}
 return times.sort((a,b)=>a-b)[Math.ceil(times.length*0.95)-1].toFixed(2)
}
console.log("providers,bytes,cold_p95_ms,quota_p95_ms,quota_page_bytes,search_p95_ms")
for(const count of [31,100,500,1000,2500,5000]){
 const plans=Array.from({length:count},(_,i)=>{
 const p=seed[i%seed.length]
 return {...p,provider:p.provider+" "+i,id:"p-"+i,rules:p.rules.map((r,j)=>({...r,id:"r-"+i+"-"+j}))}
 })
 const bytes=Buffer.from(JSON.stringify({version:"2026.1.1",plans},null,2))
 const parse=()=>parseReferenceCatalog(bytes)
 const catalog=parse()
 const quota=()=>callTool(catalog,"estimate_quota",{})
 const size=Buffer.byteLength(JSON.stringify(quota()))
 console.log([count,bytes.length,time(parse,20),time(quota,40),size,time(()=>callTool(catalog,"find_free_services",{limit:10}),40)].join(","))
}
