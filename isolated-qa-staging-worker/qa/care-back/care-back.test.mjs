import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { register } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { compose, composeEvidence, updateCheckoutDeadline } from './compose-616b516a.mjs';

const here = fileURLToPath(new URL('.',import.meta.url));
const root = join(here,'../..');
const work = mkdtempSync(join(tmpdir(),'care-qa-test-'));
const dist = join(work,'modules');
const base = process.env.CARE_QA_616_MODULES;
register('../../staging-entry-test-loader.mjs',import.meta.url);
if (base) {
  // Exercise the exact hosted modules in isolation. No Cloudflare or D1 calls.
  const manifest = compose(base,join(work,'delta'));
  assert.equal(manifest.deltaOnly,true);
  for (const name of ['qa-home-wallet-readers.mjs','qa-pr3534.mjs','auth-worker/src/paid-term-scope.mjs',
    'premium-official-verify-sandbox.mjs','payments-worker/care-back-premium90-authority.mjs',
    'private-handoff/customer-identity.mjs','staging-access.mjs']) cpSync(join(base,name),join(dist,name));
  cpSync(join(work,'delta/modules'),dist,{recursive:true});
} else {
  // Git CI has no hosted export. Only the checkout offer lookup is a stub.
  mkdirSync(dist);
  for (const name of ['account-coupons.mjs','vfinal-coupons.mjs','care-qa-scenarios.mjs','premium-d1-qa.mjs'])
    cpSync(join(here,name),join(dist,name));
  for (const name of ['qa-home-wallet-readers.mjs','private-handoff/customer-identity.mjs'])
    cpSync(join(root,name),join(dist,name));
  for (const name of ['scripts/care-back-phase2-premium-preview.mjs','shared/renewal-final-call.mjs',
    'payments-worker/care-back-premium90-authority.mjs']) cpSync(join(root,'..',name),join(dist,name));
  writeFileSync(join(dist,'premium-official-verify-sandbox.mjs'),
    'export function checkoutPremiumOffer(r){return r.packageCode==="premium" ? r.offer : null}');
}

const {vfinalCoupons} = await import(join(dist,'vfinal-coupons.mjs'));
const {assessCare,readScenarios} = await import(join(dist,'care-qa-scenarios.mjs'));
const {premiumD1Qa} = await import(join(dist,'premium-d1-qa.mjs'));
const {subjectDigest,linkedCustomerId} = await import(join(dist,'private-handoff/customer-identity.mjs'));
const {CAMPAIGN,PHASE2_CONFIRMED_BEFORE_MS:cutoff} = await import(join(dist,'scripts/care-back-phase2-premium-preview.mjs'));
const origin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const path = '/api/member/app/coupons';
const primary = 'U'+'1'.repeat(32), secondary = 'U'+'2'.repeat(32);
const env = {QA_CARE_BACK_SOURCE:'fixture',QA_ENABLED:'true',PRIVATE_HANDOFF_QA:'true',QA_LINE_SUBJECT:primary,
  PRIVATE_QA_VERIFIED_FIXTURE_CLIENT:'qa-private-line-fixture',
  PRIVATE_QA_CLIENT_BY_SUBJECT:{[secondary]:'qa-private-line-second-fixture'},AIRTABLE_API_KEY:'unit'};
const req = (suffix='',options) => new Request(origin+path+suffix,options);
const access = async () => ({status:200,subject:primary,privateMember:true,premiumSubject:secondary});
const promo = {campaign_code:'6-years-care-back',code:'CART99',status:'active',used_count:0,
  expires_at:'2099-01-27',approved_discount_percent:5,model_level:'Standard',job_format:'PN',
  qa_wallet_owner:'qa-home-primary-v1'};

