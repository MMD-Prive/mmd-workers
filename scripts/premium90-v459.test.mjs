import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { renewalFixture, setup, memberId } from './care-back-phase2-premium-rehearsal.mjs';
import { dispatchCareBackRenewal } from '../admin-worker/src/care-back-renewal-dispatch.mjs';
import { composePremium90 } from './compose-premium90-v459.mjs';
import { createHash } from 'node:crypto';
import { PREMIUM90_CAMPAIGN } from '../payments-worker/care-back-premium90-authority.mjs';
import { safeMembershipWriteThrough } from './fixtures/admin-receipt-f8e030f0.mjs';
import { prepareBinding, checkPremium90Migration } from './prepare-premium90-binding.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
function setHistory(env, kind='member', id='another_member') {
  const hashes=['member','record','term','payment'].map(k=>digest(PREMIUM90_CAMPAIGN+':'+k+':'+(k===kind?id:'mock')));
  env.PREMIUM90_HOLDS=JSON.stringify({campaign:PREMIUM90_CAMPAIGN,mode:'deny_only',
    coverageComplete:false,holds:[{reason:'legacy_plus90',hashes}]});
  env.PREMIUM90_HOLDS_SHA256=digest(env.PREMIUM90_HOLDS);
}

globalThis.fetch = async () => { throw Error('offline test'); };
const versionId='44f5e598-16c1-4409-8e1a-bcb9747efd10';
const name='index.session-paid-projection-wrapper.js';
// GitHub runs the isolated connector; the optional local bundle is never published.
const source=process.env.PREMIUM90_V461_PATH ? readFileSync(process.env.PREMIUM90_V461_PATH) : null;
const candidate=source && composePremium90({versionId,name,source});
const url=new URL('../payments-worker/'+name,import.meta.url).href;
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id===url+'?receipt-test') return {shortCircuit:true,url:id};
    if (id===url) return {shortCircuit:true,url};
    if (id !== 'cloudflare:workers') return next(id, context);
    return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(
      'export class WorkerEntrypoint {constructor(ctx,env){this.ctx=ctx;this.env=env}} export class DurableObject extends WorkerEntrypoint {}'
    )};
  },
  load(id, context, next) {
    if (id===url+'?receipt-test') return {shortCircuit:true,format:'module',
      source:source.toString()+'\nexport {successReceipt};'};
    if (id===url) return {shortCircuit:true,format:'module',source:candidate};
    return next(id,context);
  },
});
const worker = source ? await import(url) : await import('../payments-worker/care-back-premium90-rpc.mjs');
const successReceipt=source ? (await import(url+'?receipt-test')).successReceipt :
  (plan,recordId,duplicate)=>({...plan,status:'materialized',duplicate,entitlement_record_id:recordId,
    expire_at:plan.proposed_expire_at,manual_reconciliation_required:false});
const {Premium90Ledger, Premium90Renewals} = worker;
hooks.deregister();
test('preserve the complete v461 module, web signup #3955, Job Model #3974/#3976 and previous exports',{skip:!source},()=>{
  assert.ok(candidate.subarray(0,source.length).equals(source));
  const m=JSON.parse(readFileSync(new URL('../premium90-release-manifest.json',import.meta.url)));
  assert.equal(candidate.length,m.candidate.payments_bytes);
  assert.equal(digest(candidate),m.candidate.payments_module_sha256);
  assert.ok(source.includes('await webSignup3955('));
  for (const method of ['fetch','scheduled']) assert.equal(typeof worker.default[method],'function');
  for (const cls of ['DoubleMomentCoordinator','KbankSandboxCoordinator','PartnerModelLinkIssuer',
    'PointsPhase1Coordinator','SessionPaidProjectionCoordinator']) assert.equal(typeof worker[cls],'function');
  assert.equal(Premium90Renewals.prototype.fetch,undefined);
});

