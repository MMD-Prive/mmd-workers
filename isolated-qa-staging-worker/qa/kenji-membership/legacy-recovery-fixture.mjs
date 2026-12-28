import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {handleMemberEmailRecovery, resumeStatusRecovery} from '../../../member-pages-worker/src/member-email-recovery.js';
import {CustomerRequestMutationCoordinator} from '../../../member-pages-worker/src/customer-request-mutation-live.js';
import {checkIdentity, verifyLineToken} from '../../identity-verification.mjs';
import {handleStart, handleStatus, handleMemberProfile} from '../../../member-pages-worker/src/liff-identity-foundation.js';
import {handleOwnerMyMmdRecoveryDiagnosticRpc} from '../../../member-pages-worker/src/owner-my-mmd-recovery-diagnostic.js';
import authRuntime from '../../../auth-worker/src/my-mmd-runtime-index.js';
import {commitCanonicalIdentity, CLIENTS_TABLE, STAGING_TABLE} from '../../../scripts/line-official-legacy/canonical-identity-commit-adapter.js';

const line='U'+'a'.repeat(32);
const secret='fixture'.repeat(6);
const digest=s=>createHmac('sha256',secret).update(s).digest('hex');

export const legacyRecoveryScenarios = ['legacy-only','legacy-reviewed','legacy-old-receipt','legacy-duplicate','legacy-foreign-line',
  'legacy-no-tag','legacy-no-owner','legacy-future-review','legacy-disabled','legacy-nonsynthetic','legacy-real-mail','legacy-paginated',
  'legacy-mismatched-pin','legacy-canonical-arrived','legacy-entitlement-arrived','legacy-review-changed',
  'legacy-revoked','legacy-receipt-approved','canonical-existing','other-line-owner'];

