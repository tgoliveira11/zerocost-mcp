// Reproduce ONLY on the ZC-136 audit branch. These observations are not acceptance tests for future behavior.
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { publicCatalog, parseReferenceCatalog } from '../../src/release.ts';
import { estimates, estimatesInput } from '../../src/estimates.ts';
import { workload, evaluate } from '../../src/validation.ts';

const day = '2026-12-17';
mock.timers.enable({apis:['Date'], now:Date.parse(day+'T12:00Z')});
const catalog = publicCatalog();
assert.equal(catalog.digest,'c2e038e70c369cdcd2334ebeb69ac8769dbb047c01bf1b3055847898506e9672');
function balance(c,p,r,extra={}) {
  const {metric,unit,window,scope} = r;
  return estimates(c, estimatesInput.parse({page_size:1, scenarios:[{
    provider:p.provider, plan_id:p.id, rule_id:r.id, metric,unit,window,scope,usage:'1', ...extra
  }]})).providers[0];
}
console.log('plan,rule,source,terms,observed,due,window,aggregation,reset_basis,zone,anchor,effective_from,effective_to,consumption_interval,arithmetic,category,current_balance,forecast,gaps_and_rationale');
let count=0, eligible=0;
for(const p of catalog.plans) for(const r of p.rules) {
  count++;
  const value=balance(catalog,p,r);
  assert.notEqual(value.reference_difference,undefined);
  if(value.remaining===null) continue;
  eligible++;
  assert.equal(value.remaining,value.reference_difference);
  assert.equal(value.balance_source,'catalog_estimate');
  assert.equal(balance(catalog,p,r,{meter:{as_of:day,limit:r.limit,current_period_total:true}}).balance_source,'provider_meter_input');
  const instant=r.window==='instant', peak=r.aggregation==='peak', cycle=r.resetBasis==='billing-cycle';
  const gap=instant?'No timestamp or future maximum':peak?'No aligned hourly peak or boundary':
    cycle?'No account anniversary or split usage':!r.resetBasis?'No reset basis or split usage':
    r.id==='aws-quota'?'Inferred zone and no aligned monthly totals':'No confirmed cutoff or aligned daily totals';
  console.log([p.id,r.id,p.id+'/source',r.termEvidence?r.id+'/termEvidence':'absent',
    p.source.checkedAt,p.source.reviewDue,r.window,r.aggregation,r.resetBasis??(instant?'n/a':'unknown'),
    r.resetZone??(instant?'n/a':'unknown'),cycle?'missing':instant?'n/a':'unconfirmed',
    r.effectiveFrom??'unknown',r.effectiveTo??'unknown','unspecified',value.reference_difference,
    instant?'point':peak?'peak':'sum','unknown','unknown',gap].join(','));
}
console.error({count,eligible});
assert.deepEqual([count,eligible],[58,20]);

// Synthetic, non-published reference. No active account, existing usage is invented.
const r={id:'test-rule',metric:'events',unit:'count',scope:'account',limit:'10',aggregation:'sum',
  window:'month',resetBasis:'billing-cycle',resetZone:'America/Los_Angeles',condition:'Synthetic cycle',
  termEvidence:{urls:['https://example.org/quota'],fields:['resetBasis'],checkedAt:day,reviewDue:'2026-12-20'}};
const p={id:'test-plan',provider:'Example',name:'Example',regions:['unknown'],capabilities:['events'],
  commercial:'unknown',card:'unknown',overage:'unknown',trial:'unknown',
  source:{method:'automatic',rights:'pending',reviewer:null,url:'https://example.org',locator:'Example',checkedAt:day,reviewDue:'2026-12-24'}, rules:[r]};
const fixture=()=>parseReferenceCatalog(Buffer.from(JSON.stringify({version:'1.2.3',plans:[p]})));
const m={metric:'events',unit:'count',scope:'account',window:'month',pool:'shared',base:'0',existing:'8',perUser:'1'};
const run=(horizonDays,usage=[m])=>evaluate(fixture(),workload.parse({roles:[{id:'api',planId:p.id,capabilities:p.capabilities,usage}],users:'3',horizonDays}),day);
const b=balance(fixture(),p,r,{usage:'8'});
assert.deepEqual([b.remaining,b.missing],['2',[]]);
const future=run(2);
console.error('future',future.status,future.proofs[0]?.capacity,future.capacity);
assert.deepEqual([future.status,future.proofs[0].capacity,future.capacity],['EXCEEDS_LIMIT','2',null]);
assert.equal(run(3).proofs.length,1);
assert.equal(run(4).proofs.length,0);
assert.equal(run(1,[{...m,window:'day'}]).status,'UNKNOWN');
assert.equal(run(1,[{...m,window:'day'}]).proofs.length,0);
r.effectiveFrom=day;
r.effectiveTo='2026-12-18';
assert.equal(run(1).proofs.length,1);
assert.equal(run(2).proofs.length,0);
mock.timers.setTime(Date.parse('2026-12-20T00:00Z'));
delete r.effectiveTo;
const stale=balance(fixture(),p,r);
assert.deepEqual([stale.remaining,stale.reference_difference,stale.missing],[null,'9',['expired_evidence']]);
// Counterexample at a hypothetical anniversary midnight Pacific, using half-open intervals.
const reset=Date.parse('2026-12-18T00:00:00-08:00');
for(const [event,peak] of [[reset-1,11],[reset,8],[reset+1,8]]) {
  assert.equal(Math.max(8+(event<reset?3:0),event>=reset?3:0),peak);
}
mock.timers.reset();
console.error('Audit replay complete');
