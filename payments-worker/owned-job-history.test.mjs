import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {ownedJobHistory,jobReaderUrl} from './owned-job-history.js';
import {BALANCE_FIELDS as F} from './verified-session-balance.js';
import {memberJobHistory} from '../member-pages-worker/src/owned-job-history.js';
import {readCouponOwner} from '../member-pages-worker/src/member-app-api-runtime.js';
import {canReviewJobs} from '../member-dashboard-chat-worker/src/owned-job-history.mjs';
import front from '../member-dashboard-chat-worker/src/my-mmd-lovable-app-front-gate.js';

const rec=x=>'rec'+x.repeat(14), client=rec('C'), subject='U'+'a'.repeat(32);
const page='https://mmdbkk.com/my-mmd/payments?view=job_history';
const request=()=>new Request(page,{headers:{cookie:'__Host-mmd_liff_session='+ 'a'.repeat(40)}});
function setup(){
  const calls=[],clients=[{id:client,fields:{fld5HfSGChKFbd4uh:subject,fldd1A2G4mXPPuGPY:[rec('A'),rec('B')],fld4XfUtSIA9N24YI:[rec('S'),rec('T')]}}];
  const docs=[],sessions=[],payments=[],credits=[];
  for(let i=0;i<2;i++){
    const total=i?25000:12300,due=i?5000:4000,sid='s'+i,jid='j'+i;
    docs.push({id:rec(i?'B':'A'),fields:{fldlPdR0pmynCY6fW:[client],fldwreJwlz8sWd6GM:jid,
      fldTR8yO6xv40HjOX:sid,fld3pY2uK4JsHUeYe:'Confirmed'}});
    sessions.push({id:rec(i?'T':'S'),fields:{[F.sessionId]:sid,[F.total]:total,[F.sessionStatus]:'Confirmed',
      fld6P6if0vDZCeV0C:[client],fldHw5HdDDdkHXMhG:jid,fldojgjSQLaO0uQLX:'ref'+i,
      fldpnqoIsUMfN7y3c:i?'2026-12-13':'2026-12-14',fldEcDkF7CH9VixWM:'[SIGIL Pricing v1] '+JSON.stringify({
        net_price_thb:total,deposit_policy:'private_model_v1',deposit_due_thb:due,deposit_below_minimum:false})}});
    const deposit={id:'deposit'+i,fields:{[F.paymentSession]:sid,[F.ref]:'ref'+i,[F.amount]:due,[F.stage]:'deposit',
      [F.transaction]:'txn'+i,[F.provider]:'promptpay',[F.status]:'Paid',[F.verification]:'verified',fldcrLuJijj7xr0y8:[client]}};
    payments.push([deposit]);
    if(i)payments[i].push({id:'final',fields:{...deposit.fields,[F.ref]:'final',[F.amount]:6500,[F.transaction]:'other',[F.stage]:'final'}});
    credits.push({ok:true,session_id:sid,job_id:jid,client_record_id:client,paid_credit_thb:i?10000:0,
      bonus_credit_thb:i?3500:0,claim_id:i?'dm2_'+'c'.repeat(24):null});
  }
  const tables={tblSSdfeXNsHu3MRn:[],tblKvhl2zZm9yYBmT:[],tblVv58TCbwh5j1fS:clients,tbl0jxIjN8QYwGABX:docs,tblC98mKWbzmPuNzX:sessions};
  const env={AUTH_SERVICE_MEMBER_TO_PAYMENTS:'fake',AIRTABLE_API_KEY:'mock',AIRTABLE_BASE_ID:'app'+'Q'.repeat(14),
    AIRTABLE_TABLE_SESSIONS:'tblC98mKWbzmPuNzX',AIRTABLE_TABLE_PAYMENTS:'tblWGGJJOx5eBvBZJ',
    AIRTABLE_HTTP:{async fetch(r){
      const u=new URL(r.url),table=u.pathname.split('/').at(-1),q=u.searchParams.get('filterByFormula');
      calls.push(r.method);assert.equal(r.method,'GET');assert.ok(q);
      if(table==='tblVv58TCbwh5j1fS')assert.equal(q,"{line_user_id}='"+subject+"'");
      const records=tables[table]||payments[["{session_id}='s0'","{session_id}='s1'"].indexOf(q)];
      return Response.json({records});
    }},
    DOUBLE_MOMENT_COORDINATOR:{idFromName:id=>id,get:id=>({fetch:async r=>{
      const body=await r.json();calls.push(body.action);assert.equal(id,client);assert.equal(body.action,'credit-balance');
      return Response.json(credits[body.job_id==='j0'?0:1]);
    }})}};
  const secret='x'.repeat(40),hash=s=>createHmac('sha256',secret).update(s).digest('hex');
  const session={member_id:'test',line_user_id:subject,member_exists:true,expires_at:Date.now()+100000,identity_key:hash('identity:'+subject)};
  const member={LIFF_SESSION_SECRET:secret,LIFF_IDENTITY_KV:{get:async k=>k==='liff:session:'+hash('session:'+'a'.repeat(40))?session:null},
    AUTH_SERVICE_MEMBER_TO_PAYMENTS:'fake',PAYMENTS_WORKER:{fetch:r=>ownedJobHistory(r,env)}};
  const chat={MEMBER_PAGES_WORKER:{fetch:r=>memberJobHistory(r,member,readCouponOwner)}};
  const read=async()=>front.fetch(request(),chat);
  return {clients,docs,sessions,payments,credits,session,env,member,chat,calls,read,tables};
}
test('signed member view reads verified cash and allocated credits only, chat receives navigation only',async()=>{
  const x=setup();
  assert.equal(await canReviewJobs(x.chat,subject),true);
  const r=await x.read(),html=await r.text();
  assert.match(r.headers.get('cache-control'),/no-store/);
  assert.match(html,/8,300\.00 บาท/);assert.match(html,/13,500\.00 บาท/);
  assert.match(html,/คงเหลือตามยอดที่ยืนยัน <strong>0\.00 บาท/);
  assert.doesNotMatch(html,/txn|ref1|dm2_|recCCC|checkout|<form/);
  assert.equal(x.calls.filter(c=>c==='credit-balance').length,4);
});
for(const [name,change] of Object.entries({
  'ambiguous client':x=>x.clients.push(x.clients[0]),
  'wrong job owner':x=>x.docs[0].fields.fldlPdR0pmynCY6fW=[rec('X')],
  'wrong session owner':x=>x.sessions[0].fields.fld6P6if0vDZCeV0C=[rec('X')],
  'missing payment owner':x=>delete x.payments[0][0].fields.fldcrLuJijj7xr0y8,
  'wrong credit owner':x=>x.credits[0].client_record_id=rec('D'),
  'missing provider transaction':x=>delete x.payments[0][0].fields[F.transaction],
  'shared transaction':x=>x.payments[1][0].fields[F.transaction]='txn0',
  'conflicting verification':x=>x.payments[1][0].fields.fld0aatroI5poWOSo='failed',
  'mismatched job link':x=>x.payments[1][0].fields.fldVR9a8setA4lBFZ=[rec('A')],
  'missing price':x=>delete x.sessions[0].fields.fldEcDkF7CH9VixWM,
  'price conflict':x=>x.sessions[0].fields[F.total]=12000,
  'unavailable credit':x=>delete x.env.DOUBLE_MOMENT_COORDINATOR,
  'no QA substitution':x=>x.env.QA_JOB_FIXTURE_LEDGER_V1={},
  'reversed payment':x=>x.payments[1][1].fields[F.status]='Refunded',
  'same deposit twice':x=>x.payments[0].push({...x.payments[0][0],id:'copy'})
}))test(name+' withholds amounts',async()=>{
  const x=setup();change(x);
  const html=await (await x.read()).text();
  assert.match(html,/กำลังตรวจสอบ/);assert.doesNotMatch(html,/บาท/);
  assert.equal(await canReviewJobs(x.chat,subject),false);
});
test('expired or mismatched session never reaches the ledgers',async()=>{
  const x=setup();x.session.expires_at=1;assert.doesNotMatch(await (await x.read()).text(),/บาท/);
  x.session.expires_at=Date.now()+60000;x.session.identity_key='other';
  assert.doesNotMatch(await (await x.read()).text(),/บาท/);assert.equal(x.calls.length,0);
});
test('session changing during lookup suppresses the result',async()=>{
  const x=setup();let n=0;
  x.member.LIFF_IDENTITY_KV.get=async()=>++n===1?x.session:null;
  assert.doesNotMatch(await (await x.read()).text(),/บาท/);assert.equal(n,2);
});
test('private reader rejects unsigned or browser-selected amounts before any data access',async()=>{
  const x=setup();
  for(const key of ['', 'fake']){
    const r=await ownedJobHistory(new Request(jobReaderUrl,{method:'POST',headers:{'x-internal-token':key},
      body:JSON.stringify({line_user_id:subject,amount:10})}),x.env);
    assert.equal(r.status,key?503:403);
  }
  assert.equal(x.calls.length,0);
});
test('history CTA returns through LIFF and can only open the read-only view',async()=>{
  const runtime={MEMBER_PAGES_WORKER:{fetch:async()=>new Response(
    '<html><head></head><body><script nonce="test">const target = "/member/payments";</script></body></html>',
    {headers:{'content-type':'text/html'}})}};
  const response=await front.fetch(new Request('https://mmdbkk.com/member/liff?liff.state=%3Fintent%3Dcontinue_payment%26view%3Djob_history'),runtime);
  assert.equal(response.headers.get('x-mmd-liff-return-target'),'/my-mmd/payments?view=job_history');
});

