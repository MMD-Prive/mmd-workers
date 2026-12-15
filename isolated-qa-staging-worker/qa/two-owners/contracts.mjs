import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const {jobTrialResponse}=await import(pathToFileURL(resolve(process.env.QA_MODULES||'candidate','qa-job-payments.mjs')));
const m={subject:'U'+'1'.repeat(32),fixtureId:'qa-private-line-fixture'};
const h={subject:'U'+'2'.repeat(32),fixtureId:'qa-private-line-second-fixture'};
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const rows=new Map();
const env={QA_ENABLED:'true',PRIVATE_HANDOFF_QA:'true',QA_JOB_REVIEW_ENABLED:'true',QA_LIFF_ID:'2012247942-w3oDpgpB',
 QA_JOB_FIXTURE_LEDGER_V1:{version:'modeling-v1'},QA_LINE_SUBJECT:m.subject,
 PRIVATE_QA_VERIFIED_FIXTURE_CLIENT:m.fixtureId,PRIVATE_QA_CLIENT_BY_SUBJECT:{[h.subject]:h.fixtureId},
 QA_STORAGE:{async get(k){return rows.get(k)},async put(k,v,opts){
  if(rows.has(k)&&opts.onlyIf.etagDoesNotMatch==='*')return null;
  const obj={etag:'qa',size:v.length,json:async()=>JSON.parse(v)};rows.set(k,obj);return obj;
 }}};
const run=(actor,id,body)=>jobTrialResponse(new Request(origin+'/qa/kenji-cta/resume/member/payments/job-trial/QA-'+id,
 body?{method:'POST',headers:{origin},body}:{}),env,actor,(_,body)=>new Response(body));
const pairs=[[m,'C','6,000.00'],[h,'A','8,300.00']];
for(const [actor,id,amount] of pairs)test('QA '+id+' due '+amount,async()=>{
 const res=await run(actor,id);assert.equal(res.status,200);const html=await res.text();
 assert.ok(html.includes('<h2>'+amount+' บาท</h2>'));assert.ok(html.includes('value="submit"'));
});
test('distinct fixture ownership in both directions',async()=>{
 for(const [actor,id] of pairs){
  assert.equal((await run(actor,id==='A'?'C':'A')).status,403);
  assert.equal((await run({...actor,fixtureId:'unlinked'},id)).status,403);
 }
});
test('proof hides submit and old link cannot write twice',async t=>{
 rows.clear();
 for(const [actor,id] of pairs)await t.test(id,async()=>{
  const html=await (await run(actor,id)).text();
  const post=()=>new URLSearchParams({action:'submit',fixture:html.match(/name="fixture" value="([^"]+)"/)[1]});
  const other=actor===m?h:m;
  assert.equal((await run(other,id,post())).status,403);
  const results=await Promise.all([run(actor,id,post()),run(actor,id,post())]);
  assert.deepEqual(results.map(r=>r.status).sort(),[303,409]);
  const after=await (await run(actor,id)).text();
  assert.match(after,/รอตรวจสอบ/);assert.doesNotMatch(after,/value="submit"/);
  const before=rows.size;
  assert.equal((await run(actor,id,post())).status,409);
  assert.equal(rows.size,before);
 });
 assert.equal(rows.size,2);
});
test('server evidence identifies both accounts without storing LINE identity',async()=>{
 const events=[];
 const observed={...env,QA_PAYMENT_EVIDENCE_ENABLED:'true',QA_LINE_CHANNEL_ID:'2012247942',
  QA_STORAGE:{get:async()=>null,put:async(k,v)=>{events.push(JSON.parse(v));return {etag:'1'}}}};
 for(const [actor,id] of pairs){
  const req=new Request(origin+'/qa/kenji-cta/resume/member/payments/job-trial/QA-'+id);
  const res=await jobTrialResponse(req,observed,actor,(_,body)=>new Response(body));
  assert.equal(res.status,200);
 }
 assert.deepEqual(events.map(e=>[e.check,e.account,e.refs[0],e.outcome]),[
  ['job-deposit','primary','QA#f81da2fd78d3c46b','observed'],
  ['job-final','secondary','QA#933528cbffed49dd','observed']]);
 for(const a of [m,h])assert.ok(!JSON.stringify(events).includes(a.subject));
});
