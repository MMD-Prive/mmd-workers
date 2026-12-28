import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {handleMemberEmailRecovery, resumeStatusRecovery} from '../src/member-email-recovery.js';
import {CustomerRequestMutationCoordinator} from '../src/customer-request-mutation-live.js';

const line='U'+'a'.repeat(32), ref='IMR-'+'1'.repeat(20), email='fixture@example.invalid';
const secret='fixture'.repeat(6);
const digest=s=>createHmac('sha256',secret).update(s).digest('hex');
function fixture() {
  const values=new Map(), sent=[], writes=[];
  let chain=Promise.resolve();
  const durable=new CustomerRequestMutationCoordinator({
    storage:{get:async k=>values.get(k), put:async(k,v)=>values.set(k,v)},
    blockConcurrencyWhile:fn=>chain=chain.then(fn)
  });
  const client={id:'rec'+'C'.repeat(14),fields:{'Contact Email':email,line_user_id:'U'+'b'.repeat(32)}};
  const member={id:'rec'+'M'.repeat(14),fields:{Clients:[client.id],'Contact Email':email,line_id:'U'+'b'.repeat(32)}};
  const fields={merge_request_id:ref,line_user_id:line,status:'pending_verification',
    source_path:'/member/api/liff/recovery',match_type:'exact_member_email',
    identity_email:email,'Candidate Client':[client.id],'Candidate Member':[member.id]};
  const row={id:'rec'+'R'.repeat(14),fields};
  const session={line_user_id:line,identity_key:digest('identity:'+line),member_exists:false,
    liff_intent:'status',recovery_binding:'fixture',expires_at:Date.now()+300000};
  const members=[member];
  const env={AIRTABLE_API_KEY:'test',AIRTABLE_BASE_ID:'test',LIFF_SESSION_SECRET:secret,
    LIFF_IDENTITY_KV:{get:async k=>k==='liff:session:'+digest('session:fixture')?session:null},
    CUSTOMER_REQUEST_MUTATION:{idFromName:k=>k,get:()=>({fetch:(url,init)=>durable.fetch(new Request(url,init))})},
    RECOVERY_EMAIL:{send:async m=>sent.push(m)},
    AIRTABLE_HTTP:{fetch:async r=>{
      if(r.method==='GET') return Response.json({records:new URL(r.url).pathname.endsWith('/Members')?members:r.url.includes('/Clients?')?[client]:[row]});
      assert.equal(r.method,'PATCH');
      assert.ok(r.url.endsWith('/'+row.id));
      const body=await r.json();writes.push(body.fields);Object.assign(fields,body.fields);
      return Response.json(row);
    }}};
  const call=(op,extra={})=>handleMemberEmailRecovery(new Request('https://mmdbkk.com/member/api/liff/recovery',{
    method:'POST',headers:{cookie:'__Host-mmd_liff_session=fixture',origin:'https://mmdbkk.com',
      'content-type':'application/json','x-mmd-recovery':'email-otp'},
    body:JSON.stringify({op,merge_request_id:ref,...extra})}),env);
  return {call,env,client,fields,session,sent,writes,members,values,code:()=>sent.at(-1).text.match(/[0-9]{6}/)[0]};
}
test('existing receipt sends only on request and records mailbox proof once, never transfers LINE',async()=>{
  const f=fixture();
  const start=await resumeStatusRecovery(new Request('https://mmdbkk.com/member/api/liff/start',{headers:{'x-mmd-status-view':'status22'}}),f.env,f.session,{member_resolved:false});
  assert.equal(start.identity_recovery.email_otp,true);
  assert.equal(f.sent.length,0);
  const sent=await f.call('send');
  assert.equal(sent.status,200);
  assert.equal(f.sent[0].to,email);
  const output=await sent.text();
  assert.ok(!output.includes(email)&&!output.includes(f.code()));
  assert.equal((await f.call('send')).status,429);
  const replies=await Promise.all([f.call('verify',{code:f.code()}),f.call('verify',{code:f.code()})]);
  assert.equal(replies.filter(r=>r.ok).length,1);
  const data=(await replies.find(r=>r.ok).json()).data;
  assert.equal(data.state,'owner_review');
  assert.ok(Object.values(data.grants).every(v=>v===false));
  assert.equal(f.writes.length,1);
  assert.deepEqual(Object.keys(f.writes[0]).sort(),['email_verified_at','verification_method']);
  assert.equal((await (await f.call('inspect')).json()).data.state,'owner_review');
});
for(const [name,mutate] of Object.entries({
  conflict:f=>f.client.fields.line_user_id=line, duplicate:f=>f.members.push(f.members[0]), differentEmail:f=>f.fields.identity_email='other@example.invalid',
  differentLine:f=>f.fields.line_user_id='U'+'c'.repeat(32),reviewed:f=>f.fields.status='approved',
  expired:f=>f.session.expires_at=1,grace:f=>f.session.read_grace_only=true,
  wrongIntent:f=>f.session.liff_intent='renew',linked:f=>f.session.member_exists=true,
  senderUnavailable:f=>delete f.env.RECOVERY_EMAIL,
})) test('withhold OTP on '+name,async()=>{
  const f=fixture();mutate(f);assert.equal((await f.call('send')).ok,false);
  assert.equal(f.sent.length+f.writes.length,0);
});
test('reject recipient override and incorrect reference',async()=>{
  const f=fixture();
  assert.equal((await f.call('send',{email})).ok,false);
  assert.equal((await f.call('send',{merge_request_id:'IMR-'+'2'.repeat(20)})).ok,false);
  assert.equal(f.sent.length,0);
});
test('attempt budget, expiry and binding are enforced',async()=>{
  for(const mode of ['attempts','expiry','session','owner']){
    const f=fixture();await f.call('send');
    if(mode==='attempts') for(let i=0;i<5;i++) await f.call('verify',{code:f.code()==='000000'?'111111':'000000'});
    if(mode==='expiry') f.values.get('recoveryOtp').until=0;
    if(mode==='session') f.session.recovery_binding='new';
    if(mode==='owner') f.members[0].fields.line_id='U'+'d'.repeat(32);
    assert.equal((await f.call('verify',{code:f.code()})).ok,false);
    assert.equal(f.writes.length,0);
  }
});


import {legacyRecoveryScenarios, runLegacyRecoveryFixture} from '../../isolated-qa-staging-worker/qa/kenji-membership/legacy-recovery-fixture.mjs';
for (const scenario of legacyRecoveryScenarios) test('isolated legacy recovery from first request: '+scenario,()=>runLegacyRecoveryFixture(scenario));
