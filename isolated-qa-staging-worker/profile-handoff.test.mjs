import test from 'node:test';
import assert from 'node:assert/strict';
import {register} from 'node:module';
import {subjectDigest} from './private-handoff/customer-identity.mjs';

register('./staging-entry-test-loader.mjs',import.meta.url);
const {QaLineProfile}=await import('../member-pages-worker/src/model-console-live-entrypoint.js');
const {default:gateway}=await import('./dist/entry3250.mjs');
test('existing verified QA session reads grace and opens its own Private Home',async t=>{
  const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
  const id=crypto.randomUUID(), subject='U'+'a'.repeat(32), expiry=Date.now()+60000;
  const client='qa-test', member={member_id:'fixturePremium',tier:'Premium',membership_status:'expired'};
  const link={id:client,subjectDigest:await subjectDigest(subject),expiresAt:expiry};
  const resolver={MEMBER_STATUS_RESOLVER_SECRET:'x'.repeat(40), MEMBER_STATUS_RESOLVER:{async fetch(req){
    assert.equal((await req.json()).line_user_id,subject);
    return Response.json({ok:true,data:{member_exists:true,member_id:member.member_id,profile:{...member,customer_360:{member}},
      entitlement_snapshot:{schema_version:'my_mmd_entitlement_resolver_v1',source_status:'verified',fail_closed:true,member_blocked:false,
      capability_state:{active:[],grace:['private_premium']},entitlements:[{capability:'private_premium',lifecycle:'grace'}]}}});
  }}};
  const env={QA_ENABLED:'true',QA_PROFILE_PREVIEW:'true',PRIVATE_HANDOFF_QA:'true',QA_LINE_SUBJECT:subject,PRIVATE_QA_VERIFIED_FIXTURE_CLIENT:client,
    QA_STORAGE:{async get(key){if(key==='session/'+id)return new Response(String(expiry));if(key==='private-qa/v1/customer-session/'+id)return Response.json(link);return null;}},
    QA_LINE_PROFILE:Object.assign(new QaLineProfile(),{env:{...resolver,QA_LINE_PROFILE_ENABLED:'true'}})};
  const read=path=>gateway.fetch(new Request(origin+path,{headers:{cookie:'__Host-mmd-qa='+id}}),env,{});
  t.mock.method(globalThis,'fetch',async url=>{assert.equal(new URL(url).hostname,'api.airtable.com');return Response.json({records:[{fields:{'QA Client':client,Active:true,Home:'Private'}}]});});
  const profile=await read('/member/api/liff/profile');
  assert.equal(profile.status,200);
  assert.deepEqual((await profile.json()).data,{tier:'Premium',membership_status:'grace',brand_audience:'sigil',actual_access:'checking'});
  for (const entry of ['/member/liff','/member/liff?next=%2Fmy-mmd%2F','/my-mmd/entry']) {
    const response=await read(entry);
    assert.equal(response.status,303);
    assert.equal(response.headers.get('Location'),'/my-mmd/home');
  }
  const home=await read('/my-mmd/home');
  assert.equal(home.status,200);assert.match(await home.text(),/<title>MY MMD<\/title>/);
  env.QA_LINE_PROFILE={async readHomeAudience(){return 'public';}};
  assert.equal((await read('/member/liff')).status,403);
  env.QA_LINE_PROFILE={async readHomeAudience(){return null;}};
  assert.equal((await read('/member/liff')).status,503);
  link.subjectDigest='invalid';
  assert.equal((await read('/member/liff')).status,403);
  assert.equal((await read('/member/api/liff/profile')).status,401);
});
