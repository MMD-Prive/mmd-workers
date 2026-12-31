import test from 'node:test';
import assert from 'node:assert/strict';
import {CANDIDATE_SHA,runSignup22PostPaymentCheck,runEliteCardPreview} from './post-payment-projection-3943.mjs';
import {resumeNews,NEWS_BASE,patchNews,patchHandoff,BASE_VERSION,SOURCE_PINS,SOURCE_SHA,compose,ELITE_BASE,patchElitePreviewHandoff,ELITE_INPUT_BASE,isElitePreviewQuery,patchEliteInputHandoff} from './compose-3943.mjs';

test('QA adapter uses exact reviewed-proof write-through on four existing synthetic paid entitlements, with no external fetch',async()=>{
  const oldFetch=globalThis.fetch;
  globalThis.fetch=()=>{throw Error('external_fetch_forbidden');};
  try{
    const outcome=await runSignup22PostPaymentCheck();
    assert.equal(outcome.candidate_sha,CANDIDATE_SHA);
    assert.equal(outcome.environment,'isolated-qa');
    assert.equal(outcome.production_write,false);
    assert.equal(outcome.real_payment,false);
    assert.equal(outcome.persistent_write,false);
    assert.equal(outcome.ok,true,JSON.stringify(outcome));
    assert.equal(outcome.approved_packages,4);
    assert.deepEqual(outcome.results.map(r=>r.amount_thb),[690,4990,1199,2999]);
    assert.deepEqual(outcome.results.map(r=>r.bonus_days),[0,0,180,180]);
    for(const r of outcome.results){
      assert.equal(r.receipt,'existing_paid');
      assert.equal(r.liff_status,'materialized');
      assert.equal(r.simulated_session_patches,1);
      for(const key of ['passed','original_expiry_preserved','original_time_preserved','dry_run_no_write','replay_no_write','immutable_payment_proof_member_entitlement'])assert.equal(r[key],true,key);
      assert.equal(r.guards.length,4);
    }
  }finally{globalThis.fetch=oldFetch;}
});

test('news delta requires explicit scope and matching QA version',async()=>{
  await assert.rejects(compose('','','',NEWS_BASE),/version mismatch/);
  await assert.rejects(compose('','','',BASE_VERSION,'news'),/version mismatch/);
  await assert.rejects(compose('','','',NEWS_BASE,'unknown'),/Unknown QA scope/);
});
test('QA overlay rejects baseline drift and pins source dependencies',()=>{
  assert.equal(BASE_VERSION,'f8b23b2f-09b0-48ec-96f8-c30676d0225b');
  assert.equal(CANDIDATE_SHA,SOURCE_SHA);
  assert.equal(Object.keys(SOURCE_PINS).length,15);
  assert.throws(()=>patchHandoff('unexpected new baseline'),/baseline mismatch/);
});

test('reject a drifted deployment before reading or writing files',async()=>{
  await assert.rejects(compose('','','','stale'),/version mismatch/);
});

test('v445 news return only for the same pending chooser and exact news callback',()=>{
  const path='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/member/liff';
  const fields='?intent=status&return_to=%2Fmy-mmd%2Fentry&view=home&section=updates';
  const query=fields+'&code=example&state=example';
  const resume=(q,marker='1000',now=1100)=>resumeNews(new URL(path+q),'1000',marker,now);
  assert.equal(resume(query),true);
  assert.equal(resume(query+'&liffClientId=example'),true);
  for(const q of [fields,query.replace('updates','other'),query.replace('home','overview'),
    query.replace('intent=status','intent=renew'),query.replace('entry','other'),query.replace('code=','error='),
    ...['&campaign=x','&next=x','&section=updates','&return_to=x','&liff.state=x','&error=x','#bad'].map(s=>query+s)]){
    assert.equal(resume(q),false,q);
  }
  for(const [marker,now] of [[null,1100],['2000',1100],['1000',601000],['1000',999]]) assert.equal(resume(query,marker,now),false);
  assert.equal(NEWS_BASE,'edad25c2-91d8-4f07-8b35-9181dcb0ceab');
  assert.throws(()=>patchNews('other'),/drift/);
});

