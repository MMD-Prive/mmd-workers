import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readLinkedMembership,composeLinkedRenewal} from './compose-linked-renewal.mjs';

const member={ok:true,simulation:true,tier:'Premium',state:'expired',expiresAt:'2026-12-02',
  offer:{amount_thb:2500,membership_years:1,renewal_starts_at:'2026-12-21'}};
const read=(value,mode='status')=>readLinkedMembership(async()=>Response.json(value),'test',mode);

test('reopening status verifies the same LINE account afresh without creating or granting',async()=>{
  let calls=0;
  const api=async (url,init)=>{
    calls++;
    assert.equal(url,'/qa/renewal/current');
    assert.equal(init.credentials,'same-origin');
    assert.equal(init.cache,'no-store');
    assert.equal(init.redirect,'error');
    assert.equal(init.headers['X-Kenji-View'],'rc22');
    assert.deepEqual(JSON.parse(init.body),{id_token:'test'+calls});
    return Response.json(member);
  };
  for(const token of ['test1','test2']) assert.deepEqual((await readLinkedMembership(api,token,'status')).data,
    {level:'premium',status:'expired',expiresAt:'2026-12-02',levelVerified:true});
  assert.equal(calls,2);
});
test('renew22 only quotes the verified renewal with checkout off',async()=>{
  const r=await read(member,'renew');
  assert.equal(r.package_code,'premium');
  assert.equal(r.status,'ready');
  assert.equal(r.payment_available,false);
  assert.equal(r.renewal_starts_at,member.offer.renewal_starts_at);
  assert.equal((await read({...member,offer:null},'renew')).status,'review_required');
});
test('never infer an active QA grant from an unlinked, malformed, or denied member',async()=>{
  for(const data of [{ok:true,state:'not_linked'},{...member,simulation:false},{...member,tier:'Standard'},
     {...member,state:'blocked'},{...member,expiresAt:'2026-02-30'}])assert.equal((await read(data)).error,503);
  for(const status of [401,403,503])assert.equal((await readLinkedMembership(async()=>new Response(null,{status}),'test','status')).error,status===401?401:503);
  assert.equal((await readLinkedMembership(()=>assert.fail(),null,'status')).error,401);
});
test('preserve standard QA route only on explicit server selection',async()=>{
  assert.equal(await read({ok:true,simulation:true,route:'standard-qa'}),null);
});
test('reject baseline drift',()=>assert.throws(()=>composeLinkedRenewal({})));
