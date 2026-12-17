// Local audit only. Read pinned public history. Never request a provider URL.
import {callTool} from '../../src/discovery.ts';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mock} from 'node:test';
import {parseReferenceCatalog} from '../../src/release.ts';
import {eligibility} from '../../src/eligibility.ts';
import {diffPlans} from '../../src/history.ts';
import {estimates} from '../../src/estimates.ts';

const day='2026-12-17';
mock.timers.enable({apis:['Date'],now:Date.parse(day+'T12:00Z')});
const current=parseReferenceCatalog(readFileSync('data/references.json'));
const prior=parseReferenceCatalog(readFileSync('data/references-previous.json'));
assert.equal(current.digest,'c2e038e70c369cdcd2334ebeb69ac8769dbb047c01bf1b3055847898506e9672');
const gaps={
 Aserto:'Verify directory seats versus monthly active users and signup eligibility.',
 'Bitbucket Pipelines':'Confirm workspace versus account scope, runner weighting and exclusions.',
 Bugsnag:'No usable pricing capture. Check whether sampling or throttling affects billable events.',
 CircleCI:'Minutes depend on resource class. Obtain a credit schedule and runner assumptions.',
 'Elastic APM':'Confirm recurring hosted APM availability and transaction versus ingestion meter.',
 'Elastic Email':'Confirm continued API sending after onboarding and any required upgrade.',
 LogBrew:'Log volumes cannot substantiate grouped errors. Establish product availability and meter.',
 Muscula:'Verify current signup and whether repeated errors count separately.',
 PubNub:'Messages cannot be substituted for transactions or users. Confirm fan-out counting.',
 SendGrid:'Possible time-limited new account trial. Verify cutoff, legacy access and recurring successor.',
 SparkPost:'API sending ceilings do not establish free signup or renewal. Confirm recipient counting.'
};
const notes=readFileSync('docs/data/INDEX-TERMS.md','utf8');
const rows=[];
for(const [provider,gap] of Object.entries(gaps)){
 const p=current.plans.find(x=>x.provider===provider);
 const old=prior.plans.find(x=>x.id===p.id);
 assert.ok(old && p.rules.length===1);
 const r=p.rules[0], before=old.rules.find(x=>x.id===r.id);
 const {metric,unit,scope,window}=r;
 const lead=notes.split('\n').find(x=>x.startsWith('| ['+provider+']('));
 assert.ok(lead);
 const [row]=estimates(current,{page_size:1,scenarios:[{provider,plan_id:p.id,rule_id:r.id,metric,unit,scope,window,usage:'0'}]}).providers;
 assert.equal(row.provider,provider);
 assert.equal(row.remaining,null);
 assert.equal(row.basis,'REFERENCE_ONLY');
 assert.ok(row.validation_required && row.reference_difference!==undefined);
 assert.ok(eligibility(p,{recurring:true},[],day).unknown.includes('trial'));
 rows.push([provider,p.id,r.id,before.limit,before.metric,r.limit,metric,unit,scope,window,
  p.source.locator,lead.split('](')[1].split(')')[0],p.source.checkedAt,p.source.reviewDue,
  r.effectiveFrom??'unknown',r.effectiveTo??'unknown',p.card,p.overage,p.commercial,p.trial,
  'unknown','unverified','unverified','reference only',gap]);
}
assert.equal(rows.length,11);
const plan=current.plans.find(p=>p.provider==='SendGrid');
const trial={...plan,trial:'yes'};
const trialCatalog=parseReferenceCatalog(Buffer.from(JSON.stringify({version:current.version,plans:[trial]})));
const listed=callTool(trialCatalog,'get_plan',{plan_id:trial.id}).result.plan;
assert.equal(listed.provider,plan.provider);
assert.equal(listed.trial,'yes');
const check=(needs)=>eligibility(trial,needs,[],day);
assert.ok(check({recurring:true}).incompatible.includes('trial'));
assert.ok(check({recurring:false,trialEnds:day}).incompatible.includes('trial_expired'));
assert.ok(check({recurring:false,trialEnds:'2026-12-18'}).conditional.includes('trial'));
for(const reason of ['legacy-only','paid-subscription']){
 const gated=eligibility(plan,{prerequisitesMet:false},[],day);
 assert.ok(gated.incompatible.includes('prerequisites'),reason);
}
const next=structuredClone(plan);
next.rules[0].metric='recipients';
const [delta]=diffPlans([plan],[next]);
assert.equal(delta.kind,'conflict');
assert.ok(delta.fields.includes('metric') && delta.quarantine);
assert.equal(diffPlans([plan],[])[0].kind,'removal');
assert.equal(plan.rules[0].metric,'emails');
console.log('provider,plan,rule,prior_limit,prior_metric,index_limit,metric,unit,index_scope,window,index_locator,review_lead,observed,due,effective_from,effective_to,card,overage,commercial,trial,prerequisites,availability,identity,classification,gap');
for(const row of rows)console.log(row.map(s=>'"'+s.replaceAll('"','""')+'"').join(','));
