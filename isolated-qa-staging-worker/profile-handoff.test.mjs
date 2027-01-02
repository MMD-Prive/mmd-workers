import test from 'node:test';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {register} from 'node:module';
import {subjectDigest} from './private-handoff/customer-identity.mjs';

register('./staging-entry-test-loader.mjs',import.meta.url);
const {QaLineProfile}=await import('../member-pages-worker/src/model-console-live-entrypoint.js');
const {ApprovedQaProfile}=await import('../auth-worker/src/qa-approved-profile-entry.mjs');
const {default:gateway}=await import('qa-source:/entry3250.mjs');
test('a staging fixture cannot assert Premium grace outside the approved Reader link',async t=>{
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
    QA_LINE_PROFILE:Object.assign(new QaLineProfile(),{env:{...resolver,QA_LINE_PROFILE_ENABLED:'true',QA_APPROVED_PROFILE:{readPremiumGrace:async()=>'outside-approved-link'}}})};
  const read=path=>gateway.fetch(new Request(origin+path,{headers:{cookie:'__Host-mmd-qa='+id}}),env,{});
  t.mock.method(globalThis,'fetch',async url=>{assert.equal(new URL(url).hostname,'api.airtable.com');return Response.json({records:[{fields:{'QA Client':client,Active:true,Home:'Private'}}]});});
  const profile=await read('/member/api/liff/profile');
  assert.equal(profile.status,503);
  assert.equal((await profile.json()).state,'checking');
  for (const entry of ['/member/liff','/member/liff?next=%2Fmy-mmd%2F','/my-mmd/entry']) {
    assert.equal((await read(entry)).status,503);
  }
  env.QA_LINE_PROFILE={async readHomeAudience(){return 'public';}};
  assert.equal((await read('/member/liff')).status,403);
  env.QA_LINE_PROFILE={async readHomeAudience(){return null;}};
  assert.equal((await read('/member/liff')).status,503);
  link.subjectDigest='invalid';
  assert.equal((await read('/member/liff')).status,403);
  assert.equal((await read('/member/api/liff/profile')).status,401);
});