test('wallet owner is the verified subject, never the display alias, even on a second page',async t=>{
  let rows=[promo], calls=0;
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    assert.equal(init.method ?? 'GET','GET');
    assert.match(url.searchParams.get('filterByFormula'),/qa-home-primary-v1/);
    calls++;
    return Response.json(calls===1 ? {records:[],offset:'next'} : {records:rows.map(fields=>({fields}))});
  });
  const res=await vfinalCoupons(req(),env,access);
  assert.equal(res.status,200);
  assert.equal(calls,2);
  assert.equal(res.headers.get('vary'),'Cookie');
  assert.match(res.headers.get('cache-control'),/no-store/);
  const json=await res.json();
  assert.equal(json.data.resolution,'resolved');
  assert.equal(json.data.coupons[0].state,'available');
  assert.equal(json.data.coupons[0].approvedDiscountPercent,5);
  assert.doesNotMatch(JSON.stringify(json),/CART99|owner|member_id|cta|primary-v1/);
  for (const bad of [[{...promo,qa_wallet_owner:'other'}],[promo,promo],[{...promo,approved_discount_percent:10}]]) {
    rows=bad;
    assert.equal((await vfinalCoupons(req(),env,access)).status,503);
  }
  rows=[];
  assert.deepEqual((await (await vfinalCoupons(req(),env,access)).json()).data.coupons,[]);
});
for(const [status,state] of [['used','used'],['expired','expired'],['revoked','voided'],['invalid','voided']]){
  test('secondary owner / '+status+' cannot redeem',async t=>{
    const owner=await subjectDigest('qa-home-wallet-v1:'+secondary);
    t.mock.method(globalThis,'fetch',async url=>{
      assert.ok(url.searchParams.get('filterByFormula').includes(owner));
      return Response.json({records:[{fields:{...promo,status,qa_wallet_owner:owner}}]});
    });
    const r=await vfinalCoupons(req(),env,async()=>({...await access(),subject:secondary}));
    const [item]=(await r.json()).data.coupons;
    assert.equal(item.state,state);
    assert.equal(item.cta,undefined);
    assert.equal(item.approvedDiscountPercent,undefined);
  });
}
test('refuse expired, unauthorised, ambiguous, non-QA, write and owner-selector requests before wallet access',async t=>{
  const net=t.mock.method(globalThis,'fetch',async()=>{throw Error('unexpected fetch')});
  for(const [r,e,code] of [[req('?owner=another'),env,400],[req('',{method:'POST'}),env,405],
    [req('',{headers:{cookie:'__Host-mmd-qa=a; __Host-mmd-qa=b'}}),env,403],
    [req(),{},404],[new Request('https://other.invalid'+path),env,404]])
    assert.equal((await vfinalCoupons(r,e,access)).status,code);
  for(const status of [401,403,503])
    assert.equal((await vfinalCoupons(req(),env,async()=>({status}))).status,status);
  assert.equal(net.mock.callCount(),0);
});

const id='member-a', ref='payment-a';
const before='2028-12-01T00:00:00.000Z',after='2029-03-01T00:00:00.000Z';
function example(confirmed,applied=false) {
  return {accountChecked:true,memberId:id,accountExpiry:(applied?after:before).slice(0,10),
    onePlusOne:{signupDate:'2026-09-29',grantState:applied?'applied':'absent'},
    premium90:{memberId:id,memberState:'premium',evidenceSourcesReady:true,historyComplete:true,
      grantState:applied?'applied':'absent',evidence:[{memberId:id,paymentRef:ref,tier:'premium',
        action:applied?'signup':'renewal',disposition:'confirmed',authoritative:true,provenPaidLowerBoundAt:'2026-12-01T00:00:00Z',
        earliestProvenConfirmedAt:new Date(confirmed).toISOString()}],
      entitlement:{memberId:id,id:'term',paymentRef:ref,tier:'premium',uniqueCurrentTerm:true,
        revision:'2',expireAt:applied?after:before},
      ...(applied?{receipt:{memberId:id,campaign:CAMPAIGN,paymentRef:ref,entitlementId:'term',revision:'2',before,after}}:{})}};
}

test('#3525 uses Bangkok midnight, includes Dec 14–31 and preserves the original signup cutoff',()=>{
  assert.equal(cutoff,Date.parse('2027-01-01T00:00:00+07:00'));
  for(const time of [Date.parse('2026-12-14T00:00:00+07:00'),cutoff-1])
    assert.deepEqual(assessCare(example(time),id,time),{onePlusOne:'check',premium90:'eligible'});
  for(const time of [cutoff,cutoff+1])
    assert.deepEqual(assessCare(example(time),id,time),{onePlusOne:'closed',premium90:'review'});
  const x=example(cutoff-1);
  x.premium90.entitlement.paymentRef='unrelated';
  assert.equal(assessCare(x,id,cutoff).premium90,'review');
  x.onePlusOne.signupDate='2026-09-30';
  assert.equal(assessCare(x,id,cutoff-1).onePlusOne,'outside');
  assert.equal(assessCare(x,id,cutoff-2).premium90,'review');
  x.onePlusOne.grantState='unknown';
  assert.equal(assessCare(x,id,cutoff-1).onePlusOne,'review');
});
test('new signups never qualify, even with a qualifying renewal on another term',()=>{
  const x=example(cutoff-1);
  const [paid]=x.premium90.evidence;
  paid.action='signup';
  assert.equal(assessCare(x,id,cutoff-1).premium90,'review');
  x.premium90.evidence.push({...paid,action:'renewal',paymentRef:'other'});
  assert.equal(assessCare(x,id,cutoff-1).premium90,'review');
  x.premium90.receipt=example(cutoff-1,true).premium90.receipt;
  assert.equal(assessCare(x,id,cutoff-1).premium90,'review');
});
test('paid renewal and historical signup receipts both require exact evidence',()=>{
  for(const action of ['signup','renewal']){
    const x=example(cutoff-1,true);
    x.premium90.evidence[0].action=action;
    assert.equal(assessCare(x,id,cutoff).premium90,'applied');
    for(const change of [{tier:'standard'},{disposition:'reversed'},
      {earliestProvenConfirmedAt:new Date(cutoff).toISOString()},
      {provenPaidLowerBoundAt:'2026-11-31T00:00:00Z'}]){
      const copy=structuredClone(x);
      Object.assign(copy.premium90.evidence[0],change);
      assert.equal(assessCare(copy,id,cutoff).premium90,'review');
    }
  }
});
test('existing grants remain after midnight, verified expiry comes only from the matching paid term',()=>{
  const x=example(cutoff-1,true);
  const saved=structuredClone(x);
  for(let i=0;i<3;i++) assert.deepEqual(assessCare(x,id,cutoff+i),
    {onePlusOne:'applied',premium90:'applied',expiresAt:after.slice(0,10)});
  assert.deepEqual(x,saved);
  delete x.premium90.receipt;
  assert.equal(assessCare(x,id,cutoff).premium90,'recorded');
  x.premium90.evidence[0].memberId='other';
  assert.equal(assessCare(x,id,cutoff).premium90,'review');
});
test('mismatched or insufficient evidence never projects a new entitlement or private expiry',()=>{
  for(const edit of [x=>x.memberId='b',x=>x.accountChecked=false,x=>x.accountExpiry='2030-01-01',
    x=>x.premium90.entitlement.memberId='b',x=>x.premium90.historyComplete=false,
    x=>x.premium90.receipt.campaign='wrong',x=>x.premium90.receipt.memberId='other',
    x=>x.premium90.receipt.paymentRef='b',x=>x.premium90.receipt.entitlementId='b',
    x=>x.premium90.receipt.before=after,x=>x.premium90.receipt.revision='3',
    x=>x.premium90.evidence[0].memberId='b',x=>x.premium90.evidence[0].authoritative=false,
    x=>x.premium90.evidence.push(x.premium90.evidence[0])]){
    const row=example(cutoff-1,true); edit(row);
    const result=assessCare(row,id,cutoff);
    assert.equal(result.premium90,'review'); assert.equal(result.expiresAt,undefined);
  }
});