test('Elite diagnostic card is based only on the existing #3943 fixture, with original expiry and no member actions',async()=>{
  const fetch=globalThis.fetch;
  globalThis.fetch=()=>{throw Error('external fetch forbidden')};
  try{
    const r=await runEliteCardPreview();
    assert.equal(r.status,200);
    assert.match(r.headers.get('content-type'),/text\/html/);
    assert.match(r.headers.get('cache-control'),/no-store/);
    assert.match(r.headers.get('content-security-policy'),/default-src 'none'/);
    const html=await r.text();
    assert.match(html,/data-qa-preview="3980" data-fixture="3943"/);
    assert.match(html,/member-card\/elite\.webp/);
    assert.match(html,/26 ธ\.ค\. 2571/);
    assert.match(html,/฿4,990 · 2 ปี/);
    assert.match(html,/แพ็กเกจทดสอบ/);
    assert.match(html,/ไม่ใช่สิทธิ์สมาชิกจริง/);
    assert.doesNotMatch(html,/<(?:script|form|button|a)(?:\s|>)/i);
    assert.doesNotMatch(html,/mmd_member|member_id|line_user_id|qa_signup22_elite/);
  }finally{globalThis.fetch=fetch}
});
test('Elite QA composer rejects a stale release or unpinned handoff',async()=>{
  await assert.rejects(compose('','','',BASE_VERSION,'elite-preview'),/version mismatch/);
  assert.equal(ELITE_BASE,'7fe988d5-cf90-406c-8fb3-09fa6df2ad56');
  assert.throws(()=>patchElitePreviewHandoff('unexpected source'),/drift/);
});


test('Elite preview accepts only the observed ChatGPT UTM on the existing QA query',()=>{
  const path='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/qa/kenji-membership/signup/post-payment-check';
  const check=q=>isElitePreviewQuery(new URL(path+q));
  assert.equal(check('?candidate=3943&view=elite-card'),true);
  assert.equal(check('?candidate=3943&view=elite-card&utm_source=chatgpt.com'),true);
  assert.equal(check('?utm_source=chatgpt.com&view=elite-card&candidate=3943'),true);
  for(const q of ['?candidate=3943','?view=elite-card','?candidate=3982&view=elite-card',
    '?candidate=3943&view=premium-card','?candidate=3943&view=elite-card&utm_source=other',
    '?candidate=3943&view=elite-card&utm_source=chatgpt.com&utm_source=chatgpt.com',
    '?candidate=3943&view=elite-card&candidate=3943',
    '?candidate=3943&view=elite-card&view=elite-card',
    '?candidate=3943&view=elite-card&unknown=x',
    '?candidate=3943&view=elite-card&return_to=x']){
    assert.equal(check(q),false,q);
  }
});
test('Elite input delta is version pinned and cannot patch an unverified handoff',async()=>{
  assert.equal(ELITE_INPUT_BASE,'9d63cec1-0d59-4857-b855-911b81ae599a');
  await assert.rejects(compose('','','',ELITE_BASE,'elite-input'),/version mismatch/);
  assert.throws(()=>patchEliteInputHandoff('unverified source'),/drift/);
});