for (const state of ['active','grace']) test('switching from Curated waits for LINE and enters verified Premium '+state+' Home', async t => {
  const origin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
  const target = '/member/liff?intent=status&return_to=%2Fmy-mmd%2Fentry';
  const primary = 'U' + 'a'.repeat(32), hirightFixture = 'U' + 'b'.repeat(32);
  const oldSession = crypto.randomUUID(), expiresAt = Date.now() + 60000;
  const objects = new Map([
    ['session/' + oldSession, String(expiresAt)],
    ['private-qa/v1/customer-session/' + oldSession, JSON.stringify({
      id:'curated-test', subjectDigest:await subjectDigest(primary), expiresAt,
    })],
  ]);
  const member = {member_id:'testPremium',tier:'Premium',membership_status:'expired'};
  const recordSubject = 'U' + 'c'.repeat(32);
  const approvedReader = Object.assign(new ApprovedQaProfile(), {env:{
    QA_REAL_MEMBER_LINK:JSON.stringify({qaSubject:hirightFixture,recordSubject,memberId:member.member_id}),
    AIRTABLE_BASE_ID:'test-base',AIRTABLE_API_KEY:'fixture-only',AIRTABLE_TABLE_MEMBERS:'Members',
    AIRTABLE_MEMBERS_LINE_USER_ID_FIELD:'line_id',
  }});
  const rpcEnv = {
    QA_LINE_PROFILE_ENABLED:'true', QA_APPROVED_PROFILE:approvedReader,
    MEMBER_STATUS_RESOLVER_SECRET:'x'.repeat(40),
    MEMBER_STATUS_RESOLVER:{async fetch(request) {
      assert.equal((await request.json()).line_user_id,primary,'Approved identity must use the real Reader');
      return Response.json({ok:true,data:{member_exists:false}});
    }},
  };
  const memberRecordId='recMemberApproved01', entitlementId='recEntitlement00123';
  const memberRow={id:memberRecordId,fields:{...member,line_id:recordSubject,'Verification Status':'verified',
    'MMD — Member Entitlements':[entitlementId]}};
  const graceRow={id:entitlementId,fields:{member:[memberRecordId],capability:'private_premium',
    expire_at:new Date(Date.now()-86400000).toISOString(),grace_until:new Date(Date.now()+86400000).toISOString()}};
  const activeRow={id:entitlementId,fields:{member:[memberRecordId],capability:'private_premium',
    start_at:new Date(Date.now()-86400000).toISOString(),expire_at:new Date(Date.now()+90*86400000).toISOString()}};
  const current=state==='active'?activeRow:graceRow;
  let memberResult={records:[memberRow]}, entitlements=[current], entitlementReads=0;
  const env = {QA_ENABLED:'true',QA_PROFILE_PREVIEW:'true',PRIVATE_HANDOFF_QA:'true',
    QA_LINE_SUBJECT:primary,PRIVATE_QA_VERIFIED_FIXTURE_CLIENT:'curated-test',
    PRIVATE_QA_CLIENT_BY_SUBJECT:{[hirightFixture]:'private-test'},
    QA_LINE_CHANNEL_ID:'1234',QA_LIFF_ID:'1234-test',QA_AUTH:{},QA_AUTH_RESOLVER_SECRET:'x'.repeat(40),
    QA_LINE_PROFILE:Object.assign(new QaLineProfile(),{env:rpcEnv}),
    QA_STORAGE:{async get(k){return objects.has(k)?new Response(objects.get(k)):null;},
      async put(k,v){objects.set(k,v);}},
  };
  t.mock.method(globalThis,'fetch',async (input,init) => {
    const url = new URL(input);
    if (url.hostname === 'api.line.me') {
      if (init.body.get('id_token') !== 'selected-private-fixture') return Response.json({}, {status:403});
      return Response.json({aud:'1234',sub:hirightFixture,exp:Date.now()/1000+300});
    }
    assert.equal(url.hostname,'api.airtable.com');
    if (url.pathname.startsWith('/v0/test-base/')) {
      assert.equal(init?.method ?? 'GET','GET');
      const table=decodeURIComponent(url.pathname.slice('/v0/test-base/'.length));
      if (table==='Members') {
        assert.equal(url.searchParams.get('maxRecords'),'2');
        assert.equal(url.searchParams.get('filterByFormula'),`{line_id}='${recordSubject}'`);
        return Response.json(memberResult);
      }
      if (table==='Members/'+memberRecordId) return Response.json(memberRow);
      assert.equal(table,'MMD — Member Entitlements');
      assert.ok(url.searchParams.get('filterByFormula').includes(entitlementId));
      entitlementReads++;
      return Response.json({records:entitlements});
    }
    const isPrivate = url.searchParams.get('filterByFormula').includes('private-test');
    return Response.json({records:[{fields:{'QA Client':isPrivate?'private-test':'curated-test',
      Active:true,Home:isPrivate?'Private':'Curated'}}]});
  });

  let cookie = '__Host-mmd-qa=' + oldSession;
  const request = async (path,init={}) => {
    const response = await gateway.fetch(new Request(origin+path,{
      ...init,headers:{...init.headers,cookie,Origin:origin},
    }),env,{});
    if (response.headers.has('set-cookie')) cookie=response.headers.get('set-cookie').split(';')[0];
    return response;
  };
  assert.equal((await request('/member/liff')).headers.get('location'),'/my-mmd/home');
  assert.deepEqual(await (await request('/qa/next-lv/home-access')).json(),{audience:'public'});
  const storage = new Map(), navigations = [], starts = [];
  let loggedIn = true, selectedToken = 'old-fixture', logins = 0;
  const sdk = {init:async()=>{},isInClient:()=>false,isLoggedIn:()=>loggedIn,
    logout(){loggedIn=false;},login(){assert.equal(loggedIn,false);logins++;},getIDToken:()=>selectedToken};
  async function visit(path,retry=false) {
    const res = await request(path);
    assert.equal(res.status,200);
    const html = await res.text();
    const script = html.match(/<script nonce="[^"]+">(const config = [\s\S]*?)<\/script>/)[1];
    const ctx = vm.createContext({crypto,URL,AbortController,setTimeout,clearTimeout,console:{info(){}},
      window:{liff:sdk,location:{href:origin+path,origin,replace:p=>navigations.push(p)},
        sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
        addEventListener(){}},
      document:{getElementById:()=>({addEventListener(){}})},
      fetch:async (p,init)=>{assert.equal(p,'/member/api/liff/start'); starts.push(p);return request(p,init);},
    });
    vm.runInContext(script,ctx);
    await vm.runInContext(retry?'verify({retryRequested:true})':'verify()',ctx);
  }
  const nested = '/member/liff?' + new URLSearchParams({'liff.state':'/?intent=status&return_to=%2Fmy-mmd%2Fentry'});
  await visit(nested);
  await visit(target);
  assert.equal(logins,0);
  assert.equal(starts.length,0);
  assert.deepEqual(navigations,[]);
  await visit(target,true);
  assert.equal(logins,1);
  await visit(target+'&error=access_denied&state=fixture');
  await visit(target);
  assert.equal(starts.length,0);
  assert.deepEqual(navigations,[]);
  await visit(target,true);
  // The SDK can strip the OAuth query before the return page renders.
  loggedIn=true; selectedToken='invalid-fixture';
  await visit(target);
  assert.equal(starts.length,1);
  assert.deepEqual(navigations,[]);
  assert.deepEqual(await (await request('/qa/next-lv/home-access')).json(),{audience:'public'});
  await visit(target,true);
  loggedIn=true; selectedToken='selected-private-fixture';
  await visit(target);
  assert.equal(starts.length,2);
  assert.deepEqual(navigations,['/my-mmd/entry']);
  assert.notEqual(cookie,'__Host-mmd-qa='+oldSession);
  const response=await request('/member/api/liff/profile');
  assert.equal(response.status,200);
  const profile=await response.json();
  assert.deepEqual(profile.data,{tier:'Premium',membership_status:state,brand_audience:'sigil',actual_access:'checking'});
  const redirect=await request(navigations[0]);
  assert.equal(redirect.status,303);
  assert.equal(redirect.headers.get('location'),'/my-mmd/home');
  assert.equal((await request('/my-mmd/home')).status,200);
  assert.deepEqual(await (await request('/qa/next-lv/home-access')).json(),{audience:'sigil'});

  const denied = async () => {
    assert.equal((await request('/member/api/liff/profile')).status,503);
    assert.equal((await request('/my-mmd/entry')).status,503);
  };
  const successfulReads=entitlementReads;
  for (const incomplete of [
    {records:[]}, {records:[memberRow,memberRow]}, {records:[memberRow],offset:'another-page'},
    {records:[{...memberRow,fields:{...memberRow.fields,member_id:'unapproved'}}]},
  ]) {
    memberResult=incomplete;
    await denied();
  }
  assert.equal(entitlementReads,successfulReads);
  memberResult={records:[memberRow]};
  if (state==='active') {
    entitlements=[{...activeRow,fields:{...activeRow.fields,expire_at:new Date(Date.now()+86400000).toISOString()}}];
    assert.deepEqual((await (await request('/member/api/liff/profile')).json()).data,profile.data);
    for (const fields of [
      {member:['recUnrelated00001']},{capability:'private_standard'},{access_status:'revoked'},
      {start_at:new Date(Date.now()+86400000).toISOString()},{expire_at:'',access_status:'active'},
    ]) {
      entitlements=[{...activeRow,fields:{...activeRow.fields,...fields}}];
      await denied();
    }
    entitlements=[activeRow];
    for (const fields of [{'Verification Status':'pending'}, {line_id:primary}]) {
      memberResult={records:[{...memberRow,fields:{...memberRow.fields,...fields}}]};
      await denied();
    }
    memberResult={records:[memberRow]};
    const duplicateId='recEntitlement00124';
    memberRow.fields['MMD — Member Entitlements'].push(duplicateId);
    entitlements=[activeRow,{...activeRow,id:duplicateId}];
    await denied();
    memberRow.fields['MMD — Member Entitlements'].pop();
  }
  for (const fields of [
    {member:['recUnrelated00001']},{capability:'private_standard'},
    // Contradictory dates: this expiry is later than the explicit end of grace.
    {expire_at:new Date(Date.now()+90*86400000).toISOString()}, {access_status:'revoked'},
    {grace_until:new Date(Date.now()-3600000).toISOString()},
  ]) {
    entitlements=[{...graceRow,fields:{...graceRow.fields,...fields}}];
    await denied();
  }
  entitlements=[];
  await denied();
});