function isolatedD1(t) {
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('PRAGMA foreign_keys=ON');
  db.exec(readFileSync(join(here,'fixture-schema.sql'),'utf8'));
  const d1 = {
    prepare(sql) {
      return {bind(...values) {
        const stmt=db.prepare(sql);
        return {run:()=>stmt.run(...values), all:async()=>({results:stmt.all(...values)})};
      }};
    },
    async batch(queries) {
      db.exec('BEGIN');
      try { for(const query of queries) query.run(); db.exec('COMMIT'); }
      catch(e) { db.exec('ROLLBACK'); throw e; }
    }
  };
  const changes = ()=>db.prepare('SELECT total_changes() AS n').get().n;
  const count = ()=>db.prepare('SELECT count(*) AS n FROM qa_grant_history').get().n;
  return {db,d1,changes,count};
}
const account='a'.repeat(64);
const checkout=()=>({packageCode:'premium',ref:'QA-'+crypto.randomUUID(),offer:{amountThb:2999,totalYears:2}});
for(const afterCutoff of [false,true]){
  test('D1 approval at cutoff '+(afterCutoff?'exactly':'minus 1 ms')+' and multiple read-only MY STATUS requests',async t=>{
    const {d1,changes,count}=isolatedD1(t);
    const record=checkout();
    const qa=premiumD1Qa(d1,account,record,afterCutoff);
    assert.equal(await qa.status(),null);
    const [first,...retries]=await Promise.all([qa.confirm(),qa.confirm(),qa.confirm()]);
    for(const result of retries) assert.deepEqual(result,first);
    assert.equal(first.audit.confirmedAt,cutoff-(afterCutoff?0:1));
    assert.equal(first.revision,afterCutoff?1:2);
    assert.equal(first.grant?.days??0,afterCutoff?0:90);
    assert.equal(Date.parse(first.term.effectiveExpiry)-Date.parse(first.term.baseExpiry),
      afterCutoff?0:90*86400000);
    const total=changes();
    for(let i=0;i<5;i++) assert.deepEqual(await qa.status(),first);
    assert.equal(await premiumD1Qa(d1,'b'.repeat(64),record,afterCutoff).status(),null);
    assert.equal(await premiumD1Qa(d1,account,checkout(),afterCutoff).status(),null);
    assert.equal(await premiumD1Qa(d1,account,record,!afterCutoff).status(),null);
    assert.equal(changes(),total);
    assert.equal(count(),afterCutoff?0:1);
  });
}
test('D1 rejects missing receipts and inconsistent member, term, audit, approval, date or revision',async t=>{
  const {db,d1,changes}=isolatedD1(t);
  const qa=premiumD1Qa(d1,account,checkout(),false);
  const valid=await qa.confirm();
  assert.ok(valid.grant);
  for(const sql of [
    "UPDATE qa_grant_history SET receipt_id='other'",
    "UPDATE qa_grant_history SET member_id='other'",
    "UPDATE qa_verify_audits SET member_id='other'",
    "UPDATE qa_verify_audits SET payment_ref='other'",
    'UPDATE qa_verify_audits SET approved=0',
    'UPDATE qa_verify_audits SET confirmed_ms=0',
    'UPDATE qa_verify_audits SET confirmed_ms='+cutoff,
    'UPDATE qa_verify_audits SET confirmed_ms='+(cutoff+1),
    'UPDATE qa_entitlements SET revision=3',
    'UPDATE qa_entitlements SET expire_ms=expire_ms+1',
    'DELETE FROM qa_grant_history'
  ]) {
    db.exec('SAVEPOINT bad');
    db.exec(sql);
    const total=changes();
    assert.equal(await qa.status(),null,sql);
    assert.equal(changes(),total);
    db.exec('ROLLBACK TO bad; RELEASE bad');
  }
  assert.deepEqual(await qa.status(),valid);
});
test('D1 does not change an original after-cutoff audit on retry with a later campaign window',async t=>{
  const {db,d1,count}=isolatedD1(t);
  const record=checkout();
  const qa=premiumD1Qa(d1,account,record,true);
  await qa.confirm();
  db.prepare('UPDATE qa_verify_audits SET confirmed_ms=?').run(cutoff+1);
  assert.equal((await qa.status()).grant,null);
  db.prepare('UPDATE qa_verify_audits SET confirmed_ms=?').run(cutoff-86400000);
  assert.equal((await qa.confirm()).grant,null);
  assert.equal(count(),0);
});