import {renderStatusCards,isStatusQuery,statusChanges} from './compose-3943.mjs';
import {homeGrants,confirmedStatusText} from './home-grants.mjs';
test('MY STATUS accepts only exact fixture selectors, retains the version guard',async()=>{
  const url=q=>new URL('https://example.invalid/?candidate=3943&view=status-cards'+q);
  assert.ok(isStatusQuery(url('')));
  assert.ok(isStatusQuery(url('&utm_source=chatgpt.com')));
  for(const tail of ['&candidate=3943','&view=status-cards','&world=private','&utm_source=other','&utm_source=chatgpt.com&utm_source=chatgpt.com']){
    assert.equal(isStatusQuery(url(tail)),false);
  }
  assert.throws(()=>statusChanges('','',''),/source mismatch/);
  await assert.rejects(compose('','','',ELITE_INPUT_BASE,'status-cards'),/version mismatch/);
});
test('MY STATUS renders 4 separate dry-run fixtures, rejects cross-world data and fails closed',async()=>{
  const result=await runSignup22PostPaymentCheck();
  const lookup=async pkg=>({...result.results.find(r=>r.package_code===pkg),
    fixture_paid_at:new Date(Date.now()-86400000).toISOString(),
    fixture_expire_at:new Date(Date.now()+86400000).toISOString()});
  const res=await renderStatusCards(lookup,homeGrants,confirmedStatusText);
  assert.equal(res.status,200);
  const body=await res.text();
  assert.equal(body.match(/<section /g).length,4);
  for(const asset of ['member','elite','standard','premium'])assert.ok(body.includes('/member-card/'+asset+'.webp'));
  assert.doesNotMatch(body,/<script|<form|<button|<a /i);
  assert.equal(res.headers.get('cache-control'),'private, no-store');
  const leak=async(...args)=>{
    const data=await (await homeGrants(...args)).json();
    if(!data.rows.length)data.rows.push({label:'unexpected'});
    return Response.json(data);
  };
  assert.equal((await renderStatusCards(lookup,leak,confirmedStatusText)).status,503);
});

import {runInNewContext} from 'node:vm';
import {preferPublicReceipts,patchHomeStatus,HOME_BASE} from './compose-3943.mjs';

test('Home patch rejects a stale deployment, modified input or missing anchors',async()=>{
  assert.notEqual(HOME_BASE,ELITE_INPUT_BASE);
  await assert.rejects(compose('','','',ELITE_INPUT_BASE,'home-status'),/version mismatch/);
  assert.throws(()=>patchHomeStatus('',''),/source mismatch/);
  assert.throws(()=>preferPublicReceipts('',()=>{}),/reader drift/);
});

test('Public Home reads confirmed rows before Curated and never masks a failed lookup',async()=>{
  let source=[
    "    if(world==='public'){",
    "      const profile=await fetch('/member/kenji/profile');",
    "      return profile;",
    "    }",
    "    if(world==='private'){return 'private';}",
    "    if(!data.ok||data.world!==world||!Array.isArray(data.rows))throw Error();",
    "    return data.rows;"
  ].join('\n');
  preferPublicReceipts(source,(a,b)=>{
    assert.equal(source.split(a).length,2);
    source=source.replace(a,()=>b);
  });
  const run=runInNewContext('(async (world,data,fetch,badge)=>{'+source+'})');
  let calls=0;
  const lookup=async path=>{calls++;assert.equal(path,'/member/kenji/profile');return 'demo';};
  const show=rows=>run('public',{ok:true,world:'public',rows},lookup,{});
  const member={label:'MMD Member',ref:'03501',end:new Date(Date.now()+86400000).toISOString()};
  const elite={...member,label:'Elite',ref:'00002'};
  for(const rows of [[member],[elite],[member,elite]])assert.deepEqual(await show(rows),rows);
  for(const row of [{label:'Standard'},{label:'Premium'},{end:null},{end:'2020-01-01'},{ref:'bad'}])
    await assert.rejects(show([{...member,...row}]));
  await assert.rejects(show([member,member]));
  await assert.rejects(run('public',{ok:true,world:'private',rows:[]},lookup,{}));
  await assert.rejects(run('public',{ok:false,world:'public',rows:[]},lookup,{}));
  assert.equal(await run('private',null,lookup,{}),'private');
  assert.equal(calls,0);
  assert.equal(await show([]),'demo');
  assert.equal(calls,1);
});