function sourceCredit(x){
  const id=rec('Q');
  x.sessions[0].fields.fldgCJ71DKCLElneY=[id];
  const fields={fldil7TkCWHRfIHVp:[client],fldBQQZtj3BivZubi:[x.sessions[0].id]};
  x.tables.tblKvhl2zZm9yYBmT.push({id,fields});
  return fields;
}
test('issuing a credit from an old session never reduces its balance',async()=>{
  const x=setup();
  sourceCredit(x).fldKcF81477e1kTx6=[rec('Z')];
  assert.match(await (await x.read()).text(),/8,300\.00 บาท/);
});
for(const [name,change] of Object.entries({
  'credit applied to another listed job':x=>sourceCredit(x).fldKcF81477e1kTx6=[x.sessions[1].id],
  'credit belongs to a different client':x=>sourceCredit(x).fldil7TkCWHRfIHVp=[rec('X')],
  'unreadable linked credit':x=>x.sessions[0].fields.fld5VhzAXw0CKXvrO=[rec('Q')],
  'unreconciled ledger movement':x=>x.tables.tblSSdfeXNsHu3MRn.push({id:rec('L'),fields:{fldNis6u5VILZVQtC:'s0'}})
}))test(name+' requires review without showing a balance',async()=>{
  const x=setup();change(x);
  const html=await (await x.read()).text();
  assert.match(html,/กำลังตรวจสอบ/);assert.doesNotMatch(html,/บาท/);
  assert.equal(await canReviewJobs(x.chat,subject),false);
});