function session(id,digest,expiry) {
  return {async get(key){
    if(key==='session/'+id) return {text:async()=>String(expiry)};
    if(key==='private-qa/v1/customer-session/'+id) return {json:async()=>({
      id:env.PRIVATE_QA_VERIFIED_FIXTURE_CLIENT,subjectDigest:digest,expiresAt:expiry})};
    throw Error('out-of-scope storage key');
  }};
}

test('QA cases require a live linked account and three account-bound evidence reads',async t=>{
  t.mock.method(Date,'now',()=>cutoff-5);
  const sid=crypto.randomUUID(), digest=await subjectDigest(primary);
  let wrong=false, calls=0;
  const qa={...env, QA_LINE_CHANNEL_ID:'2012247942',QA_LIFF_ID:'2012247942-w3oDpgpB',
    QA_MODELING_SUBJECT_SHA256:digest,QA_STORAGE:session(sid,digest,cutoff+1000),
    MY_STATUS_CARE_BACK_EVIDENCE:{async fetch(r) {
      calls++;
      assert.equal(r.method,'GET');
      const member=new URL(r.url).searchParams.get('memberId');
      assert.equal(r.headers.get('x-mmd-account-binding'),await subjectDigest(JSON.stringify([member,'line_X'])));
      const data=JSON.parse(JSON.stringify(example(cutoff-10)).replaceAll(id,member));
      if(member==='CB_QA_applied'){
        data.onePlusOne.grantState='applied';
        data.premium90.grantState='applied';
        data.premium90.historyComplete=false;
      }
      if(member==='CB_QA_review'){
        data.onePlusOne.grantState='unknown';
        data.premium90.historyComplete=false;
        if(wrong) data.memberId='foreign';
      }
      return Response.json(data);
    }}};
  assert.equal(await readScenarios({...qa,QA_STORAGE:session(sid,digest,cutoff-6)},sid,linkedCustomerId),null);
  assert.equal(await readScenarios({...qa,QA_MODELING_SUBJECT_SHA256:await subjectDigest(secondary)},sid,linkedCustomerId),null);
  assert.equal(calls,0);
  const cases=await readScenarios(qa,sid,linkedCustomerId);
  assert.deepEqual(cases,[{onePlusOne:'check',premium90:'eligible'},
    {onePlusOne:'applied',premium90:'recorded'},{onePlusOne:'review',premium90:'review'}]);
  assert.deepEqual(await readScenarios(qa,sid,linkedCustomerId),cases);
  wrong=true;
  assert.equal(await readScenarios(qa,sid,linkedCustomerId),null);
  assert.equal(calls,9);
});

