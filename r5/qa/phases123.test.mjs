import test from 'node:test';
import assert from 'node:assert/strict';
import {lab,sampleViewer} from '../flush/lab.mjs';
import {openSelectionStore} from '../flush/selection-store.mjs';
import {seed,deposit} from './seed.mjs';
import {connect} from './join.mjs';
import {path} from '../profile/mock.mjs';
import {verifiedLifetimePoints} from '../../member-pages-worker/src/model-discovery-viewer.js';

const post={method:'POST',headers:{'x-profile-preview':'1'}};
const groups=['first','returning','premium','vip','blackcard'];
const home='/my-mmd/home?view=discovery',search='/member/api/liff/booking/search';
async function scenario(t,side,modelTier='premium') {
  const selectionStore=openSelectionStore(':memory:');
  t.after(()=>selectionStore.close());
  const a=await lab(side,{selectionStore,modelTier});seed(a);
  const j=connect(a),get=j.x.call;
  assert.equal(a.approve(a.owner),200);
  assert.equal(await a.release(a.owner),200);
  const model=a.id,api='/api/member/app/model-profile?model='+j.key,profile='/my-mmd/?model_profile='+model;
  const photo=home+'&new_model_photo='+model;
  const media='/my-mmd/profiles/media?id='+model+'&item=';
  const action='/my-mmd/profiles/action?id='+model+'&op=';
  const booking=side==='public'?'/my-mmd/booking':'/my-mmd/sigil/booking';
  const status=async(p,options)=>(await get(p,options)).status;
  const paths=[search,booking,api,profile,photo,photo+'&variant=thumbnail',media+'demo_opening&mode=media',
   media+'demo_opening&mode=thumbnail',media+'intro&mode=media'];
  async function hidden(){
    for(const url of paths)assert.equal(await status(url),404,url.split('?')[0]);
    for(const op of ['portrait','film'])assert.equal(await status(action+op,post),404);
    assert.doesNotMatch(await (await get(home)).text(),/data-curated-flush-photo=/);
  }
  return {a,...j,status,get,api,profile,booking,media,photo,action,paths,hidden};
}
test('verified lifetime projection never substitutes balance, pending or invalid numbers',()=>{
  assert.equal(verifiedLifetimePoints({sourceVerified:true,earnedTotal:0,balance:99}),0);
  for(const earnedTotal of [undefined,null,NaN,Infinity,-1,'50'])
    assert.equal(verifiedLifetimePoints({sourceVerified:true,earnedTotal,balance:120}),null);
  assert.equal(verifiedLifetimePoints({sourceVerified:false,earnedTotal:120}),null);
});
for(const side of ['public','sigil']){
  for(const tier of ['standard','premium','gws','ems']){
    test(side+' '+tier+' editor + entrypoint enforce the same visibility groups',async t=>{
      const {a,status,profile,api}=await scenario(t,side,tier);
      const form=await a.f.call(path);
      assert.equal(form.status,200);
      assert.equal((await form.text()).includes('name="group"'),tier!=='standard');
      if(tier==='standard'){
        assert.equal((await a.save('demo_opening',['first'])).status,403);
        assert.equal((await a.save('demo_opening',[])).status,303);
      }else{
        assert.equal((await a.save('demo_opening',['vip'])).status,303);
        assert.equal(await status(profile),404);
        assert.equal((await a.save('demo_ask',groups)).status,303);
      }
      assert.equal(await status(api),200);assert.equal(await status(profile),200);
    });
  }
  test(side+' verified points, service history, exact tier and exclusive entitlement at the actual entry',async t=>{
    const {a,principal,status,api}=await scenario(t,side);
    for(const [group,tier,services,accepted,denied] of [
      ['first','member',0,[0,20],[21,49,50]],
      ['returning','member',1,[0,20,21,49,50],[51,119]],
      ['premium','premium',1,[50,119],[49,120]],
      ['vip','vip',1,[120,250],[119,251]],
      ['blackcard','blackcard',1,[0,251],[]]
    ]){
      assert.equal((await a.save('demo_dash',[group])).status,303);
      const member=sampleViewer(side,tier);
      Object.assign(a.member,{tier,tiers:member.tiers,completedServices:services,exclusive:member.exclusive});
      for(const total of [...accepted,...denied]){
        a.member.earnedTotal=total;a.member.balance=total===120?0:120;
        assert.equal(await status(api),accepted.includes(total)?200:404,group+' '+total);
      }
      if(tier==='member'){
        principal.history.verified=false; a.member.earnedTotal=10;
        assert.equal(await status(api),404); principal.history.verified=true;
      }
      if(tier==='blackcard'){a.member.exclusive=false;assert.equal(await status(api),404)}
      else {
        principal.points.sourceVerified=false; a.member.earnedTotal=accepted[0];
        assert.equal(await status(api),404);principal.points.sourceVerified=true;
      }
    }
  });
  test(side+' eligibility applies to every surface, including a previously opened link',async t=>{
    const {a,x,get,status,paths,hidden,api,principal}=await scenario(t,side);
    deposit(a);
    for(const p of paths)assert.equal(await status(p),200,p.split('?')[0]);
    const listing=await (await get(search)).json();
    assert.equal(listing.items[0].display_name,a.record.fields.folder_name);
    assert.deepEqual((await (await get(search+'?q=unmatched')).json()).items,[]);
    assert.equal(await status(search+'?tier=vip'),400);
    const fields=a.record.fields,original=fields.customer_discovery_policy_json;
    const change=obj=>fields.customer_discovery_policy_json=JSON.stringify({...JSON.parse(original),...obj});
    change({blocked_member_refs:[a.member.memberRef]});await hidden();
    const contact='5'.repeat(64);
    change({blocked_contacts:[{kind:'email',ref:contact}]});
    a.member.contactRefs.email=[contact];await hidden();a.member.contactRefs.email=[];
    change({minimum_earned_points:51});await hidden();
    fields.customer_discovery_policy_json=original;
    for(const [target,k,bad] of [[fields,'sales_layer','both'],[fields,'status','inactive'],[a.entry,'active',false],
        [x.inventory.record.fields,'status','inactive'],[principal.binding,'verified',false],
        [principal.entitlement,'memberId','other'],[principal.binding,'subject','wrong'],[principal.points,'memberId','other']]){
      const before=target[k];target[k]=bad;assert.equal(await status(api),404,k);target[k]=before;
    }
    assert.equal(await status(api),200);
    x.identity.member_profile.membership_status='expired';
    for(const url of paths)assert.notEqual(await status(url),200);
  });
  test(side+' mismatched or duplicate booking proof denies media, clip usage is booking-specific',async t=>{
    const {a,status,action,media}=await scenario(t,side);
    const read=()=>status(action+'film',post);
    const proof=()=>a.book.bookings.get(a.member.memberRef);
    assert.equal(await read(),404);
    for(const change of [
      c=>c.sessions[0].fields['Canonical Model']=['different'],
      c=>c.sessions[0].fields.Client=['other'],
      c=>c.payments[0].fields.Client=['other'],
      c=>c.sessions[0].fields.status='cancelled',
      c=>c.payments[0].fields.Amount=0,
      c=>c.sessions[0].fields.model_work_lane='needs_review',
      c=>c.sessions.push(c.sessions[0]),c=>c.payments.push(c.payments[0]),
      c=>c.current='unrelated',c=>c.payments[0].fields['Verification Status']='pending'
    ]){deposit(a);change(proof());assert.equal(await read(),404)}
    const grant=deposit(a);
    grant.booking=grant.paymentBooking='same-but-wrong';assert.equal(await read(),404);
    deposit(a);assert.equal(await read(),200);deposit(a);assert.equal(await read(),404);
    deposit(a,'other-approved-booking');assert.equal(await read(),200);
    for(const value of ['',null,'unsupported']){
      const assets=a.book.details.get(a.id).assets;
      assets.get('intro').profile_media_audience=value;
      assets.get('portrait').profile_media_audience=value;
      assert.equal(await status(media+'intro&mode=media'),404);
      assert.equal(await status(action+'portrait',post),404);
    }
  });
  for(const stage of ['after media','after profile']){
    test(side+' clip revoked '+stage+' stays unused until one authorized response',async t=>{
      const {a,x,action,get}=await scenario(t,side);
      deposit(a);
      const open=()=>get(action+'film',post);
      const [target,method]=stage==='after media'?[a.book,'media']:[x.env.R5_PROFILE_QA,'resolve'];
      const original=target[method];
      target[method]=async(...args)=>{
        const result=await original(...args);
        assert.equal(result.status,200);
        if(stage==='after profile' && side==='sigil')x.env.fixtureAccess='revoked';
        else x.identity.member_profile.membership_status='revoked';
        return result;
      };
      const denied=await open();
      assert.equal(denied.status,403);
      assert.notEqual(denied.headers.get('content-type'),'video/mp4');
      target[method]=original;
      x.identity.member_profile.membership_status='active';
      x.env.fixtureAccess='granted';
      const retry=await open();
      assert.equal(retry.status,200);
      assert.equal(retry.headers.get('content-type'),'video/mp4');
      assert.ok((await retry.arrayBuffer()).byteLength>0);
      assert.equal((await open()).status,404);
    });
  }
  test(side+' a deposit revoked during the last check cannot spend the clip',async t=>{
    const {a,x,action,status}=await scenario(t,side);
    const receipt=deposit(a);
    const reader=x.env.R5_PROFILE_QA,resolve=reader.resolve;
    reader.resolve=async(...args)=>{
      const result=await resolve(...args);
      receipt.verified=false;
      return result;
    };
    const open=()=>status(action+'film',post);
    assert.equal(await open(),404);
    reader.resolve=resolve;
    receipt.verified=true;
    assert.equal(await open(),200);
    assert.equal(await open(),404);
  });
  test(side+' concurrent requests for the same booking deliver exactly one clip',{timeout:5000},async t=>{
    const {a,x,action,get}=await scenario(t,side);
    deposit(a);
    const open=()=>get(action+'film',post);
    // Hold both prepared responses at the final check. Neither request has spent the view yet.
    const reader=x.env.R5_PROFILE_QA,resolve=reader.resolve;
    const prepared=[];
    let release;
    const bothReady=new Promise(done=>{release=done;});
    reader.resolve=async(...args)=>{
      const result=await resolve(...args);
      prepared.push(result.status);
      if(prepared.length===2)release();
      await bothReady;
      return result;
    };
    const responses=await Promise.all([open(),open()]);
    reader.resolve=resolve;
    assert.deepEqual(prepared,[200,200]);
    assert.deepEqual(responses.map(r=>r.status).sort(),[200,404]);
    assert.equal(responses.filter(r=>r.headers.get('content-type')==='video/mp4').length,1);
    assert.equal((await open()).status,404);
  });
  test(side+' missing binding or fixture mixing cannot open the old profile',async t=>{
    const {x,status,api,photo}=await scenario(t,side);
    for(const [k,bad] of [['R5_PROFILE_QA',undefined],['PROFILE_MEDIA_AUDIENCE_FIELD','profile_audience_fixture'],
      ['VFINAL_QA_AUDIENCE_FIELD','profile_audience_fixture'],['VFINAL_QA_FIXTURE_SET','vfinal-6366-qa-only']]){
      const before=x.env[k];x.env[k]=bad;
      for(const url of [api,photo])assert.equal(await status(url),503,k);
      x.env[k]=before;
    }
    assert.equal(await status(api),200);
  });
}
