import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {withJobReview,withJobHistory} from './qa-job-overlay.mjs';

// Exercise the composed variant in memory without changing the pinned release.
const source=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const moduleText=withJobHistory(source('./kenji-cta-qa.mjs'))
  .replace(/from (["'])([.][/][^"']+)["']/g,(_,quote,path)=>'from '+JSON.stringify(new URL(path,import.meta.url).href));
const {kenjiCtaQa}=await import('data:text/javascript;base64,'+Buffer.from(moduleText).toString('base64'));
test('QA overlay adds the internal reader only once',()=>{
  const composed=withJobReview(source('./entry3250.mjs'));
  assert.equal(composed.split('if(r.url===reviewUrl)').length,2);
  assert.throws(()=>withJobHistory(moduleText));
});
import {subjectDigest} from './private-handoff/customer-identity.mjs';
import {privateBookingQa} from './private-handoff/worker.mjs';
import {reviewJobs} from './qa-kenji-job-reader.mjs';
import {handleSigilMemberEntry,QA_MEMBER_ORIGIN as host} from './sigil-member-entry.mjs';
import {handleQa} from '../member-dashboard-chat-worker/src/qa-job-reply.mjs';
import {BALANCE_FIELDS as F} from '../payments-worker/verified-session-balance.js';

const subject='U'+'1'.repeat(32), client='rec'+'Q'.repeat(14);
const cookieId='a'.repeat(36), history='/qa/kenji-cta/resume/member/payments';
const forbidden=()=>assert.fail('unexpected request');
async function scenario(count=1){
  const rows=new Map(), jobs=[], seen=[];
  const store={get:async key=>rows.has(key)?Response.json(rows.get(key)):null,
    list:async({prefix})=>({objects:[...rows.keys()].filter(key=>key.startsWith(prefix)).map(key=>({key}))}),
    put:async(k,v)=>{rows.set(k,JSON.parse(v));return {ok:true}}};
  const expiresAt=Date.now()+600000;
  rows.set('session/'+cookieId,expiresAt);
  rows.set('private-qa/v1/customer-session/'+cookieId,{id:'qa-owner',subjectDigest:await subjectDigest(subject),expiresAt});
  const create=privateBookingQa({store,authorize:()=>({id:'owner',role:'owner'})});
  for(let i=0;i<count;i++){
    const ref='privateqa_'+String(i).padStart(64,'a');
    rows.set('private-qa/v1/booking/'+ref,{ref,clientId:'qa-owner',lane:'private',model:'test',modelId:'test'});
    const r=await create(new Request('https://qa.internal/qa/private-booking/create-job',{method:'POST',
      headers:{origin:'https://qa.internal'},body:JSON.stringify({booking_ref:ref,client_id:'qa-owner'})}));
    assert.equal(r.status,201);
    const {session_id:sid}=await r.json();
    const terms={net_price_thb:10000,deposit_policy:'private_model_v1',deposit_due_thb:3000,deposit_below_minimum:false,discount_mode:'none',discount_thb:0};
    const session={id:'session'+i,fields:{[F.sessionId]:sid,[F.total]:10000,[F.sessionStatus]:'confirmed',
      fld6P6if0vDZCeV0C:[client],fldHw5HdDDdkHXMhG:'job'+i,fldojgjSQLaO0uQLX:'deposit'+i,
      fldpnqoIsUMfN7y3c:'2026-12-1'+i,fldEcDkF7CH9VixWM:'[SIGIL Pricing v1] '+JSON.stringify(terms)}};
    const deposit={id:'payment'+i,fields:{[F.paymentSession]:sid,[F.amount]:3000,[F.ref]:'deposit'+i,
      [F.transaction]:'deposit-'+i,[F.provider]:'qa',[F.verification]:'official_verified',[F.stage]:'deposit',[F.status]:'paid',fldcrLuJijj7xr0y8:[client]}};
    jobs.push({sid,session,deposit,payments:[deposit]});
  }
  store.put=forbidden;
  const proof={fetch:async req=>{assert.equal(new URL(req.url).pathname,'/qa/member');return Response.json({fixture:true,member:'MMD-STAGING-CURRENT-01'})}};
  const env={QA_ENABLED:'true',QA_JOB_REVIEW_ENABLED:'true',MY_MMD_QA_MEMBER_SESSION:'true',QA_LINE_CHANNEL_ID:'2012247942',
    QA_LINE_SUBJECT:subject,QA_MODELING_SUBJECT_SHA256:await subjectDigest(subject),QA_LIFF_ID:'2012247942-w3oDpgpB',
    QA_MEMBER_PAGES:{fetch:forbidden},QA_LIFF_PAYMENT_UI:{fetch:forbidden},QA_STORAGE:store,
    PRIVATE_HANDOFF_QA:'true',PRIVATE_QA_VERIFIED_FIXTURE_CLIENT:'qa-owner',QA_AUTH_RESOLVER_SECRET:'test',
    QA_AUTH:{fetch:async()=>Response.json({current:'allow'})},QA_MODELING_CLIENT_RECORD_ID:client,
    QA_JOB_SOURCE:'registry',QA_JOB_BASE_ID:'app'+'B'.repeat(14),QA_JOB_SESSIONS:'tblC98mKWbzmPuNzX',QA_JOB_PAYMENTS:'tblWGGJJOx5eBvBZJ',
    QA_JOB_READER_KEY:'test',QA_JOB_CREDITS:{readBalance:async identity=>({ok:true,...identity,claim_id:null,paid_credit_thb:0,bonus_credit_thb:0})},
    QA_JOB_AIRTABLE_HTTP:{fetch:async req=>{
      const url=new URL(req.url);
      seen.push(req.method);
      assert.equal(req.method,'GET');
      const f=url.searchParams.get('filterByFormula');
      if(url.pathname.endsWith('tblVv58TCbwh5j1fS')){
        assert.equal(f,"{line_user_id}='"+subject+"'");
        return Response.json({records:[{id:client,fields:{line_user_id:subject}}]});
      }
      const job=jobs.find(j=>{
        const id=j.session.fields.fldHw5HdDDdkHXMhG;
        return f==="{session_id}='"+j.sid+"'"||f==="{fldHw5HdDDdkHXMhG}='"+id+"'"||f==="{fldwreJwlz8sWd6GM}='"+id+"'";
      });
      if(url.pathname.endsWith('tbl0jxIjN8QYwGABX'))return Response.json({records:[{id:'doc-'+job.sid,
        fields:{fldlPdR0pmynCY6fW:[client],fldwreJwlz8sWd6GM:job.session.fields.fldHw5HdDDdkHXMhG,
          fldTR8yO6xv40HjOX:job.sid,fld3pY2uK4JsHUeYe:'confirmed'}}]});
      assert.ok(job);
      const records=url.pathname.endsWith(env.QA_JOB_SESSIONS)?[job.session]:job.payments;
      return Response.json({records});
    }}};
  const page=async (path=history,cookie=cookieId)=>{
    const r=await kenjiCtaQa(new Request(host+path,{headers:{cookie:'__Host-mmd-qa='+cookie}}),env,{},proof);
    return {status:r.status,html:await r.text()};
  };
  return {env,jobs,rows,page,seen};
}

test('Modeling QA chat → fixed LIFF → authenticated payment history with two owned jobs',async t=>{
  const {env,page,seen}=await scenario(2);
  const deadline=Date.now()+90000,sent=[];
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(url.endsWith('/profile/'+subject))return Response.json({userId:subject,displayName:'MMD Privé ♠ Modeling'});
    assert.ok(url.endsWith('message/reply'));sent.push(JSON.parse(init.body).messages[0].text);return Response.json({});
  });
  const line={MMD_FIXTURE_ONLY:'true',LINE_FIXTURE_CHANNEL_ID:'2011839389',LINE_FIXTURE_PROVIDER_ID:'2004492377',
    LINE_FIXTURE_EMERGENCY_STOP:'false',LINE_AUTO_REPLY_ENABLED:'true',LINE_KENJI_AI_ENABLED:'true',
    LINE_QA_MENU_UNTIL:String(deadline),MY_STATUS_QA:{fetch:(url,o)=>reviewJobs(new Request(url,o),env,
      async()=>Response.json({ok:true,scenario:'active'}))}};
  for(const text of ['ราคาเท่าไหร่ครับ','มัดจำงาน','ชำระเงินเรียบร้อยครับ','ชำระส่วนที่เหลือ']){
    await handleQa({type:'message',message:{type:'text',text:'[QA] '+text},source:{type:'user',userId:subject},
      mode:'active',timestamp:Date.now(),replyToken:'qa',webhookEventId:'qa'+sent.length},line,
      {deadline,windowStatus:()=>({active:true,mode:'idle',handoff_required:false,expires_at:deadline}),
      claim:()=>true,rpc:()=>({reserved:true})});
  }
  assert.equal(sent.length,4);
  assert.doesNotMatch(sent.join(''),/บาท|session_id|privateqa_|payment_ref|recQQ/);
  assert.doesNotMatch(sent[0]+sent[2],/https/);
  for(const idx of [1,3]){
    const link=sent[idx].split('\n').at(-1);
    assert.equal(link,'https://liff.line.me/2012247942-w3oDpgpB/?intent=continue_payment');
    const r=await handleSigilMemberEntry(new Request(host+'/member/liff'+new URL(link).search),env,{});
    assert.equal(r.headers.get('location'),host+history);
  }
  const {html,status}=await page();
  assert.equal(status,200);
  assert.match(html,/งานที่ 1 · 2026-12-10/);assert.match(html,/งานที่ 2 · 2026-12-11/);
  assert.match(html,/7,000.00 บาท/);assert.doesNotMatch(html,/privateqa_|recQQ|deposit0/);
  assert.deepEqual(seen,Array(15).fill('GET'));
});
test('unverified deposit never reduces remaining balance',async()=>{
 const {page,jobs}=await scenario();Object.assign(jobs[0].deposit.fields,{[F.verification]:'pending_review',[F.status]:'Pending'});
 const {html}=await page();assert.match(html,/รอตรวจสอบยอดมัดจำ/);assert.match(html,/คงเหลือตามยอดที่ยืนยัน <strong>10,000.00 บาท/);
 assert.doesNotMatch(html,/7,000.00 บาท/);
});
test('verified final receipt counts deposit once',async()=>{
 const {page,jobs}=await scenario();
 const j=jobs[0];j.payments.push({id:'final',fields:{...j.deposit.fields,[F.transaction]:'final-txn',[F.stage]:'final',[F.amount]:7000,[F.ref]:'final'}});
 const {html}=await page();assert.match(html,/ชำระครบแล้ว/);assert.match(html,/คงเหลือตามยอดที่ยืนยัน <strong>0.00 บาท/);
});
for(const [label,alter] of Object.entries({
 'ambiguous pricing':j=>j.session.fields.fldwl9Gs5tYlXG5ls='[SIGIL Pricing v1] {}',
 'held job':j=>j.session.fields.fldEcDkF7CH9VixWM+='\\n[MMD_JOB_HOLD_V1] {}',
 'cancelled job':j=>j.session.fields[F.sessionStatus]='cancelled',
 'invalid date':j=>j.session.fields.fldpnqoIsUMfN7y3c='2026-02-31',
 'missing document':j=>delete j.session.fields.fldEcDkF7CH9VixWM,
 'disputed total':j=>j.session.fields[F.total]=9999,
 'mismatched deposit':j=>j.deposit.fields[F.amount]=2999,
 'other session':j=>j.deposit.fields[F.paymentSession]='wrong',
 'other customer':j=>j.session.fields.fld6P6if0vDZCeV0C=['rec'+'Z'.repeat(14)],
 'wrong payment owner':j=>j.deposit.fields.fldcrLuJijj7xr0y8=['rec'+'Z'.repeat(14)],
 'reversal':j=>j.deposit.fields[F.status]='refunded',
 'duplicate ref':j=>j.payments.push({...j.deposit,id:'duplicate'}),
 'missing credits':(_,env)=>delete env.QA_JOB_CREDITS,
 'missing QA binding':(_,env)=>delete env.QA_JOB_AIRTABLE_HTTP,
 'Private denied':(_,env)=>env.QA_AUTH.fetch=async()=>Response.json({current:'deny'})
}))test(label+' → pending without amounts',async()=>{
 const {page,jobs,env}=await scenario();alter(jobs[0],env);
 const {html}=await page();assert.match(html,/รอตรวจสอบ|กำลังตรวจสอบเอกสาร/);assert.doesNotMatch(html,/7,000.00|10,000.00|3,000.00/);
});
test('expired session, forged params and disabled flag do not read Payments',async()=>{
 const {page,env,seen}=await scenario();
 assert.equal((await page(history,'b'.repeat(36))).status,401);
 assert.doesNotMatch((await page(history+'?amount=1&session_id=bad')).html,/ยอดงานจอง/);
 env.QA_JOB_REVIEW_ENABLED='false';assert.doesNotMatch((await page()).html,/ยอดงานจอง/);
 assert.equal(seen.length,0);
});