const evidenceDir=join(work,'evidence');
mkdirSync(evidenceDir);
cpSync(join(here,'evidence-staging.mjs'),join(evidenceDir,'index.mjs'));
cpSync(join(root,'../my-status-care-back-evidence-worker/index.mjs'),join(evidenceDir,'evidence-core.mjs'));
const {default:evidenceService}=await import(join(evidenceDir,'index.mjs'));
const evidenceUrl='https://care-back-evidence.internal/v1/member/evidence?memberId=';
test('staging Evidence → MY STATUS retains a verified receipt only for its own history and term',async()=>{
  const member='CB_QA_applied';
  const binding=await subjectDigest(JSON.stringify([member,'line_X']));
  const r=new Request(evidenceUrl+member,{headers:{'x-mmd-account-binding':binding}});
  const row=JSON.parse(JSON.stringify(example(cutoff-1,true)).replaceAll(id,member));
  const p=row.premium90;
  const data={
    MEMBER_HISTORY:{memberId:member,complete:true,memberState:'premium',expiry:row.accountExpiry,
      signupDate:row.onePlusOne.signupDate,binding},
    CAMPAIGN_GRANTS:{memberId:member,onePlusOne:{complete:true,state:'applied'},
      premium90:{complete:true,state:'applied',receipt:{...p.receipt,privateField:'do-not-copy'}}},
    VERIFIED_PREMIUM_EVIDENCE:{memberId:member,complete:true,evidence:p.evidence,entitlement:p.entitlement}
  };
  const services=Object.fromEntries(Object.keys(data).map(k=>[k,{async fetch(req){
    assert.equal(req.method,'GET');
    assert.equal(new URL(req.url).searchParams.get('memberId'),member);
    return Response.json(data[k]);
  }}]));
  assert.equal((await evidenceService.fetch(new Request(evidenceUrl+member),services)).status,404);
  for(let i=0;i<2;i++){
    const result=await (await evidenceService.fetch(r,services)).json();
    assert.deepEqual(result.premium90.receipt,p.receipt);
    assert.deepEqual(assessCare(result,member,cutoff),{onePlusOne:'applied',premium90:'applied',expiresAt:row.accountExpiry});
  }
  const grants=data.CAMPAIGN_GRANTS.premium90;
  grants.receipt.memberId='other';
  assert.equal((await evidenceService.fetch(r,services)).status,403);
  delete grants.receipt;
  const limited=await (await evidenceService.fetch(r,services)).json();
  assert.equal(assessCare(limited,member,cutoff).premium90,'recorded');
  data.MEMBER_HISTORY.binding='b'.repeat(64);
  assert.equal((await evidenceService.fetch(r,services)).status,403);
});

test('staging entry → session and client directory → owner-scoped wallet → V Final',async t=>{
  const built=join(work,'entry');
  const manifest=JSON.parse(readFileSync(join(root,'artifact.json'),'utf8'));
  for(const module of manifest.modules) cpSync(join(root,module.source),join(built,module.name));
  const {default:gateway}=await import(join(built,manifest.main));
  const sid=crypto.randomUUID(), digest=await subjectDigest(primary);
  const qa={...env,QA_STORAGE:session(sid,digest,Date.now()+60000)};
  const headers={cookie:'__Host-mmd-qa='+sid};
  let reads=0;
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(init.method??'GET','GET');
    const formula=url.searchParams.get('filterByFormula');
    if(formula.includes('{QA Client}')) return Response.json({records:[
      {fields:{'QA Client':env.PRIVATE_QA_VERIFIED_FIXTURE_CLIENT,Active:true,Home:'Curated'}},
      {fields:{'QA Client':'qa-private-flush-standard-fixture',Active:true,Home:'Private'}}]});
    assert.match(formula,/qa-home-primary-v1/);
    reads++;
    return Response.json({records:[{fields:promo}]});
  });
  assert.equal((await gateway.fetch(req(),qa,{})).status,401);
  assert.equal((await gateway.fetch(req('',{headers}),{...qa,
    QA_STORAGE:session(sid,await subjectDigest(secondary),Date.now()+60000)},{})).status,403);
  assert.equal(reads,0);
  const get=()=>gateway.fetch(req('',{headers}),qa,{});
  const res=await get();
  assert.equal(res.status,200);
  assert.equal((await res.json()).data.coupons[0].state,'available');
  assert.equal(reads,1);
  if(process.env.CARE_QA_VFINAL_BRIDGE){
    const {runInNewContext}=await import('node:vm');
    const window={};
    const fetch=async(url,init)=>{
      assert.equal(new URL(url,origin).pathname,path);
      assert.equal(init.method,'GET');
      return get();
    };
    runInNewContext(readFileSync(process.env.CARE_QA_VFINAL_BRIDGE,'utf8'),
      {window,fetch,URL,AbortController,Headers,Request,Response,setTimeout,clearTimeout});
    const coupons=await window.MMDBridge.provider.getCoupons();
    assert.equal(window.MMDBridge.isCouponsResolved(coupons),true);
    assert.equal(coupons.items[0].valueLabel,'ส่วนลด 5%');
    assert.equal(coupons.items[0].state,'available');
    assert.equal(reads,2);
  }
});