export async function runLegacyRecoveryFixture(scenario){
  assert.ok(legacyRecoveryScenarios.includes(scenario));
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
    const legacy=scenario.startsWith('legacy-');
    const email=scenario==='legacy-real-mail'?'fixture@example.com':'fixture@example.invalid';
    const fullStatus=scenario==='legacy-reviewed';
    const origin=fullStatus?'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev':'https://mmdbkk.com';
    const oldLine=scenario==='other-line-owner'?'U'+'b'.repeat(32):'';
    const otpAllowed=['canonical-existing','legacy-reviewed','legacy-old-receipt','legacy-review-changed','legacy-revoked'].includes(scenario);
    const otpVerified=['canonical-existing','legacy-reviewed','legacy-old-receipt'].includes(scenario);
    const stage={id:'rec'+'S'.repeat(14),fields:{import_id:'fixture-recovery-legacy',source_file_title:'synthetic-note',line_tags_raw:'#client #mem2025',raw_note:'synthetic renewal note',email_candidate:email,review_status:'review_required',dry_run_only:true}};
    const client={id:'rec'+'C'.repeat(14),fields:{'Contact Email':email,line_user_id:oldLine}};
    const member={id:'rec'+'M'.repeat(14),fields:{'Contact Email':email,line_id:oldLine,Clients:[client.id]}};
    const tables=new Map([
      ['Members',legacy?[]:[member]],['Clients',legacy?[]:[client]],['MMD — Member Entitlements',[]],
      ['LINE OFC Client Import Staging',[stage]],['MMD — Identity Merge Requests',[]],
      ['MMD — Pre-Session Client Index',[]],['Client Access Evidence',[]],
      ...['member_packages','points_ledger','sessions','payments','MMD — Console Inbox','MMD — LINE OFC Client Import Staging'].map(name=>[name,[]])
    ]);
    const receiptTable='MMD — Identity Merge Requests';
    const session={line_user_id:line,identity_key:digest('identity:'+line),member_exists:false,
      liff_intent:'status',recovery_binding:'fixture',expires_at:Date.now()+300000};
    let token='fixture';
    const kv=new Map([['liff:session:'+digest('session:'+token),JSON.stringify(session)]]);
    const dos=new Map(), sent=[], writes=[];
    const env={AIRTABLE_API_KEY:'synthetic',AIRTABLE_BASE_ID:'fixture-base',LIFF_SESSION_SECRET:secret,
      CARE_BACK_STAGING_MODE:scenario==='legacy-nonsynthetic'?'disabled':'synthetic',LEGACY_STAGING_RECOVERY_ENABLED:scenario==='legacy-disabled'?'false':'true',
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
        if(r.method==='GET'){
          const formula=url.searchParams.get('filterByFormula')||'';
          if(table==='LINE OFC Client Import Staging'&&formula.includes('{line_user_id}'))return Response.json({records:rows.filter(row=>row.fields.line_user_id===line)});
          return Response.json({records:rows,...(scenario==='legacy-paginated'&&table==='MMD — Member Entitlements'?{offset:'fixture-next'}:{})});
        }
        assert.equal(table,receiptTable);
        const data=await r.json();writes.push({table,method:r.method,fields:data.fields||data.records[0].fields});
        if(r.method==='POST'){assert.equal(rows.length,0);const row={id:'rec'+'R'.repeat(14),fields:data.records[0].fields};rows.push(row);return Response.json({records:[row]});}
        assert.equal(r.method,'PATCH');assert.equal(parts[4],rows[0].id);Object.assign(rows[0].fields,data.fields);return Response.json(rows[0]);
      }}};
    const req=(body,otp=false)=>new Request(origin+'/member/api/liff/recovery',{method:'POST',
      headers:{origin,cookie:'__Host-mmd_liff_session='+token,'content-type':'application/json',...(otp?{'x-mmd-recovery':'email-otp'}:{})},body:JSON.stringify(body)});
    const statusReq=new Request(origin+'/member/api/liff/start',{headers:{'x-mmd-status-view':'status22'}});
    const readRoute=(path)=>new Request(origin+path,{headers:{origin,cookie:'__Host-mmd_liff_session='+token}});
    const rotate=response=>{token=response.headers.get('set-cookie').match(/__Host-mmd_liff_session=([^;]+)/)[1];};
    if(fullStatus){
      Object.assign(env,{CARE_BACK_STAGING_MODE:'synthetic',LINE_LOGIN_CHANNEL_ID:'2012247942',
        MEMBER_STATUS_RESOLVER_SECRET:secret,AIRTABLE_TABLE_MEMBERS:'Members',AIRTABLE_TABLE_CLIENTS:'Clients',
        AIRTABLE_TABLE_MEMBER_ENTITLEMENTS:'MMD — Member Entitlements',AIRTABLE_MEMBERS_LINE_USER_ID_FIELD:'line_id',
        ENTITLEMENT_TIER_DISPLAY_ENABLED:'true',
        LINE_ID_TOKEN_VERIFIER:{fetch:async req=>{
          assert.equal(new URL(req.url).origin,'https://api.line.me');
          const params=new URLSearchParams(await req.text());
          assert.equal(params.get('id_token'),'fixture-line-token');
          return Response.json({aud:'2012247942',sub:line,exp:Date.now()/1000+60});
        }},
        MEMBER_STATUS_RESOLVER:{fetch:r=>authRuntime.fetch(r,env)},
        LIFF_GATEWAY_STORE:{upsertSession:async()=>({record_id:'rec'+'G'.repeat(14)}),
          recordDecision:async()=>{},loadScreen:async()=>null,resolvePackage:async()=>null,hasHallAudienceInventory:async()=>false}
      });
      const started=await handleStart(new Request(origin+'/member/api/liff/start',{method:'POST',
        headers:{origin,'content-type':'application/json','x-mmd-status-view':'status22'},
        body:JSON.stringify({id_token:'fixture-line-token',liff_intent:'status'})}),env);
      assert.equal(started.status,200);
      const data=(await started.json()).data;
      assert.equal(data.member_resolved,false);
      assert.ok(data.recovery_binding);
      rotate(started);
      Object.assign(session,JSON.parse(kv.get('liff:session:'+digest('session:'+token))));
    }
    const unresolved={member_resolved:false,recovery_binding:'fixture',screen:{actions:[{id:'recovery_evidence'}]}};
    assert.deepEqual(await resumeStatusRecovery(statusReq,env,session,unresolved),unresolved);
    const first=await handleMemberEmailRecovery(req({email,recovery_binding:session.recovery_binding}),env);
    assert.equal(first.status,200);
    const firstData=(await first.json()).data;
    assert.equal(firstData.state,'review_required');
    assert.ok(Object.values(firstData.grants).every(v=>v===false));
    token=first.headers.get('set-cookie').match(/__Host-mmd_liff_session=([^;]+)/)[1];
    const receipt=tables.get(receiptTable)[0];
    const expected=legacy?'line_ofc_email':scenario==='other-line-owner'?'ambiguous':'exact_member_email';
    assert.equal(receipt.fields.match_type,expected);
    if(legacy){
      const before=await resumeStatusRecovery(statusReq,env,session,unresolved);
      assert.equal(before.identity_recovery.email_otp,undefined);
      assert.equal(receipt.fields.email_verified_at,undefined);
      assert.equal(sent.length,0);
      if(scenario!=='legacy-only'){
        // Existing Staging review fields, not a caller-supplied claim.
        Object.assign(stage.fields,{decision:'create_new_client',decision_source:'manual_review',
          reviewed_by:'synthetic-owner',reviewed_at:new Date().toISOString(),review_note:'Archived mailbox evidence inspected'});
      }
      if(scenario==='legacy-duplicate')tables.get('LINE OFC Client Import Staging').push({...stage,id:'rec'+'D'.repeat(14)});
      if(scenario==='legacy-foreign-line')stage.fields.line_user_id='U'+'d'.repeat(32);
      if(scenario==='legacy-no-tag')stage.fields.line_tags_raw='#client-other';
      if(scenario==='legacy-no-owner')delete stage.fields.reviewed_by;
      if(scenario==='legacy-future-review')stage.fields.reviewed_at='2099-01-01';
      if(scenario==='legacy-mismatched-pin'||scenario==='legacy-old-receipt'){
        const payload=JSON.parse(receipt.fields.payload_json);
        if(scenario==='legacy-mismatched-pin')payload.legacy_stage_record_id='rec'+'X'.repeat(14);
        else delete payload.legacy_stage_record_id;
        receipt.fields.payload_json=JSON.stringify(payload);
      }
      if(scenario==='legacy-canonical-arrived')tables.get('Clients').push(client);
      if(scenario==='legacy-entitlement-arrived')tables.get('MMD — Member Entitlements').push({id:'rec'+'E'.repeat(14),fields:{member_email:email}});
      if(scenario==='legacy-receipt-approved')receipt.fields.status='approved';
    }
    const status=await resumeStatusRecovery(statusReq,env,session,unresolved);
    assert.equal(status.identity_recovery.state,'review_required');
    assert.equal(status.member_resolved,false);
    assert.equal(Boolean(status.identity_recovery.email_otp),otpAllowed);
    const send=await handleMemberEmailRecovery(req({op:'send',merge_request_id:firstData.merge_request_id},true),env);
    if(otpAllowed){
      assert.equal(send.status,200);
      assert.equal(sent.length,1);
      const code=sent[0].text.match(/[0-9]{6}/)[0];
      if(scenario==='legacy-review-changed')stage.fields.review_note='Owner reviewed changed evidence';
      if(scenario==='legacy-revoked')stage.fields.decision='do_not_import';
      const proof=await handleMemberEmailRecovery(req({op:'verify',merge_request_id:firstData.merge_request_id,code},true),env);
      if(otpVerified){
        assert.equal(proof.status,200);
        const result=(await proof.json()).data;
        assert.equal(result.state,'owner_review');
        assert.ok(Object.values(result.grants).every(v=>v===false));
        assert.equal(receipt.fields.verification_method,'email_otp');
        assert.ok(receipt.fields.email_verified_at);
        assert.equal(writes.length,2);
        if(legacy){
          const audit=JSON.parse(receipt.fields.payload_json).legacy_email_proof;
          assert.equal(audit.stage_record_id,stage.id);
          assert.match(audit.approval_hash,/^[a-f0-9]{64}$/);
          assert.equal(audit.verified_at,receipt.fields.email_verified_at);
          assert.equal(tables.get('Clients').length,0);
          assert.equal(tables.get('Members').length,0);
          assert.equal(tables.get('MMD — Member Entitlements').length,0);
        }
        const after=await resumeStatusRecovery(statusReq,env,session,unresolved);
        assert.equal(after.identity_recovery.email_verified,true);
        assert.equal(after.member_resolved,false);
        assert.ok(!JSON.stringify(after).includes(stage.id));
        assert.ok(!JSON.stringify(after).includes(email));
        if(fullStatus){
          const ownerReq=new Request('https://member-pages-worker.internal/__internal/admin/my-mmd/recovery-diagnostic',{
            method:'POST',headers:{'content-type':'application/json','x-mmd-internal-call':'true','x-mmd-service-binding':'admin-worker'},
            body:JSON.stringify({merge_request_id:firstData.merge_request_id})});
          const owner=await handleOwnerMyMmdRecoveryDiagnosticRpc(ownerReq,env);
          assert.equal(owner.status,200);
          const record=(await owner.json()).identity_recovery_request;
          assert.equal(record.legacy_mailbox_review.email_verified,true);
          assert.equal(record.legacy_mailbox_review.owner_review_pending,true);
          assert.equal(record.legacy_mailbox_review.stage_record_id,stage.id);
          assert.ok(!JSON.stringify(record).includes(JSON.parse(receipt.fields.payload_json).legacy_email_proof.approval_hash));
          // Actual Status22 profile route still refuses a member that is only
          // email-verified; the authenticated session is rotated normally.
          const pending=await handleMemberProfile(readRoute('/member/api/liff/profile'),env);
          assert.equal(pending.status,404);
          rotate(pending);
        }
      } else {
        assert.equal(proof.ok,false);
        assert.equal(receipt.fields.email_verified_at,undefined);
        assert.equal(writes.length,1);
      }
    } else {
      assert.equal(send.status,scenario==='legacy-paginated'?503:409);
      assert.equal(sent.length,0);
      assert.equal(receipt.fields.email_verified_at,undefined);
      assert.equal(writes.length,1);
    }
    // Even successful mailbox proof never constitutes manual review or creates a canonical Client.
    if(['legacy-only','legacy-reviewed','legacy-old-receipt','canonical-existing','other-line-owner'].includes(scenario)) {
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
      if(legacy){
        await assert.rejects(()=>commitCanonicalIdentity({...options,apply:false}),/CANONICAL_CLIENT_NOT_FOUND/);
        assert.equal(mockWrites.length,0);
        if(fullStatus){
          // Independent simulated Owner decision & verified historical
          // canonical snapshot. Recovery itself did NOT create these rows.
          Object.assign(receipt.fields,{status:'approved',reviewed_by:'synthetic-owner-final',reviewed_at:new Date().toISOString()});
          tables.get('Clients').push(client);
          const plan=await commitCanonicalIdentity({...options,apply:false});
          assert.equal(plan.mutations.membership_or_entitlement_write,false);
          const committed=await commitCanonicalIdentity({...options,apply:true});
          assert.equal(committed.verified_contract,true);
          assert.deepEqual(mockWrites,[CLIENTS_TABLE,STAGING_TABLE]);
          Object.assign(member.fields,{line_id:line,member_id:'MMD-QA-RECOVERY-FIXTURE',name:'Synthetic QA Member'});
          tables.get('Members').push(member);
          const start=new Date(Date.now()-86_400_000).toISOString();
          const expiry=new Date(Date.now()+365*86_400_000).toISOString();
          tables.get('MMD — Member Entitlements').push({id:'rec'+'E'.repeat(14),fields:{
            entitlement_id:'synthetic-recovered-premium',client:[client.id],member:[member.id],member_email:email,line_user_id:line,
            package_code:'private_premium',access_status:'active',member_status:'active',start_at:start,expire_at:expiry}});
          receipt.fields.status='applied';
          const status=await handleStatus(readRoute('/member/api/liff/status'),env);
          assert.equal(status.status,200);
          assert.equal((await status.json()).data.member_resolved,true);
          rotate(status);
          const profile=await handleMemberProfile(readRoute('/member/api/liff/profile'),env);
          assert.equal(profile.status,200);
          const data=(await profile.json()).data;
          assert.equal(data.tier,'Premium');
          assert.equal(data.membership_status,'active');
          assert.equal(data.membership_expires_at,new Date(Date.parse(expiry)+7*3600_000).toISOString().slice(0,10));
          assert.equal(tables.get('Clients').length,1);
          assert.equal(tables.get('Members').length,1);
          assert.equal(tables.get('MMD — Member Entitlements').length,1);
          assert.equal(writes.length,2); // receipt only; no payment, points, or rights write from OTP.
        }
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
    }
    assert.equal(forbidden.length,0);
  } finally {globalThis.fetch=savedFetch;}
}
