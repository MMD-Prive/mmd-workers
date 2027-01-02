// Offline only. Supply ADMIN_V1874_PATH and PREMIUM90_V461_PATH from the verified exports.
import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync, writeFileSync, readFileSync, unlinkSync, rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {registerHooks} from 'node:module';
import {DatabaseSync} from 'node:sqlite';

if(!process.env.PREMIUM90_V461_PATH && !process.env.ADMIN_V1874_PATH){
  test.skip('local pair mock requires both private baseline exports',()=>{});
}else{
assert.ok(process.env.PREMIUM90_V461_PATH && process.env.ADMIN_V1874_PATH);
globalThis.fetch = async () => { throw Error('offline'); };
const file = name => pathToFileURL(resolve(name)).href;
const baseManifest=JSON.parse(readFileSync(new URL('../premium90-release-manifest.json',import.meta.url)));
const {PREMIUM90_CAMPAIGN:campaign} = await import(file('payments-worker/care-back-premium90-authority.mjs'));
const {openLocalLedger} = await import(file('scripts/premium90-local-ledger.mjs'));
const sha = s => createHash('sha256').update(s).digest('hex');
const dir = mkdtempSync(join(tmpdir(),'mock-p90-pair-'));
const dbPath = join(dir,'premium90.sqlite');
const index = join(dir,'premium90-linked-holds.json');
const holds = ['legacy_plus90','linked_member_incomplete_history','renewal_missing_session','renewal_missing_session']
  .map((reason,i)=>({reason,hashes:['member','record','term','payment'].map(k=>sha(campaign+':'+k+':mock-'+i))}));
const raw = JSON.stringify({campaign,mode:'deny_only',coverageComplete:false,holds});
writeFileSync(index,raw,{flag:'wx',mode:0o600});
process.env.PREMIUM90_LOCAL_HISTORY=dir;
process.env.PREMIUM90_HOLDS_SHA256=sha(raw);
after(()=>{unlinkSync(index);unlinkSync(dbPath);rmdirSync(dir)});
const open=()=>openLocalLedger(dbPath,raw,sha(raw));
const bad=JSON.stringify({...JSON.parse(raw),holds:[...holds,holds[0]]});
assert.throws(()=>openLocalLedger(dbPath,bad,sha(bad)),/UNIQUE/);
const failed=new DatabaseSync(dbPath,{readOnly:true});
assert.equal(failed.prepare("SELECT count(*) n FROM sqlite_master WHERE name LIKE 'premium90_%'").get().n,0);
failed.close();
open().close();
const {prepareBinding,verifyAdminBinding}=await import(file('scripts/prepare-premium90-binding.mjs'));
const plan=prepareBinding(dir);
const rpc=plan.admin.services[0];
// Reuse the isolated payment rig; expose test helpers in memory without editing either Worker.
const suite=file('scripts/premium90-v459.test.mjs');
const adminUrl=file(process.env.ADMIN_V1874_PATH);
const bundle=readFileSync(new URL(adminUrl));
verifyAdminBinding(baseManifest,bundle);
assert.deepEqual(plan.admin,baseManifest.proposed_delta.admin);
assert.ok(bundle.includes('await dispatchCareBackRenewal(env.PREMIUM90_RENEWALS, approval, payload, audit2)'));
assert.ok(bundle.includes('membership_write_through: safeMembershipWriteThrough(payload.membership_write_through)'));
const hook=registerHooks({load(url,ctx,next){
  if(url===adminUrl) return {format:'module',shortCircuit:true,
    source:bundle.toString()+'\nexport {dispatchCareBackRenewal,safeMembershipWriteThrough};'};
  if(url!==suite) return next(url,ctx);
  let code=readFileSync(new URL('./premium90-v459.test.mjs',import.meta.url),'utf8');
  for(const path of ['../admin-worker/src/care-back-renewal-dispatch.mjs','./fixtures/admin-receipt-f8e030f0.mjs']){
    assert.ok(code.includes("from '"+path+"'"));
    code=code.replace("from '"+path+"'","from "+JSON.stringify(adminUrl));
  }
  return {format:'module',shortCircuit:true,source:code+'\nexport {rig,memberId,dispatchCareBackRenewal,safeMembershipWriteThrough};'};
}});
const liveAdmin=await import(adminUrl);
const suiteExports=await import(suite);
const {rig,memberId}=suiteExports;
hook.deregister();
test('Admin v1874 rejects wrong bytes, version and RPC; preserves commitReview',()=>{
  const changed=Buffer.from(bundle);
  changed[0]^=1;
  assert.throws(()=>verifyAdminBinding(baseManifest,changed),/admin_baseline_mismatch/);
  const wrong=structuredClone(baseManifest);
  wrong.baselines['admin-worker'].version=1873;
  assert.throws(()=>verifyAdminBinding(wrong,bundle),/admin_baseline_mismatch/);
  const rpcDrift=structuredClone(baseManifest);
  rpcDrift.proposed_delta.admin.services[0].entrypoint='other';
  assert.throws(()=>verifyAdminBinding(rpcDrift,bundle),/admin_rpc_mismatch/);
  const review=bundle.toString().match(/^async function commitReview\([\s\S]*?^\}/m)[0];
  assert.equal(sha(review),baseManifest.production_evidence.commit_review_sha256);
  assert.equal(sha(bundle),baseManifest.candidate.admin_module_sha256);
  assert.equal(sha(review),'fda21a6063385f20d03e1bf3259457a0512b3081c9f624d483029e20fa0b7df6');
  assert.ok(review.includes('await web3969Close(') && review.includes('await web3969('));
  assert.equal(review.split('await dispatchCareBackRenewal(').length,2);
});


test('workerd: Web Crypto review, rollback and reconnect without flags',{skip:!process.env.WORKERD_BIN},async t=>{
  const {checkConnector}=await import('./premium90-recovery.mjs');
  const {composePremium90}=await import(file('scripts/compose-premium90-v459.mjs'));
  const {entry,id}=baseManifest.baselines['payments-worker'];
  const modules={['payments-worker/'+entry]:composePremium90({name:entry,versionId:id,source:readFileSync(process.env.PREMIUM90_V461_PATH)})};
  for(const path of Object.keys(baseManifest.source.sha256)){
    if(path.startsWith('scripts/')&&!path.endsWith('premium-preview.mjs'))continue;
    modules[path]=readFileSync(resolve(path),'utf8');
    assert.ok(!modules[path].includes('node:crypto'),path);
  }
  const {data,authority,env}=await rig(t);
  const {paymentRef,eventId,snapshot}=data;
  checkConnector(modules,{snapshot,input:{paymentRef,eventId},member:memberId,old:authority.read(memberId),
    paymentHash:sha(campaign+':payment:'+paymentRef),eventHash:sha(campaign+':event:'+eventId),
    env:{...plan.payments.vars,PREMIUM90_HOLDS:raw,PREMIUM90_ACTIVATED_AT:env.PREMIUM90_ACTIVATED_AT}});
});
test('web digest matches legacy UTF-8 and rejects non-strings',async()=>{
  const {premium90Digest}=await import('../shared/premium90-digest.mjs');
  for(const value of ['',raw,'สิทธิ์ +90 วัน','mock:event:123','🙂']) assert.equal(await premium90Digest(value),sha(value));
  await assert.rejects(premium90Digest(null),TypeError);
});
test('digest failure cannot create a review slot or grant',async t=>{
  const {dispatch,count,pending}=await rig(t);
  t.mock.method(crypto.subtle,'digest',async()=>{throw Error('mock digest failure')});
  assert.equal((await dispatch()).care_back_premium90,'review');
  assert.equal(pending(),0);
  assert.equal(count(),0);
});
test('Admin v1874 full module supplies the actual receipt and dispatch functions',()=>{
  assert.equal(typeof liveAdmin.default.fetch,'function');
  for(const key of ['dispatchCareBackRenewal','safeMembershipWriteThrough']){
    assert.equal(typeof liveAdmin[key],'function');
    assert.equal(suiteExports[key],liveAdmin[key]);
  }
});
test('migration rollback and re-open: no partial holds or grants',()=>{
  const db=open();
  try {
    assert.deepEqual(plan.history,{aliases:16,prior:1,pending:3,grants:0,coverageComplete:false});
    assert.equal(db.summary().terms,0);
    assert.equal(db.summary().grants,0);
    for(let i=0;i<4;i++) assert.ok(db.blocked('member','mock-'+i));
  } finally {db.close()}
});
for(const reconciled of [false,true]) test('Admin contract -> v461 -> detach and reconnect; reconciled='+reconciled,async t=>{
  assert.deepEqual(rpc,{binding:'PREMIUM90_RENEWALS',service:'payments-worker',entrypoint:'Premium90Renewals'});
  assert.deepEqual(plan.payments.migration_plan,baseManifest.proposed_delta.payments.migration_plan);
  assert.equal(plan.release_ready,false);
  assert.equal(plan.automatic_grants,false);
  const {env,service,dispatch,authority,pending,count,data}=await rig(t,reconciled);
  const before=authority.read(memberId), snapshot=structuredClone(data);
  const admin={};
  const call=()=>dispatch({},admin.PREMIUM90_RENEWALS ?? null);
  assert.deepEqual(await call(),{});
  Object.assign(env,plan.payments.vars,{PREMIUM90_HOLDS:plan.privateIndex});
  const ledger=env.PREMIUM90_LEDGER;
  delete env.PREMIUM90_LEDGER;
  admin[rpc.binding]=service;
  assert.equal((await call()).care_back_premium90,'review');
  assert.equal(pending(),0);
  env.PREMIUM90_LEDGER=ledger;
  await Promise.all([call(),call()]);
  assert.equal(pending(),Number(reconciled));
  delete admin[rpc.binding];
  delete env.PREMIUM90_LEDGER;
  assert.deepEqual(await call(),{});
  assert.equal(pending(),Number(reconciled));
  env.PREMIUM90_LEDGER=ledger;
  admin[rpc.binding]=service;
  assert.equal((await call()).care_back_premium90,'review');
  assert.equal(pending(),Number(reconciled));
  assert.equal(count(),0);
  assert.deepEqual(authority.read(memberId),before);
  assert.deepEqual(data,snapshot);
});
}