// Optional offline replay against the original three *synthetic* fixture bindings.
// These sources and the deployed module exports are never committed.
if (base && process.env.CARE_QA_EVIDENCE && process.env.CARE_QA_FIXTURES) {
  test('pinned QA exports → account-bound Evidence → MY STATUS across midnight',async t=>{
    const out=join(work,'evidence-delta');
    composeEvidence(process.env.CARE_QA_EVIDENCE,out);
    const {default:service}=await import(join(out,'modules/index.js'));
    const {QaHistory,QaGrants,QaPremium}=await import(process.env.CARE_QA_FIXTURES);
    const bindings={MEMBER_HISTORY:new QaHistory(),CAMPAIGN_GRANTS:new QaGrants(),
      VERIFIED_PREMIUM_EVIDENCE:new QaPremium()};
    const sid=crypto.randomUUID(), digest=await subjectDigest(primary);
    const qa={...env,QA_LINE_CHANNEL_ID:'2012247942',QA_LIFF_ID:'2012247942-w3oDpgpB',
      QA_MODELING_SUBJECT_SHA256:digest,QA_STORAGE:session(sid,digest,cutoff+5000),
      MY_STATUS_CARE_BACK_EVIDENCE:{fetch:r=>service.fetch(r,bindings)}};
    let time=cutoff-1;
    t.mock.method(Date,'now',()=>time);
    const before=await readScenarios(qa,sid,linkedCustomerId);
    assert.deepEqual(before,[{onePlusOne:'check',premium90:'eligible'},
      {onePlusOne:'applied',premium90:'recorded'},{onePlusOne:'review',premium90:'review'}]);
    for(time of [cutoff,cutoff+1]) {
      const results=await readScenarios(qa,sid,linkedCustomerId);
      assert.deepEqual(results,[{onePlusOne:'closed',premium90:'eligible'},before[1],
        {onePlusOne:'closed',premium90:'review'}]);
    }
    const entry=readFileSync(join(dist,'entry3250.mjs'),'utf8');
    assert.match(entry,/return vfinalCoupons\(r,e,stageAccess,readCouponCheckout\)/);
    assert.match(readFileSync(join(dist,'ui.mjs'),'utf8'),/รอตรวจใบรับ/);
    const drift=join(work,'drift');
    cpSync(base,drift,{recursive:true});
    writeFileSync(join(drift,'ui.mjs'),'changed');
    assert.throws(()=>compose(drift,join(work,'reject')),/Unexpected ui.mjs/);
  });
}

test('SĪGIL Checkout shows the final Bangkok day for Premium only',()=>{
  const copy = 'รับโบนัส +90 วันครั้งเดียวเมื่อยืนยันยอดภายใน 13 ธ.ค. 2569 เวลา 23:59 น. ตามเวลาไทย';
  assert.equal(updateCheckoutDeadline(copy),copy.replace('13 ธ.ค.', '31 ธ.ค.'));
  assert.throws(()=>updateCheckoutDeadline(copy+copy),/Unexpected QA source/);
});

const {accountCoupons} = await import(join(dist,'account-coupons.mjs'));
const {withCouponCheckout} = await import('./compose-616b516a.mjs');
const qaOwner = {...await access(),accountKey:account,standard:true};
function linkedEvidence(data,owner = {accountKey:account,memberId:id}) {
  return {...env,QA_LINE_CHANNEL_ID:'2012247942',QA_LIFF_ID:'2012247942-w3oDpgpB',
    QA_STORAGE:{async get(key) {
      assert.match(key,/^care-back-qa\/v1\/grant-audit\/.*\/QA-CB-STD-.*\/receipt-owner.json$/);
      return {json:async()=>owner};
    }},
    MY_STATUS_CARE_BACK_EVIDENCE:{async fetch(request) {
      assert.equal(request.method,'GET');
      assert.equal(new URL(request.url).searchParams.get('memberId'),id);
      assert.equal(request.headers.get('x-mmd-account-binding'),await subjectDigest(JSON.stringify([id,primary])));
      return Response.json(data);
    }}};
}

