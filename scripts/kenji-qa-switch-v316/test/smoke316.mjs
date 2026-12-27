import {assemble} from './whole-worker.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const sha=s=>createHash('sha256').update(s).digest('hex');
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const history='/qa/kenji-cta/resume/member/payments',change=history+'/switch-line';
const who={A:'U'+'a'.repeat(32),C:'U'+'c'.repeat(32)};
const db=new Map(), rows=new Map(), blocked=[],events=[];
for(const key of ['A','C']){
 const a=key==='A',prefix=a?'QA-H-A':'QA-M-C',sid=prefix+'-session',job='QA-'+key;
 const fixture=a?'qa-private-line-second-fixture':'qa-private-line-fixture';
 const row=(id,fields)=>({id:'rec'+id+key,fields});
 const m=row('Member',{'QA Client':fixture,Active:true,Home:a?'Private':'Curated'});
 const s=row('Session',{session_id:sid,client_id:fixture,booking_ref:job,model_session_state:'QA_ONLY_NO_DISPATCH',customer_rate_thb:a?12300:20000});
 const stage=a?'final':'deposit',ref=prefix+'-'+stage,slipId='TEST-'+ref+'-01';
 const payment=(st,amt,prior=false)=>row(st,{'QA Member':[m.id],'Job Session':[s.id],job_id:job,session_id:sid,
 environment:'isolated_qa',notification_mode:'off',sales_reporting:'excluded',checkout_mode:'simulation_only',
 payment_stage:st,'Payment Reference':prefix+'-'+st,Amount:amt,'Payment Status':prior?'Paid':'Pending',
 'Verification Status':prior?'verified':'pending_review','Payment Intent Status':prior?'Confirmed':'pending_review',
 proof_state:prior?'simulated_prior_deposit':'simulated_slip_in_review',qa_slip_receipt:prior?null:slipId});
 rows.set(fixture,[m]);rows.set(sid,{session:[s],payments:[...(a?[payment('deposit',4000,true)]:[]),payment(stage,a?8300:6000)]});
 const owner=sha('job-slip-trial-v1:'+who[key]+':'+sid);
 const slip={simulationOnly:true,job,ref,stage,amountSatang:a?830000:600000,currency:'THB',slipId};
 const sentAt='2026-12-15T00:00:00.000Z';
 db.set('qa-job-simulation/v1/'+owner+'/'+ref+'.json',JSON.stringify({schema:'job-trial-v1',owner,slip,sentAt,
 state:a?'review':'confirmed',receipt:a?null:'QA-R-C-'+owner.slice(0,10),confirmedAt:a?null:sentAt}));
}
const denied=()=>{console.log(new Error().stack.split('\n').slice(2,5));blocked.push(1);throw Error('unmocked operation')};
const worker=await assemble(async(input,init)=>{
 const u=new URL(input.url||input);
 if(u.href==='https://api.line.me/oauth2/v2.1/verify'&&init.method==='POST'){
  const sub=who[init.body.get('id_token')];
  return Response.json({sub,aud:'2012247942',exp:Date.now()/1000+600},{status:sub?200:403});
 }
 if(u.origin==='https://api.airtable.com'&&(init.method??input.method??'GET')==='GET'){
  const id=u.searchParams.get('filterByFormula')?.split('"')[1], item=rows.get(id);
  if(!item)return denied();
  return Response.json({records:Array.isArray(item)?item:u.searchParams.getAll('fields[]').includes('booking_ref')?item.session:item.payments});
 }
 return denied();
});
const env={QA_ENABLED:'true',PRIVATE_HANDOFF_QA:'true',QA_JOB_REVIEW_ENABLED:'true',QA_PAYMENT_EVIDENCE_ENABLED:'true',
 QA_JOB_FIXTURE_LEDGER_V1:{version:'modeling-v1'},QA_LIFF_ID:'2012247942-w3oDpgpB',QA_LINE_CHANNEL_ID:'2012247942',
 QA_LINE_SUBJECT:who.C,QA_MODELING_SUBJECT_SHA256:sha(who.C),PRIVATE_QA_VERIFIED_FIXTURE_CLIENT:'qa-private-line-fixture',
 PRIVATE_QA_CLIENT_BY_SUBJECT:{[who.A]:'qa-private-line-second-fixture'},QA_AUTH_RESOLVER_SECRET:'x'.repeat(40),
 AIRTABLE_API_KEY:'mock',LINE_KENJI_MODEL_ENABLED:'false',SEND_LOCKED:true,
 QA_AUTH:{async fetch(input){const path=new URL(input.url||input).pathname;
 if(path==='/__internal/member-status/resolve')return Response.json({data:{member_exists:true}});
 if(path==='/__internal/qa/private-booking')return Response.json({current:'allow'});
 return denied()}},
 QA_STORAGE:{
 async get(k){const v=db.get(k);return v===undefined?null:{size:v.length,etag:'test',json:async()=>JSON.parse(v),text:async()=>v}},
 async put(k,v){if(k.startsWith('qa-evidence/'))events.push(JSON.parse(v));
 else if(!/^(session\/|private-qa\/v1\/customer-session\/|booking-identity\/|identity\/)/.test(k)){console.log('unexpected namespace',k.split('/')[0]);return denied()}
 db.set(k,v);return {etag:'test'}},
 async delete(k){if(!k.startsWith('session/'))return denied();db.delete(k)},
 async list(){return {objects:[],truncated:false}}
 }};