async function rig(t, initialized=true) {
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const storage = {
    sql:{exec(query,...args) {const rows=db.prepare(query).all(...args);return {toArray:()=>rows}}},
    transactionSync(run) {
      db.exec('BEGIN IMMEDIATE');
      try {const value=run();db.exec('COMMIT');return value}
      catch(e){db.exec('ROLLBACK');throw e}
    }
  };
  const data = JSON.parse(JSON.stringify(await renewalFixture())
    .replace(/rec(?:[A-Z]1|Prior)/g,id=>id.padEnd(17,'0')).replaceAll('U_test','U'+'a'.repeat(32)));
  const {snapshot,paymentRef,eventId}=data;
  const target=snapshot.entitlements.find(r=>r.fields.payment_ref===paymentRef);
  const write=successReceipt({...data.write, member_id:memberId, entitlement_id:target.fields.entitlement_id,
    proposed_expire_at:data.combinedEnd},target.id,false);
  const audit=snapshot.audits[0].fields;
  const projected=safeMembershipWriteThrough(write);
  assert.equal('member_id' in projected || 'entitlement_id' in projected || 'entitlement_record_id' in projected,false);
  audit['After JSON']=JSON.stringify({...JSON.parse(audit['After JSON']),membership_write_through:projected});
  Object.assign(snapshot.members[0].fields,{'Membership Status':'active',
    Payments:snapshot.payments.map(r=>r.id),'MMD — Member Entitlements':snapshot.entitlements.map(r=>r.id)});
  const {authority}=setup(storage,data,initialized);
  const tables = {members:'Membership Tier',payments:'Payment Status',entitlements:'entitlement_id',
    renewals:'renewal_session_id',proofs:'amount_thb',audits:'Event ID'};
  const env = {
    PREMIUM90_ENABLED:'false', PREMIUM90_MODE:'review_only', PREMIUM90_ACTIVATED_AT:'2026-12-12T00:00:00+07:00',
    AIRTABLE_BASE_ID:'appsV1ILPRfIjkaYg', AIRTABLE_API_KEY:'offline',
    AIRTABLE_HTTP:{async fetch(req) {
      const {fields}=await req.json();
      const k = Object.keys(tables).find(key=>fields.includes(tables[key]));
      return Response.json({records:snapshot[k]});
    }},
    PREMIUM90_LEDGER:{getByName(name) {return new Premium90Ledger({storage,id:{name}},env)}}
  };
  setHistory(env);
  const service=new Premium90Renewals({},env);
  const dispatch=(term={},rpc=service)=>dispatchCareBackRenewal(rpc,
    {payment_ref:paymentRef,payment_stage:'membership'},
    {ok:true,payment_ref:paymentRef,membership_write_through:{...write,...term}},
    {ok:true,event_id:eventId});
  const pending=()=>db.prepare("SELECT 1 FROM sqlite_master WHERE name='premium90_manual_review'").get()
    ? db.prepare("SELECT count(*) AS n FROM premium90_manual_review WHERE state='pending_review'").get().n : 0;
  return {authority,env,service,dispatch,data,write,target,pending,count:()=>db.prepare('SELECT count(*) AS n FROM premium90_grants').get().n};
}
test('same approval in parallel, retry and immutable paid term',async t=>{
  const {dispatch,data,count,authority,pending}=await rig(t);
  const old=authority.read(memberId);
  const before=structuredClone(data);
  const results=await Promise.all([dispatch(),dispatch(),dispatch()]);
  assert.deepEqual(results.map(x=>x.care_back_premium90),['review','review','review']);
  assert.equal(count(),0);
  assert.equal(pending(),1);
  assert.deepEqual(data,before);
  assert.deepEqual(authority.read(memberId),old);
});
test('a redirect never follows or creates a review slot, even with a plausible response body',async t=>{
  const {env,dispatch,pending,count,authority}=await rig(t);
  const before=authority.read(memberId);
  const read=env.AIRTABLE_HTTP.fetch;
  for(const status of [301,302,303,307,308,200]){
    let calls=0, redirect;
    env.AIRTABLE_HTTP.fetch=async req=>{
      calls++;
      redirect=req.redirect;
      const response=await read(req);
      return {status,redirected:status===200,headers:new Headers({location:'https://example.invalid/'}),
        json:()=>response.json()};
    };
    assert.equal((await dispatch()).care_back_premium90,'review');
    assert.equal(redirect,'manual');
    assert.equal(calls,1);
    assert.equal(pending(),0);
    assert.equal(count(),0);
    assert.deepEqual(authority.read(memberId),before);
  }
});
test('lost response never reissues the grant',async t=>{
  const {service,dispatch,count,pending}=await rig(t);
  const lost={async settleRenewal(keys){await service.settleRenewal(keys);throw Error('lost')}};
  assert.equal((await dispatch({},lost)).care_back_premium90,'review');
  assert.equal((await dispatch()).care_back_premium90,'review');
  assert.equal(count(),0);
  assert.equal(pending(),1);
});
test('no grant history means review, never implicit absence',async t=>{
  const {dispatch,count}=await rig(t,false);
  assert.equal((await dispatch()).care_back_premium90,'review');
  assert.equal(count(),0);
});
test('signup and standard are outside dispatch; duplicate payment is review',async t=>{
  const {dispatch,count}=await rig(t);
  for(const package_code of ['premium','standard']) assert.deepEqual(await dispatch({action:'signup',package_code}),{});
  assert.deepEqual(await dispatch({package_code:'standard'}),{});
  assert.equal((await dispatch({duplicate:true})).care_back_premium90,'review');
  assert.equal(count(),0);
});
test('disabled, wrong account, unproven and caller plan are denied',async t=>{
  const {dispatch,service,env,data,count}=await rig(t);
  const {eventId,paymentRef}=data;
  assert.equal((await service.settleRenewal({eventId,paymentRef,days:180})).status,'review');
  env.PREMIUM90_ENABLED='true';
  assert.equal((await dispatch()).care_back_premium90,'review');
  env.PREMIUM90_ENABLED='false';
  const get=env.PREMIUM90_LEDGER.getByName;
  env.PREMIUM90_LEDGER.getByName=()=>get('other');
  assert.equal((await dispatch()).care_back_premium90,'review');
  env.PREMIUM90_LEDGER.getByName=get;
  data.snapshot.proofs=[];
  assert.equal((await dispatch()).care_back_premium90,'review');
  assert.equal(count(),0);
});
test('reject a modified v461 even with matching version ID',()=>{
  assert.throws(()=>composePremium90({versionId:'44f5e598-16c1-4409-8e1a-bcb9747efd10',
    name:'index.session-paid-projection-wrapper.js',source:Buffer.alloc(1015563)}),/baseline_mismatch/);
});
test('v461 audit for a different member, term or record cannot grant',async t=>{
  const {dispatch,count,data,write,pending}=await rig(t);
  const audit=data.snapshot.audits[0].fields;
  const original=audit['After JSON'];
  for(const field of ['member_id','entitlement_id','entitlement_record_id']) {
    const after=JSON.parse(original);
    after.membership_write_through={...write,[field]:'other'};
    audit['After JSON']=JSON.stringify(after);
    assert.equal((await dispatch()).care_back_premium90,'review');
  }
  assert.equal(count(),0);
  assert.equal(pending(),0);
  audit['After JSON']=JSON.stringify({...JSON.parse(original),membership_write_through:write});
  assert.equal((await dispatch()).care_back_premium90,'review');
  assert.equal(pending(),1);
  assert.equal(count(),0);
});
test('deny-only history blocks each alias even with a reconciled absent fixture',async t=>{
  const {env,dispatch,data,count,target,authority,pending}=await rig(t);
  const before=authority.read(memberId);
  for (const [kind,id] of Object.entries({member:memberId,record:data.snapshot.members[0].id,
      term:target.fields.entitlement_id,payment:data.paymentRef})) {
    setHistory(env,kind,id);
    assert.equal((await dispatch()).care_back_premium90,'review',kind);
  }
  assert.deepEqual(authority.read(memberId),before);
  assert.equal(count(),0);
  assert.equal(pending(),0);
});
test('legacy activation flags cannot reach review or grant',async t=>{
  const {env,dispatch,count,pending}=await rig(t);
  for(const [mode,enabled] of [['review_only','true'],['automatic','false'],[undefined,'true'],['review_only',undefined]]) {
    env.PREMIUM90_ENABLED=enabled;
    env.PREMIUM90_MODE=mode;
    assert.equal((await dispatch()).care_back_premium90,'review');
    assert.equal(pending(),0);
    assert.equal(count(),0);
  }
});
test('all historical reasons stay separate from the fresh review queue',async t=>{
  const {env,dispatch,count,pending}=await rig(t);
  for(const reason of ['legacy_plus90','linked_member_incomplete_history','renewal_missing_session']) {
    setHistory(env,'member',memberId);
    env.PREMIUM90_HOLDS=env.PREMIUM90_HOLDS.replace('legacy_plus90',reason);
    env.PREMIUM90_HOLDS_SHA256=digest(env.PREMIUM90_HOLDS);
    assert.equal((await dispatch()).care_back_premium90,'review');
    assert.equal(pending(),0);
    assert.equal(count(),0);
  }
});
test('private binding plan uses the pinned SQLite history in review-only mode',
  {skip:!process.env.PREMIUM90_LOCAL_HISTORY},async t=>{
    const plan=prepareBinding(process.env.PREMIUM90_LOCAL_HISTORY);
    assert.equal(plan.release_ready,false);
    assert.equal(plan.automatic_grants,false);
    assert.equal(plan.privateGroups.prior.length,1);
    assert.equal(plan.privateGroups.pending.length,3);
    assert.equal(plan.admin.services[0].entrypoint,Premium90Renewals.name);
    assert.equal(plan.payments.durable_objects.bindings[0].class_name,Premium90Ledger.name);
    const {env,authority,count,pending,dispatch}=await rig(t);
    const before=authority.read(memberId);
    Object.assign(env,plan.payments.vars,{PREMIUM90_HOLDS:plan.privateIndex});
    assert.equal((await dispatch()).care_back_premium90,'review');
    assert.equal(pending(),1);
    assert.deepEqual(authority.read(memberId),before);
    assert.equal(count(),0);
  });