test('V Final keeps Wallet and separates the eligible 1+1 from verified Premium status',async t=>{
  const row=example(cutoff-100);
  let now=cutoff-1;
  t.mock.method(Date,'now',()=>now);
  t.mock.method(globalThis,'fetch',async()=>Response.json({records:[{fields:promo}]}));
  const read=async()=>{
    const res=await vfinalCoupons(req(),linkedEvidence(row),async()=>qaOwner,async()=>null);
    assert.equal(res.status,200);
    const data=(await res.json()).data;
    assert.doesNotMatch(JSON.stringify(data),/member-a|signup-a|payment-a|CART99|paymentRef|entitlementId|accountKey|receiptId/);
    return data.coupons;
  };
  const expected=await read();
  assert.deepEqual(expected.map(c=>[c.id,c.state]),[
    ['care-back-premium90','eligible'],['care-back-1plus1','eligible'],['care-back','available']]);
  assert.equal(expected[0].cta,undefined);
  assert.deepEqual(await read(),expected);
  for (const change of [{signupDate:'2026-09-30'},{signupDate:'2026-02-30'},{grantState:'unknown'},
                         {grantState:'applied'},{memberId:'someone-else'}]) {
    row.onePlusOne={...example(cutoff-100).onePlusOne,...change};
    assert.ok(!(await read()).some(c=>c.id==='care-back-1plus1'));
  }
  row.onePlusOne=example(cutoff-100).onePlusOne;
  for(now of [cutoff,cutoff+1]) assert.ok(!(await read()).some(c=>c.id==='care-back-1plus1'));
});
test('Coupons and MY STATUS share the receipt expiry, never infer it from the tier or an old grant',async t=>{
  t.mock.method(Date,'now',()=>cutoff+1);
  const row=example(cutoff-1,true);
  const read=async()=>accountCoupons(req(),linkedEvidence(row),qaOwner);
  const status=assessCare(row,id,cutoff);
  const [issued]=await read();
  assert.equal(issued.state,'issued');
  assert.equal(issued.expiresAt,status.expiresAt);
  assert.equal(issued.cta,undefined);
  assert.match(issued.reference,/^cb90-[a-f0-9]{64}$/);
  assert.equal(issued.issuedAt,new Date(cutoff-1).toISOString());
  assert.equal((await read())[0].reference,issued.reference);
  assert.doesNotMatch(JSON.stringify(issued),/member-a|signup-a|payment-a|paymentRef|entitlementId/);
  delete row.premium90.receipt;
  const [pending]=await read();
  assert.equal(pending.state,'review_required');
  assert.equal(pending.scopeLabel,'รอตรวจใบรับ');
  assert.equal(pending.expiresAt,undefined);
  row.premium90.entitlement.memberId='other';
  assert.equal((await read())[0].expiresAt,undefined);
  for (const owner of [{accountKey:'b'.repeat(64),memberId:id},{accountKey:account,memberId:'CB_QA_eligible'}])
    assert.deepEqual(await accountCoupons(req(),linkedEvidence(row,owner),qaOwner),[]);
  row.memberId='other';
  assert.deepEqual(await read(),[]);
});
test('Only complete, unpaid Premium with a verified current term can open the renewal page',async t=>{
  let now=cutoff-1;
  t.mock.method(Date,'now',()=>now);
  const row=example(cutoff-10);
  row.premium90.evidence=[];
  const read=async(checkout=async()=>null)=>(await accountCoupons(req(),linkedEvidence(row),qaOwner,checkout))[0];
  assert.equal((await read()).cta.url,'/member/liff?intent=renew&view=package');
  assert.match((await read()).scopeLabel,/31 ธ.ค. 2569 เวลา 23:59 น./);
  assert.equal((await read(async()=>({pending:true}))).cta,undefined);
  assert.equal((await read(async()=>{throw Error('bad index')})).cta,undefined);
  row.premium90.historyComplete=false;
  assert.equal((await read()).cta,undefined);
  row.premium90.historyComplete=true;
  now=cutoff;
  assert.equal((await read()).cta,undefined);
});

