// ZC-143 offline reproduction against 1a6b988 only. No network or user records.
import assert from "node:assert/strict";
import {mock} from "node:test";
import {publicCatalog} from "../../src/release.ts";
import {estimates,estimatesInput} from "../../src/estimates.ts";
import {evaluate,workload} from "../../src/validation.ts";
const day="2026-12-17";
mock.timers.enable({apis:["Date"],now:Date.parse(day+"T00:00:00Z")});
const cat=publicCatalog();
assert.equal(cat.digest,"c2e038e70c369cdcd2334ebeb69ac8769dbb047c01bf1b3055847898506e9672");
const planId="grafana-labs-sample",ruleId="grafana-labs-quota";
const dimensions={metric:"active-series",unit:"count",window:"month",scope:"account"};
const scenario={provider:"Grafana Labs",plan_id:planId,rule_id:ruleId,...dimensions,usage:"100"};
const result=estimates(cat,estimatesInput.parse({scenarios:[scenario]})).providers[0];
assert.equal(result.remaining,null);
assert.equal(result.reference_difference,"9900");
assert.deepEqual(result.missing,["aggregation","reset_zone"]);
assert.equal(estimatesInput.safeParse({scenarios:[{...scenario,samples:[1,2]}]}).success,false);
const pool="synthetic";
const input={users:"0",roles:[{id:"fixture",planId,capabilities:["observability"],
 usage:[{...dimensions,pool,base:"100",existing:"0"}]}]};
const summary=evaluate(cat,workload.parse(input),day);
assert.equal(summary.status,"UNKNOWN");
assert.equal(summary.capacity,null);
assert.ok(summary.unknown.some(x=>x.endsWith(":unresolved-rule")));
const dist=n=>({...input,distributions:[{version:1,planId,ruleId,pool,policy:{kind:"calendar",zone:"UTC"},
 completeFrom:"2026-12-01T00:00:00.000Z",throughExclusive:"2027-01-01T00:00:00.000Z",
 buckets:Array.from({length:n},(_,i)=>({at:new Date(Date.parse(day)+i*60000).toISOString(),base:"1"}))}]});
assert.ok(workload.safeParse(dist(128)).success);
assert.equal(workload.safeParse(dist(129)).success,false);
assert.throws(()=>evaluate(cat,workload.parse(dist(128)),day),/INVALID_INPUT/);
console.log("PASS monthly scalar unknown, sample field rejected, 128-bucket wrong model rejected, 129 blocked by schema");
