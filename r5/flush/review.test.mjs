import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lab, sampleViewer} from './lab.mjs';
import {path} from '../profile/mock.mjs';
import {memberPage} from './member-page.mjs';
import {createHash} from 'node:crypto';

async function setup(side){
  const a=await lab(side);
  assert.equal(a.approve(a.owner),200);
  assert.equal(await a.release(a.owner),200);
  return a;
}
const choice=(a,main)=>a.profiles.get(a.id).approvals.get(main);
async function denied(response){
  assert.equal(response.status,404);
  assert.match(response.headers.get('cache-control'),/no-store/);
  assert.equal((await response.arrayBuffer()).byteLength,0);
}
const direct=a=>memberPage(a,'reader',new Request('https://local.invalid/my-mmd/home?view=discovery&new_model_photo='+a.id));
const hash=async res=>createHash('sha256').update(new Uint8Array(await res.arrayBuffer())).digest('hex');
async function projected(a,key,show){
  assert.equal((await a.list(key)).some(x=>x.id===a.id),show);
  assert.equal(!!await a.profile(key),show);
  const response=await a.image(key);
  if(show){
    assert.equal(response.status,200);
    assert.equal(await hash(response),choice(a,a.entry.main).sha256);
  }else await denied(response);
}
function interruptGet(a,key,change){
  const bucket=a.env.QA_CURATED_FLUSH_MEDIA;
  const get=bucket.get;
  let calls=0;
  bucket.get=async k=>{
    const result=await get(k);
    if(k===key && ++calls===1)await change(result);
    return result;
  };
  return ()=>assert.equal(calls,1);
}
async function preview(a,expected,group){
  const response=await a.f.call(path);
  assert.equal(response.status,200);
  const html=await response.text();
  assert.equal((html.match(/data-customer-card/g)||[]).length,Number(expected));
  if(group)assert.ok(html.includes(group+'</summary>'));
  await projected(a,'reader',expected);
}
for(const side of ['public','sigil']){
  test(side+' · explicit member scope only, empty, absent, malformed and narrower grants stay restricted',async()=>{
    const a=await setup(side);
    const other=a.slots.get(side==='public'?'extreme':'standard');
    assert.equal(a.approve(a.owner,other),200);
    assert.equal(await a.release(a.owner,other),200);
    for(const ids of [[],undefined,null,a.id,[a.id,null]]){
      const v=sampleViewer(side);
      if(ids===undefined)delete v.eligibleModels;
      else v.eligibleModels=ids;
      a.addMember('limited',v);
      await projected(a,'limited',false);
      assert.equal((await a.list('limited')).length,0);
    }
    const granted=[a.id];
    a.addMember('limited',{...sampleViewer(side),eligibleModels:granted});
    granted.push(other.model_id);
    await projected(a,'limited',true);
    assert.deepEqual((await a.list('limited')).map(row=>row.id),[a.id]);
    assert.equal(await a.profile('limited',other.model_id),null);
    await denied(await a.image('limited',other.model_id));
  });
  test(side+' · revoking a viewer during the selected GET denies that same response, including original',async()=>{
    for(const main of ['demo_dash','demo_opening']){
      const a=await setup(side);
      if(main!==a.entry.main)assert.equal((await a.save(main,['premium'])).status,303);
      const check=interruptGet(a,choice(a,main).object.key,()=>{a.member.hiddenModels=[a.id]});
      await denied(await direct(a));check();
      await projected(a,'reader',false);
    }
  });
  test(side+' · changed identity, membership, approval, scope, policy or main in flight cannot leak the previous photo',async()=>{
    for(const revoke of [
      a=>{a.member.memberRef='c'.repeat(64)},
      a=>a.addMember('reader',{...a.member,memberRef:'b'.repeat(64)}),
      a=>a.addMember('reader',{...a.member,eligibleModels:[]}),
      a=>{a.member.capability=side==='sigil'?'private_standard':null},
      a=>{a.member.earnedTotal=40},
      a=>{a.record.fields.customer_discovery_policy_json='{}'},
      a=>{choice(a,a.entry.main).customerApproved=false},
      a=>{a.asset.review_status='rejected'},
      a=>{a.entry.revision++},
      async a=>assert.equal((await a.save('demo_ask',['premium'])).status,303)
    ]){
      const a=await setup(side);
      const check=interruptGet(a,choice(a,a.entry.main).object.key,()=>revoke(a));
      await denied(await direct(a));check();
    }
  });
  test(side+' · GET metadata, bytes and read errors fail closed',async()=>{
    for(const fault of [
      stored=>{stored.customMetadata={...stored.customMetadata,media_id:'wrong'}},
      stored=>{stored.body=new Response(new Uint8Array(stored.size)).body},
      ()=>{throw Error('read failed')}
    ]){
      const a=await setup(side);
      const check=interruptGet(a,choice(a,a.entry.main).object.key,fault);
      await denied(await direct(a));check();
    }
  });
  test(side+' · missing, substituted or damaged object rejects save without changing photo, audience or revision',async()=>{
    for(const fault of ['missing','media','owner','mime','short','corrupt','read error']){
      const a=await setup(side);
      const before=structuredClone(a.entry), key=choice(a,'demo_opening').object.key;
      const row=a.rows.get(key);
      if(fault==='missing')a.rows.delete(key);
      if(fault==='media')row.customMetadata.media_id='other';
      if(fault==='owner')row.customMetadata.model_record_id='other';
      if(fault==='mime')row.httpMetadata.contentType='text/plain';
      if(fault==='short')row.bytes=row.bytes.subarray(1);
      if(fault==='corrupt')row.bytes=Buffer.alloc(row.bytes.length);
      if(fault==='read error')interruptGet(a,key,()=>{throw Error('unavailable')});
      assert.equal((await a.save('demo_opening',['vip'])).status,422,fault);
      assert.deepEqual(a.entry,before);
      await projected(a,'reader',true);
    }
  });
  test(side+' · withdrawal or second writer during photo validation cannot commit the stale selection',async()=>{
    for(const action of ['approval','release','removed','concurrent']){
      const a=await setup(side);
      const proof=choice(a,'demo_opening');
      const check=interruptGet(a,proof.object.key,async()=>{
        if(action==='approval')proof.customerApproved=false;
        if(action==='release')a.asset.review_status='rejected';
        if(action==='removed')a.rows.delete(proof.object.key);
        if(action==='concurrent')assert.equal((await a.save('demo_ask',['premium'])).status,303);
      });
      const result=await a.save('demo_opening',['vip']);
      assert.ok([409,422].includes(result.status));check();
      assert.equal(a.entry.main,action==='concurrent'?'demo_ask':'demo_dash');
      assert.deepEqual(a.entry.groups,['premium']);
      assert.equal(a.entry.revision,Number(action==='concurrent'));
    }
  });
  test(side+' · editor sample uses the member and original policy, with no alternate customer fallback',async()=>{
    const a=await setup(side);
    const f=a.record.fields, initial=f.customer_discovery_policy_json;
    assert.equal((await a.save('demo_opening',['vip','premium'])).status,303);
    await preview(a,true,'Premium');
    f.customer_discovery_policy_json=JSON.stringify({...JSON.parse(initial),minimum_earned_points:90});
    await preview(a,false);
    a.member.earnedTotal=90;
    await preview(a,true,'Premium');
    a.member.hiddenModels=[a.id];
    await preview(a,false);
    a.member.hiddenModels=[];
    f.customer_discovery_policy_json=JSON.stringify({...JSON.parse(initial),blocked_member_refs:[a.member.memberRef]});
    await preview(a,false);
    f.customer_discovery_policy_json=initial;
    assert.equal((await a.save('demo_ask',['vip'])).status,303);
    await preview(a,false);
    a.addMember('reader',{...sampleViewer(side,'vip',120),eligibleModels:[a.id]});
    await preview(a,true,'VIP');
    a.addMember('reader',sampleViewer(side,'vip',120));
    await preview(a,false);
  });
}
