import {setup,synthetic} from './fixture.mjs';
import {RELEASE,QA,STATIC,forwardQA} from './shared.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
const profile='/api/member/app/model-profile?model=nova-pv';
const grant='/api/member/app/private-teaser/grant';
const post=body=>({method:'POST',body:JSON.stringify(body)});
const start=token=>({method:'POST',body:new URLSearchParams({id_token:token}).toString(),headers:{origin:'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev','content-type':'application/x-www-form-urlencoded'}});
for (const lane of ['curated','sigil']) {
 const [valid,other]=lane==='sigil'?['/my-mmd/sigil/booking','/my-mmd/booking']:['/my-mmd/booking','/my-mmd/sigil/booking'];
 test(lane+' | verified QA account, alternate and unknown identity',async()=>{
  const {call,AUTH}=setup(lane);
  assert.equal((await call('/member/api/liff/start',start('qa-sample'))).status,200);
  assert.equal((await call('/member/api/liff/start',start('unknown'))).status,401);
  if(lane==='sigil')AUTH.env.PRIVATE_QA_CLIENT_BY_SUBJECT={};
  else AUTH.env.QA_LINE_PROFILE.readHomeAudience=async()=>null;
  assert.equal((await call('/member/api/liff/start',start('qa-sample'))).status,401);
  assert.equal((await call(valid)).status,403);
 });
 test(lane+' | exact destination, no lane override, release mismatch',async()=>{
  const {call,identity,gateway}=setup(lane);
  assert.equal((await call(valid)).status,200);assert.equal((await call(other)).status,403);
  assert.equal((await call(valid+'?world=sigil')).status,400);
  assert.equal((await call(valid,post({}))).status,405);
  assert.equal((await call(valid,{headers:{cookie:''}})).status,401);
  assert.equal((await call(valid,{headers:{cookie:synthetic+'; '+synthetic}})).status,401);
  assert.equal(forwardQA(new Request('https://www.mmdbkk.com'+valid),gateway),null);
  assert.equal((await call('/my-mmd/home')).headers.get('location'),'/my-mmd/');
  assert.equal((await call('/my-mmd/')).headers.get('location'),'/my-mmd/_vfinal/'+RELEASE+'/_home');
  gateway.MY_MMD_VFINAL_PREVIEW_RELEASE='other';assert.equal((await call(valid)).status,503);
  gateway.MY_MMD_VFINAL_PREVIEW_RELEASE=RELEASE;identity.expires_at=0;assert.equal((await call(profile)).status,401);
 });
 test(lane+' | registry, missing service, inactive, closed direct media',async()=>{
  const {call,env,identity,member,model}=setup(lane);
  const list='/api/member/app/profile-media?model_id='+model;
  const r=await call(profile);assert.equal(r.status,200);assert.equal((await r.json()).items.length,1);
  assert.equal((await call(profile+'&model=bad')).status,400);
  assert.equal((await call(profile.replace('nova-pv','denied'))).status,404);
  assert.equal((await (await call(list)).json()).media.length,1);
  const direct=list+'&media='+member.fields.media_id;
  assert.equal((await call(direct)).status,200);
  member.fields.profile_audience_fixture='deposit_only';assert.equal((await call(direct)).status,404);
  identity.read_grace_only=true;assert.equal((await call(list)).status,403);
  identity.read_grace_only=false;
  env.VFINAL_QA_BOOKING=null;assert.equal((await call(profile)).status,503);
  identity.member_profile.status='revoked';identity.member_profile.membership_status='revoked';assert.equal((await call(valid)).status,403);
 });
 for(const kind of ['private_pic','private_clip'])test(lane+' | '+kind+' verified deposit, same model, consent, one use',async()=>{
  const x=setup(lane,kind);
  const body={purpose:'profile_booking_deposit',booking:'booking-1',model_id:x.model,kind};
  const issue=()=>x.call(grant,post(body));
  const denied=async()=>{const r=await issue();assert.equal((await r.json()).availability?.eligible,false);assert.equal(x.issued(),0)};
  assert.equal((await x.call(grant,{...post(body),headers:{origin:'https://www.mmdbkk.com'}})).status,403);
  x.env.VFINAL_QA_DEPOSIT_MEDIA='false';assert.equal((await issue()).status,423);x.env.VFINAL_QA_DEPOSIT_MEDIA='true';
  x.payment.fields['Verification Status']='pending_review';await denied();x.payment.fields['Verification Status']='verified';
  x.session.fields['Canonical Model']=['recWrong'];await denied();x.session.fields['Canonical Model']=[x.model];
  x.f.profileGate='Verified deposit + Per approval';await denied();x.f.profileGate='None';
  x.f.asset.fields.profile_audience_fixture='members_only';await denied();x.f.asset.fields.profile_audience_fixture='deposit_only';
  const r=await issue();const payload=await r.json();assert.equal(r.status,200);assert.equal(x.issued(),1);
  assert.equal(payload.grant.duration_sec,kind==='private_pic'?3:null);
  const t=new URL(payload.grant.viewer_url,QA).hash.slice(3);
  const consume=async()=>(await x.call('/api/member/app/private-preview/consume',post({t}))).status;
  assert.equal(await consume(),200);assert.equal(await consume(),410);
  if(kind==='private_clip'){assert.equal((await (await issue()).json()).availability.eligible,false);assert.equal(x.issued(),1)}
 });
}
test('SĪGIL checking never implies booking or media access',async()=>{
 const x=setup('sigil');x.env.fixtureAccess='checking';
 for(const p of ['/my-mmd/sigil/booking',profile,'/api/member/app/profile-media?model_id='+x.model]){
  assert.equal((await x.call(p)).status,403);
 }
 assert.equal(x.acts.length,0);
});
test('unbound QA services and no production fallback',async()=>{
 const x=setup();delete x.env.VFINAL_QA_CONSOLE;
 assert.equal((await x.call('/api/member/app/profile-media?model_id='+x.model)).status,503);
 delete x.gateway.VFINAL_QA_NATIVE;
 assert.equal((await x.call('/my-mmd/booking')).status,503);
});
for(const lane of ['curated','sigil'])test(lane+' | member search and Model Console recheck before media or grant',async()=>{
 const x=setup(lane);
 const c=x.inventory.controls;
 const result=await x.call(profile);
 const row=(await result.json()).items[0];
 assert.equal(row.public_profile.folder_display_name,'NOVA PV');
 assert.equal(row.public_profile.customer_lane,lane==='sigil'?'gay':'straight');
 assert.equal(row.public_profile.province,'กรุงเทพฯ');
 assert.equal(row.public_profile.nationality,'ไทย');
 assert.deepEqual(row.public_profile.work_capabilities,['pn','vip']);
 assert.equal(row.has_private_media,true);
 assert.equal(row.scope,lane==='sigil'?'private':'public');
 assert.deepEqual(c.actions,['search']);
 c.hide=true;
 assert.equal((await x.call(profile)).status,404);
 assert.equal((await x.call('/api/member/app/profile-media?model_id='+x.model)).status,404);
 assert.equal((await x.call(grant,post({purpose:'profile_booking_deposit',booking:'booking-1',model_id:x.model,kind:'private_pic'}))).status,404);
 assert.equal(x.issued(),0);
 c.hide=false;c.verified=false;
 assert.equal((await x.call(profile)).status,404);
 c.verified=true;c.entitled=false;
 assert.equal((await x.call(profile)).status,lane==='sigil'?404:200);
 assert.equal(c.denied,0);
});

import {readiness,assertSource} from './preflight.mjs';
import {readFileSync} from 'node:fs';
test('only the pinned staging adapters can be used; missing bindings block promotion',()=>{
 const pin=JSON.parse(readFileSync(new URL('./staging-lock.json',import.meta.url)));
 const active=Object.fromEntries(Object.entries(pin.versions).map(([k,version_id])=>[k,[{version_id,percentage:100}]]));
 assert.equal(readiness({active,release:RELEASE,memberBindings:[]}).length,9);
 const worker=Object.keys(active)[0];
 active[worker][0].percentage=50;
 const errors=readiness({active,release:'stale',memberBindings:[{name:'VFINAL_QA_MEDIA',type:'r2_bucket',bucket_name:'production-model-media'}]});
 assert.ok(['release',worker,'VFINAL_QA_MEDIA'].every(k=>errors.includes(k)));
 assert.throws(()=>assertSource('qa-native-entry.mjs','stale'));
});
