import test from 'node:test';
import assert from 'node:assert/strict';
import {personalMainAccess} from './next-lv/personal-main-access-qa.mjs';
import {handlePersonalMain} from '../member-pages-worker/src/member-personal-main.js';
import {personalMainDenial} from '../shared/personal-main-access.mjs';

const url='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/qa/personal-main/access';
const subject='U'+'0'.repeat(32);
const session={memberExists:true,memberId:'qa_member',lineUserId:subject,memberProfile:{member_id:'qa_member',membership_status:'active'}};
const account=async()=>({subject});
function qa(data) {
  return {QA_ENABLED:'true',QA_AUTH_RESOLVER_SECRET:'q'.repeat(32),QA_AUTH:{async fetch(path,init){
    assert.equal(new URL(path).pathname,'/__internal/member-profile/read');
    assert.deepEqual(JSON.parse(init.body),{line_user_id:subject,purpose:'liff_member_profile_read'});
    return Response.json({ok:true,data});
  }}};
}
for(const [reason,change] of [[null,{}],['membership_not_linked',{memberExists:false}],['invalid_member_id',{memberId:'?'}],
  ['line_identity_missing',{lineUserId:null}],['profile_member_mismatch',{memberProfile:{member_id:'qa_other',membership_status:'active'}}],
  ['membership_status',{memberProfile:{membership_status:'pending_review'}}],[null,{memberProfile:{membership_status:'expired'}}],[null,{memberProfile:{membership_status:'grace'}}]]) {
  test('production GET predicate '+(reason||JSON.stringify(change)),async()=>{
    const identity={...session,...change};
    assert.equal(personalMainDenial(identity),reason);
    const response=await handlePersonalMain(new Request('https://example.invalid/api/member/app/personal-main'),{LIFF_IDENTITY_KV:{get:async()=>null}},async()=>identity);
    assert.equal(response.status,reason?401:200);
    if(reason) assert.deepEqual(await response.json(),{ok:false,error:'member_session_required'});
  });
}
test('QA reads current linked subject only and returns a minimal decision',async()=>{
  for(const [data,status,receipt] of [
    [{member_exists:true,member_id:'qa_member',profile:session.memberProfile},200,{allowed:true}],
    [{member_exists:false},401,{allowed:false,reason:'membership_not_linked'}],
    [{member_exists:true,member_id:'qa_member',profile:{membership_status:'checking'}},401,{allowed:false,reason:'membership_status'}],
    [{},503,{error:'qa_profile_unavailable'}]]) {
    const r=await personalMainAccess(new Request(url),qa(data),account);
    assert.equal(r.status,status); assert.deepEqual(await r.json(),receipt);
  }
});
test('Access alone cannot authorize a read; reject alternate hosts, writes and query inputs before account lookup',async()=>{
  const env={QA_ENABLED:'true'};
  assert.equal((await personalMainAccess(new Request(url),env,async()=>null)).status,401);
  for(const [request,status] of [[new Request(url,{method:'PUT'}),405],[new Request(url+'?account=x'),400],[new Request(url.replace('mmd-isolated-qa-staging','other')),404]]){
    assert.equal((await personalMainAccess(request,env,()=>assert.fail('account lookup'))).status,status);
  }
});