test('missing, tampered or empty history cannot authorize',async t=>{
  const {env,dispatch,count,pending}=await rig(t);
  env.PREMIUM90_HOLDS+=' ';
  assert.equal((await dispatch()).care_back_premium90,'review');
  delete env.PREMIUM90_HOLDS;
  assert.equal((await dispatch()).care_back_premium90,'review');
  env.PREMIUM90_HOLDS=JSON.stringify({campaign:PREMIUM90_CAMPAIGN,mode:'deny_only',holds:[]});
  env.PREMIUM90_HOLDS_SHA256=digest(env.PREMIUM90_HOLDS);
  assert.equal((await dispatch()).care_back_premium90,'review');
  assert.equal(pending(),0);
  assert.equal(count(),0);
});
test('no session projection requires payment source and the same LINE account',async t=>{
  const {dispatch,data,target,count,pending}=await rig(t);
  const session=data.snapshot.renewals[0].fields;
  delete session['Member Entitlement'];
  assert.equal((await dispatch()).care_back_premium90,'review');
  target.fields.source_ref='payment:'+data.paymentRef;
  target.fields.line_user_id=data.snapshot.members[0].fields.line_id;
  session['Member Entitlement']=['recOther000000000'];
  assert.equal((await dispatch()).care_back_premium90,'review');
  assert.equal(count(),0);
  assert.equal(pending(),0);
  delete session['Member Entitlement'];
  assert.equal((await dispatch()).care_back_premium90,'review');
  assert.equal(pending(),1);
  assert.equal(count(),0);
});
for(const [label,change] of Object.entries({
  'partial IDs':(s,r)=>r.member_id=memberId,
  'changed paid expiry':(s,r)=>r.expire_at='2032-01-01T00:00:00Z',
  'wrong proof':s=>s.proofs[0].fields.payment=['recOther000000000'],
  'wrong session':s=>s.payments[0].fields.session_id='other',
  'duplicate entitlement':s=>s.entitlements[0].fields.entitlement_id=s.entitlements[1].fields.entitlement_id,
  'reversed benefit':s=>s.entitlements[1].fields.benefit_reversed_at='2026-12-13T00:00:00Z',
  'wrong member':s=>s.entitlements[1].fields.member_id='other',
  'missing audit':s=>s.audits=[],
})) test('projected receipt refuses '+label,async t=>{
  const {data,dispatch,count,pending}=await rig(t);
  const audit=data.snapshot.audits[0].fields, after=JSON.parse(audit['After JSON']);
  change(data.snapshot,after.membership_write_through);
  audit['After JSON']=JSON.stringify(after);
  assert.equal((await dispatch()).care_back_premium90,'review');
  assert.equal(pending(),0);
  assert.equal(count(),0);
});

