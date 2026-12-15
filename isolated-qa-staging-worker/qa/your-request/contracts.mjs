import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const modules=resolve(process.env.QA_MODULES||'qa-delta');
const {handleYourRequestQa,readYourRequests,readYourRequestPhoto,path}=await import(pathToFileURL(resolve(modules,'your-request-qa.mjs')));
const {subjectDigest}=await import(pathToFileURL(resolve(modules,'private-handoff/customer-identity.mjs')));
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const C='U'+'c'.repeat(32),A='U'+'a'.repeat(32);
const pngC=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9r8AAAAASUVORK5CYII=','base64'));
const pngA=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=','base64'));
function memory(){
  const map=new Map();
  return {map,async get(key){const b=map.get(key);return b===undefined?null:{json:async()=>JSON.parse(new TextDecoder().decode(b)),arrayBuffer:async()=>b.slice().buffer};},
    async put(key,body,opts){if(opts?.onlyIf?.etagDoesNotMatch==='*'&&map.has(key))return null;map.set(key,typeof body==='string'?new TextEncoder().encode(body):new Uint8Array(body).slice());return {etag:'test'};}};
}
async function account(subject,fixtureId){return {subject,fixtureId,accountKey:await subjectDigest('kenji-cta/checkout/v2:'+await subjectDigest(subject))};}
async function fixture(){
  const storage=memory();
  const ec=await account(C,'qa-private-line-fixture'),ea=await account(A,'qa-private-line-second-fixture');
  const env={QA_ENABLED:'true',PRIVATE_HANDOFF_QA:'true',QA_LIFF_ID:'2012247942-w3oDpgpB',QA_LINE_SUBJECT:C,PRIVATE_QA_VERIFIED_FIXTURE_CLIENT:ec.fixtureId,PRIVATE_QA_CLIENT_BY_SUBJECT:{[C]:ec.fixtureId,[A]:ea.fixtureId},QA_STORAGE:storage};
  const accounts={C:ec,A:ea};
  const call=(slot,form,extra={})=>{
    const request=new Request(extra.url||origin+path,{method:form?'POST':'GET',headers:form?{origin:extra.origin||origin}:undefined,body:form});
    return handleYourRequestQa(request,env,async()=>accounts[slot]??null);
  };
  const begin=async slot=>{
    const f=new FormData();f.set('action','begin');
    assert.equal((await call(slot,f)).status,303);
    return JSON.parse(new TextDecoder().decode(storage.map.get('kenji-your-request/v1/'+slot+'/request.json')));
  };
  const answer=(p,text,bytes=pngC,type='image/png')=>{
    const f=new FormData();f.set('action','answer');f.set('request_id',p.request_id);f.set('followup_id',p.kenji_followup.followup_id);f.set('answer',text);f.set('photo',new Blob([bytes],{type}),'photo.png');return f;
  };
  return {storage,env,accounts,call,begin,answer};
}
test('Two actual-session-shaped fixtures: separate original requests, text and image bytes read back through private reader',async()=>{
  const f=await fixture();
  const before=await readYourRequests(f.env);assert.equal(before.items.filter(x=>x.answer_recorded).length,0);
  const c=await f.begin('C'),a=await f.begin('A');
  assert.notEqual(c.request_id,a.request_id);
  assert.equal((await f.call('C',f.answer(c,'QA C answer',pngC))).status,303);
  let read=await readYourRequests(f.env);
  assert.equal(read.items.find(x=>x.slot==='C').answer,'QA C answer');
  assert.equal(read.items.find(x=>x.slot==='A').answer,null);
  assert.equal(await readYourRequestPhoto(f.env,'A'),null);
  assert.equal((await f.call('A',f.answer(a,'QA A answer',pngA))).status,303);
  read=await readYourRequests(f.env);
  assert.equal(read.items.every(x=>x.recipient_verified&&x.photo_verified&&x.answer_recorded),true);
  assert.equal(read.items.find(x=>x.slot==='A').answer,'QA A answer');
  for(const [slot,png,p] of [['C',pngC,c],['A',pngA,a]]){
    const media=await readYourRequestPhoto(f.env,slot);
    assert.equal(media.mime,'image/png');assert.deepEqual(new Uint8Array(media.bytes),png);
    assert.deepEqual(JSON.parse(new TextDecoder().decode(f.storage.map.get('kenji-your-request/v1/'+slot+'/request.json'))),p);
  }
  assert.doesNotMatch(JSON.stringify(read),/owner_key|fixture_id|U[a-f0-9]{32}|followup_id/);
});
test('Reject swapped account, wrong prompt, anonymous, foreign origin, wrong host, forged session metadata',async()=>{
  const f=await fixture(),c=await f.begin('C'),a=await f.begin('A');
  assert.equal((await f.call('A',f.answer(c,'wrong'))).status,409);
  const conflict=f.answer(a,'wrong prompt');conflict.set('followup_id',c.kenji_followup.followup_id);
  assert.equal((await f.call('A',conflict)).status,409);
  assert.equal((await f.call('Z',f.answer(c,'anonymous'))).status,401);
  assert.equal((await f.call('C',f.answer(c,'wrong origin'),{origin:'https://example.net'})).status,403);
  assert.equal((await f.call('C',f.answer(c,'wrong host'),{url:'https://mmdbkk.com'+path})).status,404);
  f.accounts.C.accountKey=f.accounts.A.accountKey;
  assert.equal((await f.call('C',f.answer(c,'forged owner'))).status,401);
  assert.equal([...f.storage.map.keys()].filter(x=>x.endsWith('answer.bin')).length,0);
});
test('Reject mislabeled photo, unsupported format, expired prompt, wrong reference and oversize',async()=>{
  const f=await fixture(),c=await f.begin('C');
  assert.equal((await f.call('C',f.answer(c,'bad',new Uint8Array(20),'image/png'))).status,400);
  assert.equal((await f.call('C',f.answer(c,'bad type',pngC,'image/svg+xml'))).status,400);
  assert.equal((await f.call('C',f.answer(c,'oversize',new Uint8Array(3*1024*1024+1)))).status,400);
  assert.equal((await f.call('C',f.answer(c,'x'.repeat(1001)))).status,400);
  c.kenji_followup.expires_at=new Date(0).toISOString();
  f.storage.map.set('kenji-your-request/v1/C/request.json',new TextEncoder().encode(JSON.stringify(c)));
  assert.equal((await f.call('C',f.answer(c,'expired'))).status,409);
  assert.equal(await readYourRequestPhoto(f.env,'C'),null);
});
test('Atomic conditional write rejects duplicate/concurrent answer; no replacement',async()=>{
  const f=await fixture(),c=await f.begin('C');
  const replies=await Promise.all([f.call('C',f.answer(c,'first')),f.call('C',f.answer(c,'second',pngA))]);
  assert.deepEqual(replies.map(x=>x.status).sort(),[303,409]);
  const prior=(await readYourRequests(f.env)).items.find(x=>x.slot==='C').answer;
  assert.equal((await f.call('C',f.answer(c,'third'))).status,409);
  assert.equal((await readYourRequests(f.env)).items.find(x=>x.slot==='C').answer,prior);
});
test('Database readback corruption fails closed rather than showing a placeholder/photo success',async()=>{
  const f=await fixture(),c=await f.begin('C');await f.call('C',f.answer(c,'correct'));
  const obj=f.storage.map.get('kenji-your-request/v1/C/answer.bin');obj[obj.length-5]^=1;
  assert.equal((await readYourRequests(f.env)).ok,false);
  await assert.rejects(()=>readYourRequestPhoto(f.env,'C'));
  assert.equal((await f.call('C')).status,503);
});
test('QA flag and two distinct allowlisted accounts required; other routes unchanged',async()=>{
  const f=await fixture();f.env.PRIVATE_QA_CLIENT_BY_SUBJECT={};
  assert.equal((await f.call('C')).status,503);
  assert.equal((await readYourRequests(f.env)).ok,false);
  assert.equal(await handleYourRequestQa(new Request(origin+'/my-mmd/home'),f.env,async()=>null),null);
});

