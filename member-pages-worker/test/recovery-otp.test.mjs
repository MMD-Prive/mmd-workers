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


// Legacy-only note (no canonical Client/Member) and existing Member control.
// All transport, sessions and storage are in-memory. Never deliver mail or write real data.
import {checkIdentity, verifyLineToken} from '../../isolated-qa-staging-worker/identity-verification.mjs';
import {commitCanonicalIdentity, CLIENTS_TABLE, STAGING_TABLE} from '../../scripts/line-official-legacy/canonical-identity-commit-adapter.js';

for (const scenario of ['legacy-only','canonical-existing','other-line-owner']) test('isolated legacy recovery from first request: '+scenario, async()=>{
  const savedFetch=globalThis.fetch;
  const forbidden=[];
  globalThis.fetch=async()=>{forbidden.push('network');throw Error('QA_NETWORK_FORBIDDEN');};
  try {
    const verified=await checkIdentity('fixture-line-token','fixture-channel',line,(token,channel)=>
      verifyLineToken(token,channel,async (url,init)=>{
        assert.equal(url,'https://api.line.me/oauth2/v2.1/verify');
        assert.equal(init.body.get('id_token'),'fixture-line-token');
        return Response.json({aud:channel,sub:line,exp:Date.now()/1000+60});
      }));
    assert.equal(verified.allowed,true);
    const oldLine=scenario==='other-line-owner'?'U'+'b'.repeat(32):'';
    const stage={id:'rec'+'S'.repeat(14),fields:{import_id:'fixture-recovery-legacy',email_candidate:email,review_status:'review_required',dry_run_only:true}};
    const client={id:'rec'+'C'.repeat(14),fields:{'Contact Email':email,line_user_id:oldLine}};
    const member={id:'rec'+'M'.repeat(14),fields:{'Contact Email':email,line_id:oldLine,Clients:[client.id]}};
    const tables=new Map([
      ['Members',scenario==='legacy-only'?[]:[member]],['Clients',scenario==='legacy-only'?[]:[client]],
      ['LINE OFC Client Import Staging',[stage]],['MMD — Identity Merge Requests',[]],
      ['MMD — Pre-Session Client Index',[]],['Client Access Evidence',[]]
    ]);
    const receiptTable='MMD — Identity Merge Requests';
    const session={line_user_id:line,identity_key:digest('identity:'+line),member_exists:false,
      liff_intent:'status',recovery_binding:'fixture',expires_at:Date.now()+300000};
    let token='fixture';
    const kv=new Map([['liff:session:'+digest('session:'+token),JSON.stringify(session)]]);
    const dos=new Map(), sent=[], writes=[];
    const env={AIRTABLE_API_KEY:'synthetic',AIRTABLE_BASE_ID:'fixture-base',LIFF_SESSION_SECRET:secret,
      LIFF_IDENTITY_KV:{get:async k=>kv.has(k)?JSON.parse(kv.get(k)):null,put:async(k,v)=>kv.set(k,v),delete:async k=>kv.delete(k)},
      CUSTOMER_REQUEST_MUTATION:{idFromName:k=>k,get:k=>{
        if(!dos.has(k)){const values=new Map();let chain=Promise.resolve();dos.set(k,new CustomerRequestMutationCoordinator({
          storage:{get:async n=>values.get(n),put:async(n,v)=>values.set(n,v),delete:async n=>values.delete(n)},
          blockConcurrencyWhile:fn=>chain=chain.then(fn)
        }));}
        return {fetch:(url,init)=>dos.get(k).fetch(new Request(url,init))};
      }},
      RECOVERY_EMAIL:{send:async m=>{assert.equal(m.to,email);sent.push(m);}},
      AIRTABLE_HTTP:{fetch:async r=>{
        const url=new URL(r.url), parts=url.pathname.split('/').map(decodeURIComponent);
        assert.equal(parts[2],'fixture-base');
        const table=parts[3], rows=tables.get(table);
        assert.ok(rows,'unexpected table: '+table);
        if(r.method==='GET')return Response.json({records:rows});
        assert.equal(table,receiptTable);
        const data=await r.json();writes.push({table,method:r.method,fields:data.fields||data.records[0].fields});
        if(r.method==='POST'){assert.equal(rows.length,0);const row={id:'rec'+'R'.repeat(14),fields:data.records[0].fields};rows.push(row);return Response.json({records:[row]});}
        assert.equal(r.method,'PATCH');assert.equal(parts[4],rows[0].id);Object.assign(rows[0].fields,data.fields);return Response.json(rows[0]);
      }}};
    const req=(body,otp=false)=>new Request('https://mmdbkk.com/member/api/liff/recovery',{method:'POST',
      headers:{origin:'https://mmdbkk.com',cookie:'__Host-mmd_liff_session='+token,'content-type':'application/json',...(otp?{'x-mmd-recovery':'email-otp'}:{})},body:JSON.stringify(body)});
    const statusReq=new Request('https://mmdbkk.com/member/api/liff/start',{headers:{'x-mmd-status-view':'status22'}});
    const unresolved={member_resolved:false,recovery_binding:'fixture',screen:{actions:[{id:'recovery_evidence'}]}};
    assert.deepEqual(await resumeStatusRecovery(statusReq,env,session,unresolved),unresolved);
    const first=await handleMemberEmailRecovery(req({email,recovery_binding:'fixture'}),env);
    assert.equal(first.status,200);
    const firstData=(await first.json()).data;
    assert.equal(firstData.state,'review_required');
    assert.ok(Object.values(firstData.grants).every(v=>v===false));
    token=first.headers.get('set-cookie').match(/__Host-mmd_liff_session=([^;]+)/)[1];
    const receipt=tables.get(receiptTable)[0];
    const expected=scenario==='legacy-only'?'line_ofc_email':scenario==='other-line-owner'?'ambiguous':'exact_member_email';
    assert.equal(receipt.fields.match_type,expected);
    const status=await resumeStatusRecovery(statusReq,env,session,unresolved);
    assert.equal(status.identity_recovery.state,'review_required');
    assert.equal(status.member_resolved,false);
    assert.equal(Boolean(status.identity_recovery.email_otp),scenario==='canonical-existing');
    const send=await handleMemberEmailRecovery(req({op:'send',merge_request_id:firstData.merge_request_id},true),env);
    if(scenario==='canonical-existing'){
      assert.equal(send.status,200);
      assert.equal(sent.length,1);
      const code=sent[0].text.match(/[0-9]{6}/)[0];
      const proof=await handleMemberEmailRecovery(req({op:'verify',merge_request_id:firstData.merge_request_id,code},true),env);
      assert.equal(proof.status,200);
      assert.equal((await proof.json()).data.state,'owner_review');
      assert.equal(receipt.fields.verification_method,'email_otp');
      assert.ok(receipt.fields.email_verified_at);
      assert.equal(writes.length,2);
      const after=await resumeStatusRecovery(statusReq,env,session,unresolved);
      assert.equal(after.identity_recovery.email_verified,true);
      assert.equal(after.member_resolved,false);
    } else {
      assert.equal(send.status,409);
      assert.equal(sent.length,0);
      assert.equal(receipt.fields.email_verified_at,undefined);
      assert.equal(writes.length,1);
    }
    // Even successful mailbox proof never constitutes manual review or creates a canonical Client.
    await assert.rejects(()=>commitCanonicalIdentity({importId:stage.fields.import_id,apply:false,airtable:{
      findOne:async table=>{assert.equal(table,STAGING_TABLE);return stage;},
      list:async()=>{throw Error('unexpected canonical lookup before review');},
      request:async()=>{throw Error('QA_WRITE_FORBIDDEN');}
    }}),/CANONICAL_LINE_ID_INVALID/);
    assert.equal(stage.fields.matched_client,undefined);
    assert.equal(client.fields.line_user_id,oldLine);
    assert.equal(member.fields.line_id,oldLine);
    // Exercise the existing canonical adapter only after a separately simulated review.
    // Staging-only still has no canonical target; a Client-only link cannot grant Member rights.
    if(scenario!=='other-line-owner'){
      Object.assign(stage.fields,{line_user_id:line,decision:'link_existing_client',decision_source:'manual_review',
        reviewed_by:'synthetic-owner',reviewed_at:new Date().toISOString(),matched_client_id:client.id});
      const mockWrites=[];
      const mockAirtable={
        findOne:async table=>{assert.equal(table,STAGING_TABLE);return stage;},
        list:async(table,{filterByFormula:formula=''})=>{
          if(table===CLIENTS_TABLE){
            const rows=tables.get('Clients');
            return rows.filter(c=>formula.includes('RECORD_ID()')?formula.includes(c.id):c.fields.line_user_id===line);
          }
          assert.equal(table,STAGING_TABLE);
          return formula.includes('{match_type}')&&stage.fields.review_status!=='committed'?[]:[stage];
        },
        request:async(table,init)=>{
          assert.equal(init.method,'PATCH');
          const row=table===CLIENTS_TABLE?tables.get('Clients')[0]:table===STAGING_TABLE?stage:null;
          assert.ok(row);
          assert.equal(init.body.records[0].id,row.id);
          mockWrites.push(table);
          Object.assign(row.fields,init.body.records[0].fields);
          return {records:[row]};
        }
      };
      const options={importId:stage.fields.import_id,airtable:mockAirtable};
      if(scenario==='legacy-only'){
        await assert.rejects(()=>commitCanonicalIdentity({...options,apply:false}),/CANONICAL_CLIENT_NOT_FOUND/);
        assert.equal(mockWrites.length,0);
      } else {
        const plan=await commitCanonicalIdentity({...options,apply:false});
        assert.equal(plan.mutations.membership_or_entitlement_write,false);
        assert.equal(mockWrites.length,0);
        // Apply only to the injected, in-memory fixture.
        const committed=await commitCanonicalIdentity({...options,apply:true});
        assert.equal(committed.verified_contract,true);
        assert.deepEqual(mockWrites,[CLIENTS_TABLE,STAGING_TABLE]);
        assert.equal(client.fields.line_user_id,line);
        assert.equal(member.fields.line_id,'');
        const afterLink=await resumeStatusRecovery(statusReq,env,session,unresolved);
        assert.equal(afterLink.member_resolved,false);
        assert.equal(afterLink.identity_recovery.state,'review_required');
      }
    }
    assert.equal(forbidden.length,0);
  } finally {globalThis.fetch=savedFetch;}
});