test('canonical Create Job document and planned deposit stay distinct from verified cash',async t=>{
  const {handleCanonicalConfirmLink}=await import('../payments-worker/canonical-confirm-link.js');
  t.mock.method(globalThis,'fetch',forbidden);
  const {env,jobs,page}=await scenario();
  const job=jobs[0],captured=new Map();
  const isolated={AIRTABLE_BASE_ID:env.QA_JOB_BASE_ID,AIRTABLE_API_KEY:'test',
    AIRTABLE_TABLE_SESSIONS:env.QA_JOB_SESSIONS,AIRTABLE_TABLE_PAYMENTS:env.QA_JOB_PAYMENTS,
    AUTH_SERVICE_ADMIN_TO_PAYMENTS:'local-only',PAYMENT_CONFIRMATION_SIGNING_SECRET:'local-test-only',
    WEB_BASE_URL:'https://qa.invalid',PAY_SESSIONS_KV:{put:async()=>{},get:async()=>null},
    AIRTABLE_HTTP:{fetch:async req=>{
      if(req.method==='GET')return Response.json({records:[]});
      assert.equal(req.method,'POST');
      const table=new URL(req.url).pathname.split('/').at(-1);
      assert.ok([env.QA_JOB_SESSIONS,env.QA_JOB_PAYMENTS].includes(table));
      const {fields}=(await req.json()).records[0];
      captured.set(table,fields);
      return Response.json({records:[{id:'rec'+'A'.repeat(14),fields}]});
    }}};
  const r=await handleCanonicalConfirmLink(new Request('https://qa.invalid/v1/confirm/link',{
    method:'POST',headers:{'X-Internal-Token':'local-only','content-type':'application/json'},
    body:JSON.stringify({session_id:job.sid,payment_ref:'reference-private',client_name:'QA',model_name:'Test',
      job_type:'private_model',job_date:'2026-12-13',start_time:'12:00',end_time:'14:00',location_name:'Test',
      amount_thb:12300,deposit_policy:'private_model_v1',deposit_percent:30})}),isolated);
  assert.equal(r.status,200);
  // Admin owner links are separate from issuance. Reject until both are present.
  job.session.fields=captured.get(env.QA_JOB_SESSIONS);job.deposit.fields=captured.get(env.QA_JOB_PAYMENTS);
  assert.match((await page()).html,/รอตรวจสอบ/);
  Object.assign(job.session.fields,{[F.sessionStatus]:'confirmed',fld6P6if0vDZCeV0C:[client],fldHw5HdDDdkHXMhG:'job-private'});
  job.deposit.fields.fldcrLuJijj7xr0y8=[client];
  const html=(await page()).html;
  assert.ok(html.includes('มัดจำตามเอกสาร <strong>4,000.00 บาท'));
  assert.ok(html.includes('คงเหลือตามยอดที่ยืนยัน <strong>12,300.00 บาท'));
  assert.ok(!html.includes('reference-private'));
  Object.assign(job.deposit.fields,{[F.transaction]:'qa-txn',[F.provider]:'qa',[F.verification]:'verified',[F.status]:'paid'});
  assert.ok((await page()).html.includes('คงเหลือตามยอดที่ยืนยัน <strong>8,300.00 บาท'));
});