function legacySetup({pending=false,extra=false,corrected=false}={}){
  const x=setup(),proofId=rec('P');
  x.docs.length=x.sessions.length=x.clients[0].fields.fldd1A2G4mXPPuGPY.length=x.clients[0].fields.fld4XfUtSIA9N24YI.length=1;
  const job=x.docs[0].fields,s=x.sessions[0].fields,p=x.payments[0][0].fields;
  delete job.fld3pY2uK4JsHUeYe;
  delete p[F.transaction];delete p[F.provider];
  const total=corrected?4500:pending?25000:20000,due=corrected?1350:pending?7500:6000;
  const pricing={discount_mode:'none',discount_thb:0,deposit_basis_thb:total,full_price_thb:total,
    net_price_thb:total,deposit_due_thb:due,deposit_received_thb:corrected?due:0,balance_thb:total-due};
  if(corrected)pricing.refund_thb=total-due;
  s[F.total]=total;s[F.sessionStatus]=pending?'Pending':'Confirmed';
  s.fldEcDkF7CH9VixWM='[SIGIL Pricing v1] '+JSON.stringify(pricing);
  s.fldTY5lE6m0kQf72n=corrected?'paid':'partial';
  p[F.amount]=due;p[F.intent]='Confirmed';p.fld0aatroI5poWOSo='verified';
  p.fldCjauctZIE5sYc9=[proofId];p.fldVR9a8setA4lBFZ=[rec('A')];
  job.fldXr5dLdOsUk7aSc=corrected?total:due;job.fldeZyprPfsxDO68t=['deposit0'];
  const proof={fldz3Tg9eOm19h0Jd:'demo',fldNAxLhaA1QOBYUc:corrected?total:due,
    fldyeyV7aL0dkbLLE:'ref0',fld45QUtZAl3FEmW4:'verified',fldpZKEBnKRud4qFu:'2026-10-01',
    fldCxpxz5fgLTc9lV:'payments-worker',fldLTgArSK7U0695K:['deposit0'],
    fldiAWyWidvUOXi1q:[rec('S')],fldQB8ZZ9WSanCNzr:[client],fldqxaVCuSSuDEnFv:'evidence_sha256='+'a'.repeat(64)};
  x.tables.tblfJfM4Sqag9zrLi=[{id:proofId,fields:proof}];
  if(extra)x.payments[0].push({id:'other',fields:{[F.amount]:due,[F.ref]:'other',[F.stage]:'deposit',
    [F.paymentSession]:'s0',[F.status]:'Pending',[F.verification]:'pending_review',fld0aatroI5poWOSo:'pending_review'}});
  if(corrected){
    s.fldwl9Gs5tYlXG5ls='[MMD_SELECTED_MODEL_HOLD_V1] {}';
    s[F.paidSum]=total;s[F.customerDue]=0;
    p.fldjsZIKoJPawlb2u='[ADMIN CORRECTION 2026-10-10] original_amount_thb=4500; corrected_amount_thb=1350; refund_thb=3150; corrected_by=owner';
    x.payments[0].push({id:'final',fields:{...p,[F.amount]:3150,[F.ref]:'closing',[F.stage]:'final',
      fldCjauctZIE5sYc9:[],fldjsZIKoJPawlb2u:'slip_ref=mock; amount_thb=3150.00; [OWNER VERIFIED 2026-10-11 19:52+07:00] owner confirmed payment received'}});
    job.fldeZyprPfsxDO68t.push('final');
  }
  return {...x,job,s,p,proof};
}
for(const [opts,amount,left,notice] of [
  [{corrected:true},'4,500.00','0.00','ไม่ต้องโอนเพิ่ม'],
  [{extra:true},'6,000.00','14,000.00','ประวัติรับเงินเท่านั้น'],
  [{pending:true},'7,500.00','17,500.00','งานยังรอยืนยัน']
])test('legacy receipt, read twice without double counting '+amount,async()=>{
  const x=legacySetup(opts);
  assert.equal(await canReviewJobs(x.chat,subject),true);
  const html=await(await x.read()).text();
  assert.equal(html,await(await x.read()).text());
  assert.ok(html.includes('ชำระแล้วรวมมัดจำ <strong>'+amount+' บาท'));
  assert.ok(html.includes((opts.corrected?'คงเหลือตามยอดที่ยืนยัน':'ส่วนต่างตามเอกสาร')+' <strong>'+left+' บาท'));
  assert.ok(html.includes(notice));
  assert.doesNotMatch(html,/checkout|<form|<button|slip_ref|ยืนยันการจอง/);
});
for(const [name,mutate] of Object.entries({
  'wrong proof client':x=>x.proof.fldQB8ZZ9WSanCNzr=[rec('X')],
  'wrong proof session':x=>x.proof.fldiAWyWidvUOXi1q=[rec('X')],
  'proof on another payment':x=>x.proof.fldLTgArSK7U0695K=['other'],
  'no owner review after import':x=>{delete x.proof.fldiAWyWidvUOXi1q;delete x.proof.fldQB8ZZ9WSanCNzr},
  'proof alone is pending':x=>x.proof.fld45QUtZAl3FEmW4='pending',
  'revoked verification':x=>x.p[F.verification]='reversed',
  'unconfirmed intent':x=>x.p[F.intent]='Pending',
  'different proof amount':x=>x.proof.fldNAxLhaA1QOBYUc=4501,
  'mismatched rollup':x=>x.job.fldXr5dLdOsUk7aSc=9000,
  'unresolved refund':x=>x.job.fldgjajJ8hYV6Ddmh=100,
  'cancelled job':x=>x.job.fld3pY2uK4JsHUeYe='Cancelled',
  'cancelled session':x=>x.s[F.sessionStatus]='Cancelled',
  'pending identity':x=>x.s.fldwl9Gs5tYlXG5ls='[MMD_PENDING_IDENTITY_V1]',
  'job hold':x=>x.s.fldwl9Gs5tYlXG5ls='[MMD_JOB_HOLD_V1]',
  'two price snapshots':x=>x.s.fldwl9Gs5tYlXG5ls=x.s.fldEcDkF7CH9VixWM+' ',
  'wrong price basis':x=>x.s[F.total]=5200,
  'missing owner adjustment':x=>delete x.p.fldjsZIKoJPawlb2u,
  'only a slip for final transfer':x=>x.payments[0][1].fields.fldjsZIKoJPawlb2u='slip_ref=mock; amount_thb=3150.00',
  'two matching proofs':x=>x.tables.tblfJfM4Sqag9zrLi.push({id:rec('T'),fields:x.proof}),
  'applied credit':x=>x.credits[0].paid_credit_thb=10000,
  'mismatched customer balance':x=>x.s[F.customerDue]=100,
  'unexpected extra deposit':x=>x.payments[0].push({id:'unexpected',fields:{...x.p,[F.ref]:'unexpected'}})
}))test('legacy history hidden on '+name,async()=>{
  const x=legacySetup({corrected:true});mutate(x);
  assert.equal(await canReviewJobs(x.chat,subject),false);
  assert.doesNotMatch(await(await x.read()).text(),/บาท|ชำระครบแล้ว/);
});