test('migration appends one SQLite class to the pinned merged Payments baseline',()=>{
  const m=JSON.parse(readFileSync(new URL('../premium90-release-manifest.json',import.meta.url)));
  const cfg=readFileSync(new URL('../payments-worker/wrangler.merged.toml',import.meta.url));
  assert.equal(digest(cfg),'5db853c46aa5fa68caa0a0323be09a1c2b4e004d944fcf98b6a40aef945671b3');
  const plan=checkPremium90Migration(m,m.production_evidence.payments_migration_tag,'prepare');
  const tags=[...cfg.toString().matchAll(/^tag = "([^"]+)"/gm)].map(x=>x[1]);
  assert.equal(tags.length,5);
  assert.equal(tags.at(-1),plan.previous_tag);
  assert.ok(!tags.includes(plan.tag));
  assert.ok(!cfg.includes('Premium90Ledger'));
  assert.equal(checkPremium90Migration(m,plan.tag,'rollback'),null);
});

test('reject missing, stale or QA-only tags and destructive rollback plans',()=>{
  const m=JSON.parse(readFileSync(new URL('../premium90-release-manifest.json',import.meta.url)));
  for(const tag of [undefined,null,'','qa3975-ledger-v1','other']){
    for(const phase of ['prepare','rollback'])
      assert.throws(()=>checkPremium90Migration(m,tag,phase),/tag_mismatch/);
  }
  assert.throws(()=>checkPremium90Migration(m,'premium90-ledger-v1','prepare'),/tag_mismatch/);
  assert.throws(()=>checkPremium90Migration(m,'partner-model-link-issuer-v1','rollback'),/tag_mismatch/);
  for(const change of [{delete_classes:true},{preserve_namespace:false},{replay_payments:true},
    {require_actual_migrated_tag:false},{migration_tag_after:null}]){
    const altered={...m,rollback:{...m.rollback,...change}};
    assert.throws(()=>checkPremium90Migration(altered,'premium90-ledger-v1','rollback'),/plan_mismatch/);
  }
  m.proposed_delta.payments.migration_plan.deleted_classes=['Premium90Ledger'];
  assert.throws(()=>checkPremium90Migration(m,'partner-model-link-issuer-v1','prepare'),/plan_mismatch/);
});