test('changing the terms of a second job cannot alter the first',async()=>{
  const {jobs,page}=await scenario(2);
  jobs[1].session.fields[F.total]=25000;
  const {html}=await page();
  assert.match(html,/งานที่ 1 · 2026-12-10 · ยืนยันมัดจำแล้ว/);
  assert.match(html,/งานที่ 2 · รอตรวจสอบ/);
  assert.doesNotMatch(html,/25,000/);
});
test('an expired session cannot read even one job',async()=>{
  const {page,rows,seen}=await scenario();
  rows.set('session/'+cookieId,Date.now()-1);
  assert.equal((await page()).status,401);
  assert.deepEqual(seen,[]);
});

import {buildQaLedger} from './qa-job-seed.mjs';
async function staged(){
 const x=await scenario(2);
 delete x.env.QA_JOB_SOURCE;
 x.env.QA_JOB_FIXTURE_LEDGER_V1=buildQaLedger(await Promise.all(x.jobs.map(j=>subjectDigest('modeling-job-qa-v1:qa-owner:'+j.sid))));
 x.env.QA_JOB_AIRTABLE_HTTP.fetch=forbidden;
 x.env.QA_JOB_CREDITS.readBalance=forbidden;
 return x;
}
test('QA snapshots: partial, settled, credit split and cash history are stable across reads',async t=>{
 t.mock.method(globalThis,'fetch',forbidden);
 const {page,env}=await staged();
 const before=JSON.stringify(env.QA_JOB_FIXTURE_LEDGER_V1);
 for(let i=0;i<2;i++){
   const {status,html}=await page();
   assert.equal(status,200);
   assert.match(html,/ข้อมูลจำลองสำหรับ QA เท่านั้น/);
   assert.match(html,/งานที่ 1 · 2026-12-14 · ยืนยันมัดจำแล้ว/);
   assert.match(html,/คงเหลือตามยอดที่ยืนยัน <strong>8,300.00 บาท/);
   assert.match(html,/งานที่ 2 · 2026-12-13 · ชำระครบแล้ว/);
   assert.match(html,/2026-12-13 · รับส่วนที่เหลือจำลอง <strong>6,500.00 บาท/);
   assert.match(html,/ชำระแล้วรวมมัดจำ <strong>11,500.00 บาท/);
   assert.match(html,/เครดิตที่ใช้ <strong>13,500.00 บาท/);
   assert.match(html,/เครดิตซื้อ <strong>10,000.00 บาท/);
   assert.match(html,/เครดิตโบนัส <strong>3,500.00 บาท/);
   assert.match(html,/คงเหลือตามยอดที่ยืนยัน <strong>0.00 บาท/);
   assert.doesNotMatch(html,/privateqa_|recQAModeling|mock-QA-|QA-A-deposit/);
 }
 assert.equal(JSON.stringify(env.QA_JOB_FIXTURE_LEDGER_V1),before);
});
for(const [name,change] of Object.entries({
 'missing receipt':d=>d.payments.pop(),
 'other owner':d=>d.payments[1].client='other',
 'wrong job':d=>d.credits[1].job='QA-A',
 'duplicate txn':d=>d.payments[2].transaction=d.payments[0].transaction,
 'bad price':d=>d.sessions[1].total=29000,
 'stale join':d=>d.sessions[1].key='0'.repeat(64),
 'missing credits':d=>d.credits.pop(),
 'unverified final':d=>d.payments[2].verification='pending_review',
}))test('isolated ledger fails closed for '+name,async()=>{
 const {env,page}=await staged();change(env.QA_JOB_FIXTURE_LEDGER_V1);
 const {html}=await page();
 assert.match(html,/งานที่ 2 · รอตรวจสอบ/);
 assert.doesNotMatch(html,/25,000.00|13,500.00|6,500.00|ชำระครบแล้ว/);
});
test('another account cannot see the staging ledger',async()=>{
 const {env,page}=await staged();
 env.QA_LINE_SUBJECT='U'+'2'.repeat(32);
 const {html}=await page();
 assert.doesNotMatch(html,/8,300.00|25,000.00|13,500.00|ชำระครบแล้ว/);
});

