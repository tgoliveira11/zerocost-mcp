// Reproduce the investigation only. Every source address is inert.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mock} from 'node:test';
import {loadCatalog} from '../../src/catalog.ts';
import {parseReferenceCatalog} from '../../src/release.ts';
import {evaluate,workload} from '../../src/validation.ts';
import {estimates} from '../../src/estimates.ts';

const day='2026-12-17';
mock.timers.enable({apis:['Date'],now:Date.parse(day+'T12:00Z')});
const catalog=parseReferenceCatalog(readFileSync('data/references.json'));
assert.equal(catalog.digest,'c2e038e70c369cdcd2334ebeb69ac8769dbb047c01bf1b3055847898506e9672');
const targets=[
 ['Codemagic','index-codemagic-io-quota','Individual build allowance','Check eligible machines and parallelism','Match individual minutes to machine class and renewal date'],
 ['Convex','convex-quota','Team function calls','Other team resources metered separately','Match function-call pool to team reporting interval'],
 ['Deno','deno-quota','Deploy inbound HTTP','Check enrollment, retirement and egress','Match Deploy edition and organization billing cutoff'],
 ['Emaillabs','index-emaillabs-io-quota','Startup email sending','Monthly cap also applies, amount unresolved','Capture daily and monthly limits together with independent boundaries'],
 ['Honeycomb','honeycomb-quota','Event ingestion','Verify burst policy and accepted event scope','Match billable event counter to reporting period'],
 ['Mailazy','index-mailazy-com-quota','Newsletter email','Contact and sending restrictions','Separate newsletter meter from transactional sending'],
 ['Mailtrap','index-mailtrap-io-quota','Live email sending','Daily restriction separate, sandbox excluded','Join daily and monthly caps only for same live sending plan'],
 ['Motomarks','index-motomarks-io-quota','API requests','Request eligibility and throttle unknown','Match counted endpoints to daily free quota and day boundary'],
 ['PostHog','posthog-quota','Product Analytics events','Other products metered separately','Verify monthly analytics renewal instant and account grouping'],
 ['Postmark','index-postmarkapp-com-quota','Integration testing','Check inbound counting and send restrictions','Verify testing counter includes correct inbound and outbound traffic'],
 ['Zuplo','index-zuplo-com-quota','Gateway requests','Exclude monetization events, check throttles','Match gateway request counter to monthly allowance renewal'],
 ['anon.li','index-anon-li-quota','Alias API requests','Exclude form submissions','Match API request allowance to monthly accounting period']
];
const rows=[];
for(const [provider,id,product,secondary,strategy] of targets){
 const p=catalog.plans.find(x=>x.provider===provider);
 const r=p.rules.find(x=>x.id===id);
 const {metric,unit,scope,window}=r;
 const e=r.termEvidence;
 const doc=e?'INDEX-TERMS':'PRIMARY-TERMS';
 const note=readFileSync('docs/data/'+doc+'.md','utf8');
 const url=e?.urls[0]??p.source.url;
 assert.ok(note.includes('['+provider+']('+url+')'),provider);
 assert.equal(r.aggregation,'sum');
 assert.equal(r.resetBasis,undefined);
 assert.equal(r.resetZone,'unknown');
 const [row]=estimates(catalog,{page_size:1,scenarios:[{provider,plan_id:p.id,rule_id:id,metric,unit,scope,window,usage:'0'}]}).providers;
 assert.equal(row.remaining,null);
 assert.ok(row.missing.includes('reset_zone'));
 rows.push([provider,product,p.name,p.id,id,metric,unit,r.limit,window,scope,r.aggregation,
  'unresolved','unknown','unknown',secondary,url,p.source.locator,doc,
  e?.checkedAt??p.source.checkedAt,e?.reviewDue??p.source.reviewDue,
  r.effectiveFrom??'unknown',r.effectiveTo??'unknown',
  e?'index_terms':'extract_facts','reference only','none',strategy]);
}
assert.equal(rows.length,12);

// Investigation oracle only. Header values never enter a catalog or a request.
const binding={provider:'Example',product:'API',edition:'basic',plan:'free',rule:'requests-day',
 metric:'requests',scope:'account',window:'day',unit:'count',header:'quota-reset',meaning:'free-allowance'};
function supports(mapping,value){
 return !!mapping && Object.keys(binding).every(k=>mapping[k]===binding[k]) &&
 mapping.evidence==='https://example.invalid/billing' && mapping.format==='epoch-seconds' &&
 typeof value==='string' && /^[1-9][0-9]{9}$/.test(value);
}
const good={...binding,evidence:'https://example.invalid/billing',format:'epoch-seconds'};
assert.ok(supports(good,'1797552000'));
for(const key of Object.keys(good))assert.ok(!supports({...good,[key]:'throttle'},'1797552000'));
for(const value of ['-1','60','1797552000,60',null,{},'1797552000\n'])assert.ok(!supports(good,value));
assert.ok(!supports(null,'1797552000'));

// Two independent windows, one pool. Neither can cancel the other.
const fixture=structuredClone(loadCatalog('0.1.0'));
const p=fixture.plans.find(x=>x.id==='synthetic-api');
p.rules=['day','month'].map((window,i)=>({...p.rules[0],id:'mail-'+window,window,
 resetBasis:'calendar-'+window,resetZone:'UTC',limit:i?'100':'10',aggregation:'sum'}));
for(const [daily,monthly,expected] of [['10','100',[]],['11','99',['day']],['9','101',['month']],['11','101',['day','month']]]){
 const w=workload.parse({users:'0',roles:[{id:'a',planId:p.id,capabilities:['api'],
 usage:p.rules.map(({metric,unit,window},i)=>({metric,unit,window,pool:'shared',existing:'0',base:i?monthly:daily,perUser:'0'}))}]});
 const result=evaluate(fixture,w,day);
 assert.equal(result.proofs.length,2);
 assert.deepEqual(result.proofs.filter(x=>x.status==='EXCEEDS_LIMIT').map(x=>x.key.split('/')[2]).sort(),expected.map(x=>'mail-'+x));
}
console.log('provider,product_lead,plan_label,plan_id,rule_id,metric,unit,reference_limit,window,reference_scope,aggregation,temporal_class,reset_instant,timezone,secondary_constraints,source,locator,review,observed,due,effective_from,effective_until,selector,allowance_confidence,reset_confidence,monitoring_requirement');
for(const row of rows)console.log(row.map(s=>'"'+s.replaceAll('"','""')+'"').join(','));