function reviewedImport(){
  const x=legacySetup({extra:true});
  delete x.proof.fldiAWyWidvUOXi1q;delete x.proof.fldQB8ZZ9WSanCNzr;
  const at='2026-10-15T05:44:38Z',hash='e'.repeat(64);
  const evidence={schema:'mmd_admin_slip_upload_v1',match:{ambiguous:false},evidence_sha256:hash,
    manual_evidence_review:{reviewed_at:at,reviewed_by:'per'},
    evidence_corrections:[{corrected_at:at,after:{payment_ref:'ref0',amount_thb:6000}}],
    payments_worker_handoff:{proof_id:'demo',evidence_sha256:hash}};
  return {x,evidence};
}
test('imported proof needs a matching Per review and a verified payment',async()=>{
  const {x,evidence}=reviewedImport();
  x.proof.fldqxaVCuSSuDEnFv=JSON.stringify(evidence);
  assert.equal(await canReviewJobs(x.chat,subject),true);
  assert.match(await(await x.read()).text(),/14,000\.00 บาท/);
});
for(const [name,change] of Object.entries({
  'different reviewer':e=>e.manual_evidence_review.reviewed_by='other',
  'later correction':e=>e.evidence_corrections[0].corrected_at='2026-12-01',
  'different ref':e=>e.evidence_corrections[0].after.payment_ref='other',
  'different amount':e=>e.evidence_corrections[0].after.amount_thb=3000,
  'different hash':e=>e.payments_worker_handoff.evidence_sha256='b'.repeat(64),
  'ambiguous':e=>e.match.ambiguous=true,
  'revoked':e=>e.review_state='revoked'
}))test('reviewed import rejected on '+name,async()=>{
  const {x,evidence}=reviewedImport();change(evidence);
  x.proof.fldqxaVCuSSuDEnFv=JSON.stringify(evidence);
  assert.equal(await canReviewJobs(x.chat,subject),false);
  assert.doesNotMatch(await(await x.read()).text(),/บาท/);
});

test('Workers-compatible history reads do not follow a redirect or accept its body',async()=>{
  for (const layer of ['page','reader','registry']){
    const x=setup(),seen=[];
    const binding={page:x.chat.MEMBER_PAGES_WORKER,reader:x.member.PAYMENTS_WORKER,registry:x.env.AIRTABLE_HTTP}[layer];
    binding.fetch=async req=>{
      seen.push(req.redirect);
      return Response.json({ok:true,history:true,authority:'owned_jobs_v1',items:[{}]},
        {status:302,headers:{location:'https://redirect.invalid/'}});
    };
    assert.equal(await canReviewJobs(x.chat,subject),false);
    const html=await(await x.read()).text();
    assert.doesNotMatch(html,/8,300\.00|13,500\.00|<details>/);
    assert.deepEqual(seen,['manual','manual'],layer);
  }
});