for(const table of ['sessions','payments'])test('Worker refuses '+table+' redirects without following them',async()=>{
 const {page,env}=await scenario();
 const prev=env.QA_JOB_AIRTABLE_HTTP.fetch;
 const modes=[];
 env.QA_JOB_AIRTABLE_HTTP.fetch=async req=>{
   modes.push(req.redirect);
   if(new URL(req.url).pathname.endsWith(table==='sessions'?env.QA_JOB_SESSIONS:env.QA_JOB_PAYMENTS))
     return Response.redirect('https://qa.invalid/other',302);
   return prev(req);
 };
 const {html}=await page();
 assert.deepEqual(modes,Array(table==='sessions'?2:5).fill('manual'));
 assert.match(html,/งานที่ 1 · รอตรวจสอบ/);
 assert.doesNotMatch(html,/7,000.00|10,000.00|3,000.00/);
});

// Real source adapters, local transport. Only synthetic rows; no production keys or writes.
async function registry(){
 const x=await scenario(2);
 const {env,jobs}=x;
 const calls=[],clients=[{id:client,fields:{line_user_id:subject}}],allocations=[];
 const docs=jobs.map((j,i)=>{
   j.session.fields[F.sessionStatus]='confirmed';
   const f=j.deposit.fields;
   f[F.provider]='qa';f[F.transaction]='mock-'+i;
   allocations.push({ok:true,job_id:'job'+i,session_id:j.sid,client_record_id:client,
     claim_id:i?'dm2_'+'b'.repeat(24):null,paid_credit_thb:i?10000:0,bonus_credit_thb:i?3500:0});
   return {id:'document-'+i,fields:{fldlPdR0pmynCY6fW:[client],fldwreJwlz8sWd6GM:'job'+i,
     fldTR8yO6xv40HjOX:j.sid,fld3pY2uK4JsHUeYe:'confirmed'}};
 });
 for(const [i,j] of jobs.entries()){
   const total=i?25000:12300,due=i?5000:4000;
   const f=j.session.fields;f[F.total]=total;
   f.fldEcDkF7CH9VixWM='[SIGIL Pricing v1] '+JSON.stringify({net_price_thb:total,
     deposit_policy:'private_model_v1',deposit_due_thb:due,deposit_below_minimum:false,discount_mode:'none',discount_thb:0});
   j.deposit.fields[F.amount]=due;
   if(i)j.payments.push({id:'final',fields:{...j.deposit.fields,[F.ref]:'final',[F.amount]:6500,[F.transaction]:'mock-final',[F.stage]:'final'}});
 }
 Object.assign(env,{QA_JOB_SOURCE:'registry',QA_JOB_SESSIONS:'tblC98mKWbzmPuNzX',QA_JOB_PAYMENTS:'tblWGGJJOx5eBvBZJ',
   QA_JOB_CREDITS:{readBalance:async identity=>{calls.push('credit');return allocations.find(a=>a.job_id===identity.job_id)}},
   QA_JOB_AIRTABLE_HTTP:{fetch:async req=>{
     assert.equal(req.method,'GET');assert.equal(req.redirect,'manual');
     const url=new URL(req.url),table=url.pathname.split('/').at(-1);
     const formula=url.searchParams.get('filterByFormula');
     calls.push(table);
     if(table==='tblVv58TCbwh5j1fS'){
       assert.equal(formula,"{line_user_id}='"+subject+"'");
       return Response.json({records:clients});
     }
     const jobIndex=jobs.findIndex((j,i)=>formula==="{session_id}='"+j.sid+"'"||
       formula==="{fldHw5HdDDdkHXMhG}='job"+i+"'"||formula==="{fldwreJwlz8sWd6GM}='job"+i+"'");
     assert.notEqual(jobIndex,-1);
     const job=jobs[jobIndex];
     const records=table==='tbl0jxIjN8QYwGABX'?[docs[jobIndex]]:table===env.QA_JOB_SESSIONS?[job.session]:table===env.QA_JOB_PAYMENTS?job.payments:forbidden();
     return Response.json({records});
   }}});
 return {...x,clients,docs,allocations,calls};
}
for(const source of ['registry','v279 QA'])test(source+' LINE chat and signed-in LIFF history read the same jobs without posting money',async t=>{
 const {env,page,jobs,calls,allocations}=source==='registry'?await registry():await staged();
 const before=JSON.stringify({jobs,allocations,ledger:env.QA_JOB_FIXTURE_LEDGER_V1}),sent=[];
 const deadline=Date.now()+90000;
 t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(url.endsWith('/profile/'+subject))return Response.json({userId:subject,displayName:'MMD Privé ♠ Modeling'});
    assert.ok(url.endsWith('message/reply'));sent.push(JSON.parse(init.body).messages[0].text);return Response.json({});
 });
 const line={MMD_FIXTURE_ONLY:'true',LINE_FIXTURE_CHANNEL_ID:'2011839389',LINE_FIXTURE_PROVIDER_ID:'2004492377',
   LINE_FIXTURE_EMERGENCY_STOP:'false',LINE_AUTO_REPLY_ENABLED:'true',LINE_KENJI_AI_ENABLED:'true',
   LINE_QA_MENU_UNTIL:String(deadline),MY_STATUS_QA:{fetch:(url,o)=>reviewJobs(new Request(url,o),env,
     async()=>Response.json({ok:true,scenario:'active'}))}};
 const results=[];
 for(const input of ['ราคาเท่าไหร่ครับ','มัดจำงาน','ชำระเงินเรียบร้อยครับ','ชำระส่วนที่เหลือ']){
   await handleQa({type:'message',message:{type:'text',text:'[QA] '+input},source:{type:'user',userId:subject},
     mode:'active',timestamp:Date.now(),replyToken:'qa',webhookEventId:'qa'+sent.length},line,
     {deadline,windowStatus:()=>({active:true,mode:'idle',handoff_required:false,expires_at:deadline}),
       claim:()=>true,rpc:()=>({reserved:true})});
   const reply=sent.at(-1);
   assert.doesNotMatch(reply,/บาท|session_id|recQQ|ยืนยันยอดแล้ว/);
   if(input==='มัดจำงาน'||input==='ชำระส่วนที่เหลือ'){
     const link=reply.split('\n').at(-1);
     assert.equal(link,'https://liff.line.me/2012247942-w3oDpgpB/?intent=continue_payment');
     const r=await handleSigilMemberEntry(new Request(host+'/member/liff'+new URL(link).search),env,{});
     assert.equal(r.headers.get('location'),host+history);
     const {html}=await page();
     assert.match(html,/8,300.00 บาท/);assert.match(html,/11,500.00 บาท/);
     assert.match(html,/13,500.00 บาท/);assert.match(html,/คงเหลือตามยอดที่ยืนยัน <strong>0.00 บาท/);
     assert.doesNotMatch(html,/job_privateqa_|mock-final|dm2_|recQQ/);
     results.push(html.match(/คงเหลือตามยอดที่ยืนยัน <strong>[0-9,.]+/g));
   }else assert.doesNotMatch(reply,/https:/);
 }
 assert.equal(sent.length,4);assert.deepEqual(results[0],results[1]);
 if(calls)assert.equal(calls.filter(c=>c==='credit').length,4);
 assert.equal(before,JSON.stringify({jobs,allocations,ledger:env.QA_JOB_FIXTURE_LEDGER_V1}));
});
for(const [label,mutate] of Object.entries({
 'multiple clients':x=>x.clients.push(x.clients[0]),
 'different linked LINE account':x=>x.clients[0].fields.line_user_id='U'+'2'.repeat(32),
 'fixture with registry':x=>x.env.QA_JOB_FIXTURE_LEDGER_V1={},
 'same bank transaction on two jobs':x=>x.jobs[1].deposit.fields[F.transaction]='mock-0',
 'one payment record on two jobs':x=>x.jobs[1].deposit.id=x.jobs[0].deposit.id,
 'shared deposit reference':x=>{x.jobs[1].deposit.fields[F.ref]='deposit0';x.jobs[1].session.fields.fldojgjSQLaO0uQLX='deposit0'}
}))test(label+' hides both balances',async()=>{
 const x=await registry();mutate(x);const {html}=await x.page();
 assert.doesNotMatch(html,/8,300.00|13,500.00|25,000.00|ชำระครบแล้ว/);
 assert.match(html,/กำลังตรวจสอบ/);
});
for(const [label,mutate] of Object.entries({
 'wrong job owner':x=>x.docs[1].fields.fldlPdR0pmynCY6fW=['rec'+'B'.repeat(14)],
 'job and session mismatch':x=>x.docs[1].fields.fldTR8yO6xv40HjOX=x.jobs[0].sid,
 'credit for different session':x=>x.allocations[1].session_id=x.jobs[0].sid,
 'missing allocation source':x=>x.allocations[1].claim_id=null,
 'missing transaction':x=>delete x.jobs[1].payments[1].fields[F.transaction],
 'membership receipt cannot pay job':x=>x.jobs[1].payments[1].fields[F.stage]='membership'
}))test(label+' holds disputed job only',async()=>{
 const x=await registry();mutate(x);const {html}=await x.page();
 assert.match(html,/8,300.00 บาท/);assert.match(html,/งานที่ 2 · รอตรวจสอบ/);
 assert.doesNotMatch(html,/13,500.00|25,000.00|ชำระครบแล้ว/);
});

test('registry mode is explicit and the snapshot never substitutes for an unavailable reader',async()=>{
 const {env,page,calls}=await registry();delete env.QA_JOB_SOURCE;
 assert.match((await page()).html,/กำลังตรวจสอบ/);assert.equal(calls.length,0);
});
test('a session changing between reads cannot publish a stale total',async()=>{
 const {env,page,jobs}=await registry(),prev=env.QA_JOB_CREDITS.readBalance;
 env.QA_JOB_CREDITS.readBalance=async id=>{
   if(id.job_id==='job1')jobs[1].session.fields[F.total]=26000;
   return prev(id);
 };
 const {html}=await page();
 assert.match(html,/งานที่ 2 · รอตรวจสอบ/);assert.doesNotMatch(html,/ชำระครบแล้ว/);
});
