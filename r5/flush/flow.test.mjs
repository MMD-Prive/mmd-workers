import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lab,sampleViewer} from './lab.mjs';
import {memberPage} from './member-page.mjs';
import {path} from '../profile/mock.mjs';
import {readFileSync} from 'node:fs';
const locked=JSON.parse(readFileSync(new URL('../r5-lock.json',import.meta.url)));
const photoHash=async res=>createHash('sha256').update(new Uint8Array(await res.arrayBuffer())).digest('hex');
async function activate(a,slot=a.current){
 assert.equal(a.approve(a.owner,slot),200);
 assert.equal(await a.release(a.owner,slot),200);
}
const route=(a,s)=>memberPage(a,'reader',new Request('https://local.invalid/my-mmd/home?'+s));
async function expectVisible(a,visible,role='dash',target=a.id){
 const items=await a.list();
 assert.equal(items.filter(i=>i.id===target).length,Number(visible));
 const p=await a.profile('reader',target);
 const page=await route(a,'view=profile&model='+target);
 const image=await route(a,'view=discovery&new_model_photo='+target);
 assert.equal(!!p,visible);
 assert.equal(page.status,visible?200:404);
 assert.equal(image.status,visible?200:404);
 assert.match(image.headers.get('cache-control'),/no-store/);
 if(visible){
   assert.deepEqual(Object.keys(p).sort(),['id','name']);
   const html=await page.text();
   assert.equal((html.match(/new_model_photo=/g)||[]).length,1);
   assert.doesNotMatch(html,/customer_discovery_policy_json|private-model-media|earnedTotal|memberRef/);
   assert.equal(await photoHash(image),locked.r5['tart-'+role+'-'+a.side+'-r5.png']);
 }else{
   assert.equal((await image.arrayBuffer()).byteLength,0);
   assert.equal((await page.text()).length,0);
 }
}
const groups=[['first','member',20,0],['returning','member',50,1],['premium','premium',50,1],['vip','vip',120,1],['blackcard','blackcard',undefined,1]];
for(const side of ['public','sigil']){
 test(side+' · Owner approval and release are separate, replacement does not republish or reorder',async()=>{
   const a=await lab(side);
   await expectVisible(a,false);
   assert.equal(a.approve({role:'owner',environment:'developing'}),403);
   assert.equal(await a.release(a.owner),409);
   assert.equal(a.approve(a.owner),200);await expectVisible(a,false);
   assert.equal(await a.release({role:'viewer'}),403);
   assert.equal(await a.release(a.owner),200);
   await expectVisible(a,true);
   const original=await a.receipt();
   await activate(a,a.slots.get(side==='public'?'extreme':'standard'));
   const order=(await a.list()).map(x=>x.id);
   assert.equal(order.length,2);
   const response=await a.save('demo_opening',['premium','vip']);
   assert.equal(response.status,303);
   assert.match(await (await a.f.call(path)).text(),/value="demo_opening" checked/);
   await expectVisible(a,true,'opening');
   assert.deepEqual(await a.receipt(),original);
   assert.deepEqual((await a.list()).map(x=>x.id),order);
   assert.equal((await a.save('demo_ask',['first'],0)).status,409);
   assert.equal(await a.release(a.owner),200);
   assert.equal((await a.receipt()).first_visible_at,original.first_visible_at);
   assert.equal((await a.save('demo_dash',['premium'])).status,303);
   await expectVisible(a,true);
 });
 test(side+' · existing matching policy is no longer hidden; existing member/contact blocks always win',async()=>{
   const a=await lab(side); await activate(a);
   const f=a.record.fields,base=JSON.parse(f.customer_discovery_policy_json);
   const restrict=extra=>{f.customer_discovery_policy_json=JSON.stringify({...base,...extra})};
   restrict({customer_tiers:['premium'],minimum_earned_points:50});
   await expectVisible(a,true);
   restrict({minimum_earned_points:51});await expectVisible(a,false);
   restrict({customer_tiers:['elite']});await expectVisible(a,false);
   restrict({blocked_member_refs:[a.member.memberRef]});await expectVisible(a,false);
   const ref='f'.repeat(64);
   restrict({blocked_contacts:[{kind:'phone',ref}]});a.member.contactRefs.phone=[ref];
   await expectVisible(a,false);delete a.member.contactRefs.phone;await expectVisible(a,false);
   for (const bad of ['{}','{',JSON.stringify({...base,unknown:true})]){f.customer_discovery_policy_json=bad;await expectVisible(a,false)}
   restrict({});a.member.hiddenModels=[a.id];await expectVisible(a,false);
   a.member.hiddenModels=[];a.member.eligibleModels=[];await expectVisible(a,false);
 });
 test(side+' · all 25 group/customer combinations reach list, Profile and photo consistently',async()=>{
   const a=await lab(side);await activate(a);
   for (const [g] of groups){
     assert.equal((await a.save('demo_ask',[g])).status,303);
     for (const [testGroup,tier,total,completedServices] of groups){
       Object.assign(a.member,{...sampleViewer(side,tier,total),eligibleModels:[a.id],completedServices,spendablePoints:999});
       await expectVisible(a,g===testGroup,'ask');
     }
   }
 });
 test(side+' · caps, 120 VIP only, 250 inclusive and exclusive-only Blackcard, missing data denied',async()=>{
   const a=await lab(side);await activate(a);
   assert.equal((await a.save('demo_dash',groups.map(x=>x[0]))).status,303);
   for(const [tier,total,count,expected] of [['member',20.01,0,false],['member',50.1,2,false],['member',5,null,false],
      ['premium',49,1,false],['premium',119.99,1,true],['premium',120,1,false],['vip',120,1,true],['vip',250,1,true],
      ['vip',251,1,false],['vip',null,1,false],['vip_black_card',120,0,false],['blackcard',180,1,false]]){
     Object.assign(a.member,{tier,earnedTotal:total,completedServices:count,exclusive:false});
     await expectVisible(a,expected);
   }
 });
 test(side+' · stale receipt, suspension, withdrawn media or missing model proof denies old links',async()=>{
   const a=await lab(side);await activate(a);
   const binding=a.profiles.get(a.id);
   const proof=binding.approvals.get('demo_opening');
   proof.customerApproved=false;
   assert.equal((await a.save('demo_opening',['premium'])).status,422);
   proof.customerApproved=true;
   assert.equal((await a.save('demo_opening',['premium'])).status,303);
   for(const [target,key,value] of [[a.record.fields,'model_tier','standard'],[a.record.fields,'status','paused'],
     [a.record.fields,'requires_per_approval',true],[a.record.fields,'catalog_visibility','hidden'],
     [a.asset,'review_status','rejected'],[binding,'recordId','other'],[binding,'originHash','wrong'],
     [proof,'customerApproved',false],[proof,'modelId','other'],[a.entry.media[1],'scope','private'],
     [a.entry.media[1],'review_status','pending'],[a.member,'active',false],[a.member,'verifiedMember',false],
     [a.member,'side','other'],[a.member,'capability',null]]){
     const saved=target[key];target[key]=value;
     await expectVisible(a,false);target[key]=saved;
   }
   await expectVisible(a,true,'opening');
   a.rows.delete(proof.object.key);await expectVisible(a,false);
 });
 test(side+' · Standard has photo only, no self-upgrade and no changes while pending',async()=>{
   const a=await lab(side,{modelTier:'standard'});await activate(a);
   assert.doesNotMatch(await(await a.f.call(path)).text(),/name="group"/);
   assert.equal((await a.save('demo_ask',['vip'])).status,403);
   assert.equal((await a.save('demo_ask',[])).status,303);await expectVisible(a,true,'ask');
   const b=await lab(side,{approveAccount:false});await activate(b);
   assert.equal((await b.save('demo_ask',['first'])).status,403);
   assert.equal(b.entry.revision,0);
   assert.equal((await route(a,'view=profile&model='+a.id+'&model='+a.id)).status,404);
 });
}
test('private_folder capability is independent of the customer visibility group',async()=>{
 const a=await lab('sigil');await activate(a);await activate(a,a.slots.get('standard'));
 assert.equal((await a.list()).length,2);
 a.member.capability='private_standard';
 await expectVisible(a,false);assert.equal((await a.list()).length,1);
 assert.equal((await route(a,'view=discovery&new_model_photo='+a.id+'&tier=premium&earnedTotal=100')).status,404);
 a.member.capability='private_premium';a.member.tier='vip';a.member.earnedTotal=120;
 await expectVisible(a,false);
});
for(const side of ['public','sigil']){
 test(side+' · a non-default Flush choice is reflected first, independent of model login and later changes',async()=>{
   const a=await lab(side,{ownerPhoto:'opening',approveAccount:false});
   await activate(a);
   assert.equal((await a.f.call(path)).status,403);
   await expectVisible(a,true,'opening');
   const b=await lab(side,{ownerPhoto:'opening',modelTier:'gws'});
   await activate(b);
   assert.match(await (await b.f.call(path)).text(),/value="demo_opening" checked/);
   assert.equal((await b.save('demo_dash',['premium'])).status,303);
   await expectVisible(b,true,'dash');
 });
 test(side+' · no widening when an account has a narrower previous policy, incomplete proof, or missing owner release',async()=>{
   const a=await lab(side,{modelTier:'ems'});await activate(a);
   const p=JSON.parse(a.record.fields.customer_discovery_policy_json);
   a.record.fields.customer_discovery_policy_json=JSON.stringify({...p,minimum_earned_points:60});
   assert.equal((await a.save('demo_opening',['premium'])).status,303);
   await expectVisible(a,false);a.member.earnedTotal=60;await expectVisible(a,true,'opening');
   const categories=a.member.tiers;a.member.tiers=[];await expectVisible(a,false);a.member.tiers=categories;
   a.rows.delete('new-model-production/v1/main-photo-releases/'+a.id);await expectVisible(a,false);
 });
}
