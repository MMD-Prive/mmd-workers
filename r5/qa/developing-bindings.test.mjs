import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair, exportJWK, SignJWT} from 'jose';
import {fixture,root} from '../fixture.mjs';
import {developingBindings} from '../worker/developing-bindings.mjs';

const issuer = 'https://model-fixture.cloudflareaccess.com';
const audience = '1'.repeat(64);
const ownerEmail = 'reviewer@example.invalid';
const admin = '/qa/admin/verify-fold';

async function setup() {
  const f = await fixture('sigil',{approve:false});
  const env = f.env;
  delete env.VERIFY_FOLD_QA_ADMIN;
  delete env.VERIFY_FOLD_QA_ASSIGNED_REFS;
  delete env.VERIFY_FOLD_QA_IDENTITY;
  env.VERIFY_FOLD_QA_DIRECTORY = [{...f.identity,verified:true}];
  env.VERIFY_FOLD_OWNER_ACCESS = JSON.stringify({issuer,audience,ownerEmail});
  return f;
}

test('use only the full verified Developing assignment and existing QA model',async()=>{
  const {env,identity} = await setup();
  const configured = developingBindings(env);
  assert.deepEqual(configured.VERIFY_FOLD_QA_ASSIGNED_REFS,[identity.accountRef]);
  assert.deepEqual(await configured.VERIFY_FOLD_QA_IDENTITY.resolve(identity.accountRef),identity);
  assert.equal(await configured.VERIFY_FOLD_QA_IDENTITY.resolve(identity.accountRef.slice(0,32)),null);
  for (const change of [{verified:false},{modelId:'other'},{environment:'production'},{modelLabel:''},{modelRecordId:'x'},{accountRef:'bad'}]) {
    const bad = developingBindings({...env,VERIFY_FOLD_QA_DIRECTORY:[{...identity,verified:true,...change}]});
    assert.deepEqual(bad.VERIFY_FOLD_QA_ASSIGNED_REFS,[]);
  }
  const disabled = {...env,VERIFY_FOLD_DEVELOPING_ENABLED:'false'};
  assert.equal(developingBindings(disabled),disabled);
});

test('unavailable directory, ambiguous assignment, missing storage or different full reference never grant a job',async()=>{
  const f = await setup();
  const [assigned] = f.env.VERIFY_FOLD_QA_DIRECTORY;
  const other = {...assigned,accountRef:f.identity.accountRef.slice(0,32)+'c'.repeat(32)};
  for (const rows of [null,[],[assigned,other]]) {
    f.env.VERIFY_FOLD_QA_DIRECTORY=rows;
    assert.equal((await f.call('/v1/model/profile')).status,503);
  }
  f.env.VERIFY_FOLD_QA_DIRECTORY=[other];
  assert.equal((await f.call('/v1/model/profile')).status,403);
  f.env.VERIFY_FOLD_QA_DIRECTORY=[assigned];
  delete f.env.VERIFY_FOLD_DEVELOPING_QUEUE;
  assert.equal((await f.call('/v1/model/profile')).status,503);
  assert.deepEqual(f.counts,{public:0,private:0,tables:0});
});

test('Developing owner review, one approval and console transition with offline Access keys',async t=>{
  const f=await setup();
  const {privateKey,publicKey}=await generateKeyPair('RS256');
  const key={...await exportJWK(publicKey),kid:'offline',alg:'RS256'};
  const localFetch=globalThis.fetch;
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    if(String(url)===issuer+'/cdn-cgi/access/certs') return Response.json({keys:[key]});
    return localFetch(url,opts);
  });
  const headers=async (claims={})=>({
    'Cf-Access-Jwt-Assertion':await new SignJWT({iss:issuer,aud:[audience],email:ownerEmail,
      type:'app',sub:'fixture-owner',exp:Math.floor(Date.now()/1000)+100,...claims})
      .setProtectedHeader({alg:'RS256',kid:'offline'}).setIssuedAt().sign(privateKey)
  });
  for(let i=0;i<2;i++){
    const pending = await f.call('/v1/model/profile');
    assert.equal(pending.status,403);
    assert.equal((await pending.json()).queued,true);
  }
  assert.equal((await f.call(admin)).status,403);
  for (const bad of [{aud:['other']},{email:'other@example.invalid'},{type:'org'},{exp:1}]) {
    assert.equal((await f.call(admin,{headers:await headers(bad)})).status,403);
  }
  const access=await headers();
  const post=(op,body)=>f.call(admin+'/'+op,{method:'POST',headers:access,body:JSON.stringify(body)});
  const reference=f.identity.accountRef.slice(0,32);
  assert.equal((await f.call(admin,{headers:access})).status,200);
  assert.deepEqual((await (await post('pending',{offset:0})).json()).items,[reference]);
  const review=await (await post('lookup',{reference})).json();
  assert.equal(review.modelLabel,f.identity.modelLabel);
  const action={reference,reviewId:review.reviewId};
  assert.equal((await post('approve',action)).status,200);
  assert.equal((await post('approve',action)).status,409);
  assert.deepEqual((await (await post('pending',{offset:0})).json()).items,[]);
  assert.equal((await f.call(root)).status,200);
});