const send=async(path,cookie='',body,headers={})=>{
 const pending=[];
 const res=await worker.fetch(new Request(origin+path,{method:body?'POST':'GET',headers:{origin,cookie,...headers},body}),env,{waitUntil:p=>pending.push(p)});
 await Promise.all(pending);return res;
};
let retired='';
for(const key of ['A','C','A']){
 if(retired){
  const cb=await send('/member/liff?intent=status&return_to='+encodeURIComponent(history));
  assert.equal(cb.headers.get('x-mmd-liff-return-target'),history);
  assert.ok((await cb.text()).includes('"freshIdentity":true'));
 }
 const login=await send('/member/api/liff/start','',JSON.stringify({id_token:key,liff_intent:'status'}),{'content-type':'application/json'});
 assert.equal(login.status,200,(await login.clone().text()).slice(0,115));
 const cookie=login.headers.get('set-cookie').split(';')[0];
 const other=key==='A'?'C':'A',job=id=>history+'/job-trial/QA-'+id;
 const res=await send(history,cookie),html=await res.text();
 console.log(key,'history',res.status,html.match(/LINE QA ที่ยืนยันแล้ว[^<]+|QA-[AC] · [^<]{1,80}/g),blocked.length);
 assert.ok(html.includes('LINE QA ที่ยืนยันแล้ว:')&&html.includes(change));
 assert.ok(!html.includes(job(other)));
 const wrong=await send(job(other),cookie);
 assert.equal(wrong.status,403);
 assert.doesNotMatch(await wrong.text(),/QA-[AC]|บาท|TEST-|<form/);
 if(retired){
  assert.equal((await send(job(other),retired)).status,401);
  assert.notEqual(retired,cookie);
 }
 for(let i=0;i<2;i++){
  const result=await send(job(key),cookie),body=await result.text();
  assert.equal(result.status,200,body.slice(0,110));
  assert.ok(body.includes(key==='A'?'8,300.00 บาท':'6,000.00 บาท'));
  assert.ok(body.includes('รอตรวจสอบ')&&!body.includes('<form')&&!body.includes('ชำระครบแล้ว'));
  assert.ok(body.includes(key==='A'?'4,000.00 บาท':'20,000.00 บาท'));
  assert.ok(body.includes('คงเหลือ <strong>'+(key==='A'?'8,300.00':'20,000.00')+' บาท'));
  assert.doesNotMatch(body,key==='A'?/QA-C|6,000\.00 บาท/:/QA-A|8,300\.00 บาท/);
  const evidence=events.filter(e=>e.reason==='qa_job_review').at(-1);
  assert.equal(evidence?.account,key==='A'?'secondary':'primary');
  assert.equal(evidence.login,'session_verified');
 }
 assert.ok(html.includes(job(key)));
 const page=await send(change,cookie);
 assert.ok((await page.text()).includes('value="QA-'+key+'"'));
 const submit=id=>send(change,cookie,'from=QA-'+id,{'content-type':'application/x-www-form-urlencoded','content-length':'9'});
 assert.equal((await submit(other)).status,409);
 const swapped=await submit(key);
 assert.equal(swapped.status,200);
 assert.equal(swapped.headers.get('x-mmd-liff-return-target'),history);
 assert.match(swapped.headers.get('set-cookie'),/Max-Age=0/);
 assert.equal((await send(job(key),cookie)).status,401);
 retired=cookie;
 console.log(key,'repeat read + switch OK');
}
assert.equal(blocked.length,0);
assert.equal(events.filter(e=>e.reason==='qa_job_review').length,6);
console.log('A → C → A PASS; no external transport');