test('release manifest pins reviewed sources, denies grants and keeps rollback state',()=>{
  const m=JSON.parse(readFileSync(new URL('../premium90-release-manifest.json',import.meta.url)));
  assert.deepEqual([m.operation,m.local_only,m.release_ready,m.automatic_grants,m.model,m.send],
    ['plan_only',true,false,false,'OFF','SEND_LOCKED']);
  assert.deepEqual(m.proposed_delta.payments.vars,{PREMIUM90_MODE:'review_only',PREMIUM90_ENABLED:'false'});
  assert.deepEqual(m.compatibility_flags,[]);
  assert.deepEqual([m.rollback.preserve_namespace,m.rollback.delete_classes,m.rollback.replay_payments],[true,false,false]);
  assert.deepEqual([m.baselines['payments-worker'].version,m.baselines['payments-worker'].id,m.baselines['payments-worker'].bytes,m.baselines['payments-worker'].sha256,m.baselines['payments-worker'].change],
    [461,versionId,1015563,'4aa5e45a42d4b341175324eaf3759ce1df3e660cc44572b5543adf06b57cb6f2','preserve_v461_append_named_exports_only']);
  assert.deepEqual(m.proposed_delta.payments.migration_plan,{previous_tag:'partner-model-link-issuer-v1',tag:'premium90-ledger-v1',new_sqlite_classes:['Premium90Ledger']});
  const admin=m.baselines['admin-worker'];
  assert.deepEqual([admin.version,admin.id,admin.bytes,admin.sha256,admin.change],
    [1873,'53e0606c-bd6b-4eee-b54a-37e7eb8935e1',9449852,'8fcd7347dc5f2073d8df79e9b9ac0fade07c2cbf28f7da9921c6804923f0536c','binding_only']);
  const pins={...m.source.sha256,...m.test_sha256};
  for(const path of ['shared/premium90-digest.mjs','shared/care-back-premium-plan.mjs',
    'payments-worker/care-back-premium90-rpc.mjs','payments-worker/care-back-verified-renewal.mjs'])
    assert.ok(Object.hasOwn(pins,path),path);
  for(const [path,hash] of Object.entries(pins)){
    assert.match(path,/^(?:scripts|payments-worker|shared|auth-worker\/src)\/[\w-]+(?:\.[\w-]+)*\.m?js$/);
    assert.equal(digest(readFileSync(new URL('../'+path,import.meta.url))),hash,path);
  }
});
