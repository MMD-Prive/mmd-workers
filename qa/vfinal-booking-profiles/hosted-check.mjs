import {setup} from './fixture.mjs';
import {service} from './mock-services.mjs';
import {model} from './hosted-bindings.mjs';
import {assets} from './qa-assets.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
const shared=service();
for(const lane of ['curated','sigil'])test(lane+' | hosted QA service and isolated grants',async()=>{
 const x=setup(lane);Object.assign(x.env,shared);
 const post=b=>({method:'POST',body:JSON.stringify(b)});
 const ctx={purpose:'profile_booking_deposit',booking:'booking-1',model_id:model};
 const grant='/api/member/app/private-teaser/grant';
 const consume='/api/member/app/private-preview/consume';
 const status=async(path,opts,code=200)=>{
  const r=await x.call(path,opts);assert.equal(r.status,code,path.split('?')[0]);return r;
 };
 const page=await status(lane==='curated'?'/my-mmd/booking':'/my-mmd/sigil/booking');
 assert.match(await page.text(),/data-qa="fixture"/);
 const profile=await (await status('/api/member/app/model-profile?model=nova-pv')).json();
 assert.equal(profile.items[0].has_private_media,true);
 const members='/api/member/app/profile-media?model_id='+model;
 assert.equal((await (await status(members)).json()).media.length,1);
 await status(members+'&media='+assets[0].media);
 await status(members+'&media='+assets[1].media,{},404);
 const denied=await (await status(grant,post({...ctx,kind:'private_pic',booking:'other'}))).json();
 assert.equal(denied.availability.eligible,false);
 for(const kind of ['private_pic','private_clip']){
  const data=await (await status(grant,post({...ctx,kind}))).json();
  assert.ok(data.grant?.viewer_url,kind);
  const t=new URL(data.grant.viewer_url,'https://test.invalid').hash.slice(3);
  const check=await (await status('/api/member/app/private-preview/status?t='+encodeURIComponent(t))).json();
  assert.equal(check.preview.kind,kind);
  await status(consume,post({t}));
  await status(consume,post({t}),410);
  if(kind==='private_clip')assert.equal((await (await status(grant,post({...ctx,kind}))).json()).availability.eligible,false);
 }
 x.env.VFINAL_QA_BOOKING_SERVICE_KEY=crypto.randomUUID();
 await status('/api/member/app/model-profile?model=nova-pv',{},503);
});
