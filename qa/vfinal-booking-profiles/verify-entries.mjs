// Test only the adapted sections of the staging gateway and native entry. No live services.
import {setup,stage,synthetic} from './fixture.mjs';
import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
const from=file=>fs.readFileSync('generated/'+file,'utf8');
fs.writeFileSync('generated/test-gate.mjs',from('front-gate-index.js')+
  "\nimport {routeProductionNextLv} from '../local-api.mjs';export default front_gate_index_default;\n");
const entry=from('qa-native-entry.mjs')
  .replace("import native from './model-console-live-entrypoint.js';","let mock;export const stub=f=>{mock=f};const native={fetch:(req,env)=>mock(req,env)};")
  .replace("export * from './model-console-live-entrypoint.js';",'')
  .replace('./member-preview.mjs','../local-api.mjs');
assert(!entry.includes('model-console-live-entrypoint'));
fs.writeFileSync('generated/test-native.mjs',entry);
const gate=(await import('./generated/test-gate.mjs')).default;
const {VFinalNativeQa,stub}=await import('./generated/test-native.mjs');
for(const lane of ['curated','sigil'])test(lane+' | gateway and QA entry, isolated resolver and profile, booking and return',async()=>{
 const x=setup(lane);const sig=lane==='sigil';
 const worker=new VFinalNativeQa();
 const calls=[];
 worker.env={...x.env,MEMBER_STATUS_RESOLVER_SECRET:crypto.randomUUID(),MEMBER_STATUS_RESOLVER:{fetch:async req=>{
   const d=await req.json();
   assert.ok(d.line_user_id===(sig?x.identity.line_user_id:'__CURATED_SUBJECT__'));
   calls.push(d.purpose);
   return new Response(null,{status:200});
 }}};
 x.gateway.VFINAL_QA_NATIVE=worker;
 stub(async (r,env)=>{
  assert.ok(env.LIFF_IDENTITY_KV===x.env.VFINAL_QA_SESSIONS);
  assert.ok(!env.AIRTABLE_API_KEY&&!env.AIRTABLE_HTTP);
  const profile=new URL(r.url).pathname.endsWith('profile');
  const route=profile?'member-profile/read':'member-status/resolve';
  const purpose=profile?'liff_member_profile_read':'liff_identity_resolution';
  const check=await env.MEMBER_STATUS_RESOLVER.fetch(new Request('https://mmd-auth-worker.internal/__internal/'+route,{method:'POST',body:JSON.stringify({line_user_id:x.identity.line_user_id,purpose})}));
  if(!check.ok)return check;
  return Response.json({ok:true,data:{status:'active',brand_audience:sig?'sigil':'public',authority:'canonical_member_account_v1',access:'granted'}});
 });
 const probe=p=>gate.fetch(new Request(stage+p,{headers:{cookie:synthetic}}),x.gateway);
 for (const p of ['/api/member/app/dashboard','/api/member/app/membership','/member/api/liff/profile'])assert.equal((await probe(p)).status,200);
 assert.deepEqual(calls,['liff_identity_resolution','liff_identity_resolution','liff_member_profile_read']);
 const book='/my-mmd/booking',privateBook='/my-mmd/sigil/booking';
 assert.equal((await probe(sig?privateBook:book)).status,200);
 assert.equal((await probe(sig?book:privateBook)).status,403);
 assert.equal((await probe('/api/member/app/model-profile?model=nova-pv')).status,200);
 assert.equal((await probe('/my-mmd/home')).headers.get('location'),'/my-mmd/');
 x.AUTH.env.QA_ENABLED='false';
 assert.equal((await probe('/member/api/liff/profile')).status,403);
 assert.equal((await probe(sig?privateBook:book)).status,403);
});