test('Existing By Your Request Owner route renders the actual saved text and protected image; other roles and public callers denied',async()=>{
  const {handleByYourRequestAdmin}=await import('../../../admin-worker/src/by-your-request-admin.js');
  const f=await fixture(),c=await f.begin('C'),a=await f.begin('A');
  await f.call('C',f.answer(c,'<script>QA C</script>',pngC));
  await f.call('A',f.answer(a,'QA A actual reply',pngA));
  const adminEnv={KENJI_PAYMENT_QA_EVIDENCE:{readYourRequests:()=>readYourRequests(f.env),readYourRequestPhoto:slot=>readYourRequestPhoto(f.env,slot)}};
  const page='https://mmdbkk.com/internal/admin/my-mmd/your-request?qa_followups=1';
  const api='https://mmdbkk.com/v1/admin/my-mmd/your-request?qa_photo=';
  const owner={id:'qa-owner',role:'owner'};
  const run=(url,actor=owner)=>handleByYourRequestAdmin(new Request(url),adminEnv,actor);
  const response=await run(page);assert.equal(response.status,200);
  const html=await response.text();
  assert.match(html,/By Your Request · Kenji QA/);
  assert.match(html,/&lt;script&gt;QA C&lt;\/script&gt;/);
  assert.doesNotMatch(html,/<script>QA C/);
  assert.match(html,/QA A actual reply/);
  for(const [slot,png] of [['C',pngC],['A',pngA]]){
    assert.ok(html.includes('src="/v1/admin/my-mmd/your-request?qa_photo='+slot+'"'));
    const image=await run(api+slot);assert.equal(image.status,200);
    assert.equal(image.headers.get('content-type'),'image/png');
    assert.equal(image.headers.get('cache-control'),'private, no-store');
    assert.deepEqual(new Uint8Array(await image.arrayBuffer()),png);
    assert.equal((await run(api+slot,{id:'other',role:'admin'})).status,403);
    assert.equal((await run(api+slot,null)).status,401);
  }
  assert.equal((await run(page,{id:'other',role:'admin'})).status,403);
  assert.equal((await run(page+'&qa_photo=A')).status,400);
  assert.equal((await run(api+'C&qa_photo=A')).status,400);
  assert.equal((await run(api+'Z')).status,400);
});