test('only exact Premium states can select PRIVATE and the staging flag is required', async () => {
  const subject='U'+'b'.repeat(32);
  let result='premium-active';
  const rpc=Object.assign(new QaLineProfile(),{env:{QA_APPROVED_PROFILE:{readPremiumGrace:async()=>result}}});
  assert.equal(await rpc.readHomeAudience(subject),null);
  assert.equal(await rpc.readPremiumGrace(subject),null);
  rpc.env.QA_LINE_PROFILE_ENABLED='true';
  for (result of [null,undefined,'active','premium-expired','premium-active-extra','standard-active',{tier:'Premium'}]) {
    assert.equal(await rpc.readHomeAudience(subject),null);
    assert.equal(await rpc.readPremiumGrace(subject),null);
  }
});

// The source cases above verify the independent registry Reader (active & grace).
// The recorded gateway uses a receipt-only projection for ordinary Home requests.
import {browser, stagingBindings, homePath} from './staging-browser-fixture.mjs';
test('recorded staging: LINE bootstrap, verified Home, switch and incomplete receipt isolation', async t => {
  const {default: recorded} = await import('./dist/entry3250.mjs');
  const users = ['U'+'a'.repeat(32), 'U'+'b'.repeat(32)];
  const env = {
    ...stagingBindings(), QA_ENABLED:'true', QA_PROFILE_PREVIEW:'true',
    MY_MMD_QA_MEMBER_SESSION:'true', PRIVATE_HANDOFF_QA:'true',
    QA_LINE_SUBJECT:users[0], QA_LIFF_ID:'12345-qa', QA_LINE_CHANNEL_ID:'12345',
    QA_AUTH_RESOLVER_SECRET:'fixture'.repeat(5), QA_AUTH:{},
    PRIVATE_QA_CLIENT_BY_SUBJECT:{[users[0]]:'qa-private-line-fixture',[users[1]]:'qa-private-line-second-fixture'},
  };
  t.mock.method(globalThis,'fetch',async (input,init)=>{
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.href==='https://api.line.me/oauth2/v2.1/verify') {
      const subject=users[Number(init.body.get('id_token'))];
      return Response.json({aud:'12345',sub:subject,exp:Math.floor(Date.now()/1000)+900});
    }
    assert.equal(url.hostname,'api.airtable.com');
    const client=['qa-private-line-fixture','qa-private-line-second-fixture'].find(id=>url.searchParams.get('filterByFormula')==='{QA Client}='+JSON.stringify(id));
    assert.ok(client);
    return Response.json({records:[{fields:{'QA Client':client,Active:true,Home:client==='qa-private-line-second-fixture'?'Private':'Curated'}}]});
  });
  const tab=browser(recorded,env);
  const profile='/member/api/liff/profile';
  const start='/member/api/liff/start';
  const post=id_token=>({method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id_token})});
  assert.equal((await tab.send(start,post('0'))).status,401);
  await tab.start('0');
  const home=await tab.send('/my-mmd/home');
  assert.equal(home.status,303);
  assert.equal(new URL(home.headers.get('location')).pathname,homePath);
  assert.equal((await tab.send(homePath)).status,200);
  const old=tab.cookie();
  assert.equal((await tab.send(start,post('1'))).status,200);
  assert.notEqual(tab.cookie(),old);
  assert.equal((await tab.send(profile,{headers:{Cookie:old}})).status,401);
  const pending=await tab.send(profile);
  assert.equal(pending.status,503);
  assert.deepEqual(await pending.json(),{ok:false,state:'checking'});
  assert.equal((await tab.send('/my-mmd/entry')).status,503);
});