test('Hosted checkout adapter uses MY STATUS status() only, with the original account and no replay',async t=>{
  const {d1,changes}=isolatedD1(t);
  const record=checkout();
  const qa=premiumD1Qa(d1,account,record,false);
  await qa.confirm(); // Set up the in-memory test database before observing coupon reads.
  const original=await qa.status(), prior=changes();
  const anchor='export async function premiumCheckoutStatusResponse(request, env, ref) {}';
  const source=withCouponCheckout(anchor);
  assert.throws(()=>withCouponCheckout(anchor+anchor));
  assert.doesNotMatch(source,/\.confirm\(|\.start\(|\.put\(/);
  const mod=join(work,'read-only-checkout.mjs');
  writeFileSync(mod,`
    import {premiumD1Qa} from './modules/premium-d1-qa.mjs';
    const receiptStoreForAccount=async(request,env)=>({accountKey:env.key});
    const readReceipt=async(a,tier)=>({record:tier==='premium'?${JSON.stringify(record)}:null});
    ${source}`);
  const {readCouponCheckout}=await import(mod);
  const read=async(key)=>accountCoupons(req(),{...linkedEvidence(null),key,QA_PREMIUM90_DB:d1},qaOwner,readCouponCheckout);
  for(let i=0;i<3;i++){
    const [item]=await read(account);
    assert.equal(item.state,'issued');
    assert.equal(item.expiresAt,new Date(Date.parse(original.term.effectiveExpiry)+7*3600000).toISOString().slice(0,10));
    assert.equal(item.cta,undefined);
  }
  assert.equal((await read('b'.repeat(64)))[0].state,'review_required');
  const [verified]=await read(account);
  const status=async (query,who=qaOwner)=>{
    const response=await vfinalCoupons(req(query),{...linkedEvidence(null),key:who.accountKey,QA_PREMIUM90_DB:d1},
      async()=>who,readCouponCheckout);
    assert.equal(response.headers.get('cache-control'),'private, no-store');
    return response;
  };
  const query='?status='+verified.reference;
  for(let i=0;i<2;i++) assert.deepEqual((await (await status(query)).json()).data.coupons,[verified]);
  assert.deepEqual((await (await status(query,{...qaOwner,accountKey:'b'.repeat(64)})).json()).data.coupons,[]);
  assert.deepEqual((await (await status('?status=cb90-'+'0'.repeat(64))).json()).data.coupons,[]);
  for(const invalid of [query+'&owner=x',query+'&status='+verified.reference,'?status='+record.ref])
    assert.equal((await status(invalid)).status,400);
  assert.match(verified.reference,/^cb90-[a-f0-9]{64}$/);
  assert.equal(verified.issuedAt,new Date(original.audit.confirmedAt).toISOString());
  assert.doesNotMatch(JSON.stringify(verified),/QA-|paymentRef|entitlementId|accountKey|receiptId/);
  const sameDay=async (key,change)=> (await accountCoupons(req(),linkedEvidence(null),
    {...qaOwner,accountKey:key},async()=>({...original,...change})))[0];
  assert.notEqual((await sameDay('b'.repeat(64),{})).reference,verified.reference);
  assert.notEqual((await sameDay(account,{grant:{...original.grant,id:'another'}})).reference,verified.reference);
  assert.equal((await sameDay(account,{audit:{...original.audit,paymentRef:'another'}})).reference,undefined);
  assert.equal(changes(),prior);
  assert.deepEqual(await qa.status(),original);
});

test('1+1 is bound to the isolated QA receipt allocation, never a switcher example or a failed read',async t=>{
  let now=cutoff-1;
  t.mock.method(Date,'now',()=>now);
  const refs=['QA-CB-STD-20261125-CC07','QA-CB-PRE-20261015-CC07'];
  // Substitute only the two pin sets in temporary modules. No test override
  // can be supplied via the Worker environment, request, or browser.
  const owners=await Promise.all([primary,secondary].map(async(subject,i)=>{
    const memberId='test-owner-'+i;
    const accountKey=await subjectDigest('kenji-cta/checkout/v2:'+await subjectDigest(subject));
    return {memberId,accountKey,subject,member:await subjectDigest(memberId),
      pin:await subjectDigest(JSON.stringify(['qa-1plus1-v1',memberId,accountKey,refs[i]]))};
  }));
  async function fixture(dir,source,field) {
    let n=0;
    const code=readFileSync(join(dir,source),'utf8').replace(/'[a-f0-9]{64}'/g,()=>"'"+owners[n++][field]+"'");
    assert.equal(n,2);
    const path=join(dir,'qa-'+source);
    writeFileSync(path,code);
    return import(path);
  }
  const {default:service}=await fixture(evidenceDir,'index.mjs','member');
  const {accountCoupons:read}=await fixture(dist,'account-coupons.mjs','pin');
  let historyStatus=404,storageReads=0;
  const missing={fetch:async r=>{assert.equal(r.method,'GET');return new Response(null,{status:404})}};
  const services={CAMPAIGN_GRANTS:missing,VERIFIED_PREMIUM_EVIDENCE:missing,
    MEMBER_HISTORY:{fetch:async()=>new Response(null,{status:historyStatus})}};
  const run=async(i,{owner=owners[i],access={},environment={}}={})=>{
    const qa={...env,QA_LINE_CHANNEL_ID:'2012247942',QA_LIFF_ID:'2012247942-w3oDpgpB',
      QA_STORAGE:{async get(key){
        storageReads++;
        assert.equal(key,'care-back-qa/v1/grant-audit/20261127-cc07/'+refs[i]+'/receipt-owner.json');
        return {json:async()=>({accountKey:owner.accountKey,memberId:owner.memberId})};
      }},
      MY_STATUS_CARE_BACK_EVIDENCE:{fetch:r=>service.fetch(r,services)},...environment};
    const {subject,accountKey}=owners[i];
    return read(req(),qa,{...qaOwner,standard:i===0,subject,accountKey,...access},async()=>null);
  };
  const eligible=await run(0);
  assert.equal(eligible.length,1);
  assert.equal(eligible[0].id,'care-back-1plus1');
  assert.equal(eligible[0].state,'eligible');
  assert.equal(eligible[0].scopeLabel,'บัญชีทดสอบ');
  assert.doesNotMatch(JSON.stringify(eligible),/test-owner|accountKey|memberId|CB_QA_/);
  assert.deepEqual(await run(0),eligible);
  assert.equal(storageReads,2);
  assert.deepEqual(await run(1),[]); // already applied
  for (const bad of [{owner:owners[1]},{owner:{...owners[0],memberId:owners[1].memberId}},
    {access:{subject:secondary}},{owner:{...owners[0],memberId:'CB_QA_eligible'}},
    {environment:{PRIVATE_HANDOFF_QA:'false'}},{environment:{QA_ENABLED:'false'}}])
    assert.deepEqual(await run(0,bad),[]);
  for (historyStatus of [200,403,503]) assert.deepEqual(await run(0),[]);
  historyStatus=404;
  for (now of [cutoff,cutoff+1]) assert.deepEqual(await run(0),[]);
});
