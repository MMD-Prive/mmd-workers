import test from 'node:test';
import vm from 'node:vm';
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

test('switching from a live Curated session waits for LINE and enters the verified Premium grace Home', async t => {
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
  const rpcEnv = {
    QA_LINE_PROFILE_ENABLED:'true', MEMBER_STATUS_RESOLVER_SECRET:'x'.repeat(40),
    MEMBER_STATUS_RESOLVER:{async fetch(request) {
      const {line_user_id} = await request.json();
      if (line_user_id === primary) return Response.json({ok:true,data:{member_exists:false}});
      assert.equal(line_user_id,hirightFixture);
      return Response.json({ok:true,data:{member_exists:true,member_id:member.member_id,
        profile:{...member,customer_360:{member}},entitlement_snapshot:{
          schema_version:'my_mmd_entitlement_resolver_v1',source_status:'verified',fail_closed:true,
          member_blocked:false,capability_state:{active:[],grace:['private_premium']},
          entitlements:[{capability:'private_premium',lifecycle:'grace'}],
        }}});
    }},
  };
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
  const profile=await (await request('/member/api/liff/profile')).json();
  assert.deepEqual(profile.data,{tier:'Premium',membership_status:'grace',brand_audience:'sigil',actual_access:'checking'});
  const redirect=await request(navigations[0]);
  assert.equal(redirect.status,303);
  assert.equal(redirect.headers.get('location'),'/my-mmd/home');
  assert.equal((await request('/my-mmd/home')).status,200);
  assert.deepEqual(await (await request('/qa/next-lv/home-access')).json(),{audience:'sigil'});
});
