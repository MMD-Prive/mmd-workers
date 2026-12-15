import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const {jobTrialResponse}=await import(pathToFileURL(resolve(process.env.QA_MODULES||'candidate','qa-job-payments.mjs')));
const m={subject:'U'+'1'.repeat(32),fixtureId:'qa-private-line-fixture'};
const h={subject:'U'+'2'.repeat(32),fixtureId:'qa-private-line-second-fixture'};
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const rows=new Map();
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const fixture=JSON.parse(readFileSync(new URL('./fixtures.json',import.meta.url)));
const actors=[[m,'C','QA-M-C','deposit',6000],[h,'A','QA-H-A','final',8300]];
const base='https://api.airtable.com/v0/appTHAbI1W34FPxUg/';
const payments='tblxE7ysGU2oNLBv0';
function setup(t){
 const db=structuredClone(fixture),storage=new Map(),writes=[];
 const env={QA_ENABLED:'true',PRIVATE_HANDOFF_QA:'true',QA_JOB_REVIEW_ENABLED:'true',QA_LIFF_ID:'2012247942-w3oDpgpB',
 QA_JOB_FIXTURE_LEDGER_V1:{version:'modeling-v1'},QA_LINE_SUBJECT:m.subject,AIRTABLE_API_KEY:'offline',
 PRIVATE_QA_VERIFIED_FIXTURE_CLIENT:m.fixtureId,PRIVATE_QA_CLIENT_BY_SUBJECT:{[h.subject]:h.fixtureId},
 QA_STORAGE:{async get(k){return storage.get(k)},async put(k,v,opts){
  if(storage.has(k)&&opts.onlyIf.etagDoesNotMatch==='*')return null;
  storage.set(k,v);return {etag:'stored'};
 }}};
 for(const [actor,id,prefix,stage,amount] of actors){
   const ref=prefix+'-'+stage;
   const owner=createHash('sha256').update('job-slip-trial-v1:'+actor.subject+':'+prefix+'-session').digest('hex');
   const slip={simulationOnly:true,job:'QA-'+id,ref,stage,amountSatang:amount*100,currency:'THB',slipId:'TEST-'+ref+'-01'};
   const row={schema:'job-trial-v1',state:'review',owner,slip,sentAt:'2026-12-15T05:00:00.000Z',confirmedAt:null,receipt:null};
   storage.set('qa-job-simulation/v1/'+owner+'/'+ref+'.json',{size:500,etag:'sample',json:async()=>row});
 }
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   assert.ok(url.startsWith(base));assert.equal(opts.redirect,'error');
   const [table,record]=url.slice(base.length).split('?')[0].split('/');
   if(opts.method==='GET'){
    if(record)return Response.json(db[table].find(r=>r.id===record));
    const formula=new URL(url).searchParams.get('filterByFormula');
    const [,key,value]=formula.match(/^\{([^}]+)\}='([^']+)'$/);
    return Response.json({records:db[table].filter(x=>x.fields[key]===value)});
   }
   assert.equal(table,payments);assert.equal(opts.method,'PATCH');
   const {fields}=JSON.parse(opts.body);
   assert.deepEqual(Object.keys(fields),['qa_slip_receipt']);
   const target=db[table].find(r=>r.id===record);
   writes.push(fields.qa_slip_receipt);
   Object.assign(target.fields,fields);
   if(db.timeout)throw Error('response lost');
   return Response.json(target);
 });
 const run=(actor,id,body)=>jobTrialResponse(new Request(origin+'/qa/kenji-cta/resume/member/payments/job-trial/QA-'+id,
 body?{method:'POST',headers:{origin},body}:{}),env,actor,(_,body)=>new Response(body));
 return {db,run,writes,storage};
}
for(const [actor,id,prefix,stage,amount] of actors)test('QA '+id+' linked slip and duplicate hold',async t=>{
 const {run,writes}=setup(t);
 const res=await run(actor,id);assert.equal(res.status,200);
 const html=await res.text();
 assert.ok(html.includes(amount.toLocaleString('en-US')+'.00 บาท'));
 const post=()=>new URLSearchParams({action:'save_qa',fixture:html.match(/name="fixture" value="([^"]+)"/)[1]});
 assert.equal((await run(actor===m?h:m,id,post())).status,403);
 assert.equal(writes.length,0);
 const rs=await Promise.all([run(actor,id,post()),run(actor,id,post())]);
 assert.deepEqual(rs.map(r=>r.status).sort(),[303,409]);
 const after=await (await run(actor,id)).text();
 assert.match(after,/Payments QA · บันทึกสลิปแล้ว/);assert.doesNotMatch(after,/<form/);
 assert.equal((await run(actor,id,post())).status,409);
 assert.deepEqual(writes,['TEST-'+prefix+'-'+stage+'-01']);
});
test('lost PATCH response reconciles once',async t=>{
 const {run,db,writes}=setup(t);db.timeout=true;
 const html=await (await run(m,'C')).text();
 const body=new URLSearchParams({action:'save_qa',fixture:html.match(/name="fixture" value="([^"]+)"/)[1]});
 assert.equal((await run(m,'C',body)).status,303);assert.equal(writes.length,1);
});
for(const change of [{Amount:1},{'QA Member':[]},{'Job Session':[]},{environment:'live'},{notification_mode:'on'},{sales_reporting:'include'},{qa_slip_receipt:'other'}])
 test('block mismatch '+Object.keys(change)[0],async t=>{
  const {db,run,writes}=setup(t);
  Object.assign(db[payments].find(x=>x.fields.job_id==='QA-C').fields,change);
  assert.equal((await run(m,'C')).status,503);assert.equal(writes.length,0);
 });
