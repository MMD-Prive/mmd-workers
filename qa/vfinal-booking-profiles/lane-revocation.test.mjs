// Isolated fixtures only. Exercise the same HTTP handlers as the offline QA build.
import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './fixture.mjs';
import {QA} from './shared.mjs';
import {lab} from '../../r5/flush/lab.mjs';
import {openSelectionStore} from '../../r5/flush/selection-store.mjs';
import {connect} from '../../r5/qa/join.mjs';
import {deposit,seed} from '../../r5/qa/seed.mjs';

const post = body => ({method:'POST',body:JSON.stringify(body)});
const protectedPath='/api/member/app/private-preview/';
const grantPath='/api/member/app/private-teaser/grant';
const laneOf=world=>world==='sigil'?'private_model':'public_model';

function fixture(world,kind='private_clip'){
  const x=setup(world,kind);
  const stats={reads:0};
  const read=x.env.VFINAL_QA_MEDIA.get;
  x.env.VFINAL_QA_MEDIA.get=async(...args)=>{
    stats.reads++;
    const object=await read(...args);
    if(stats.onRead)await stats.onRead();
    return object;
  };
  const issue=()=>x.call(grantPath,post({
    purpose:'profile_booking_deposit',model_id:x.model,booking:'booking-1',kind,
    // Contradict the trusted lane to prove the UI has no authority.
    work_lane:world==='sigil'?'public_model':'private_model'
  }));
  const grant=async()=>{
    const reply=await issue();
    assert.equal(reply.status,200);
    const data=await reply.json();
    assert.equal(x.issued(),1);
    assert.equal(JSON.parse(x.f.grant.fields.payload_json).work_lane,laneOf(world));
    const t=new URL(data.grant.viewer_url,QA).hash.slice(3);
    return {
      status:()=>x.call(protectedPath+'status?t='+encodeURIComponent(t)),
      open:()=>x.call(protectedPath+'consume',post({t}))
    };
  };
  const unused=()=>{
    assert.equal(x.f.storage.has('consumed'),false);
    assert.equal(x.f.grant.fields.view_count,0);
    assert.equal(x.f.audits.length,0);
    assert.equal(x.f.writes.length,0);
  };
  return {x,issue,grant,stats,unused};
}

for(const world of ['curated','sigil']){
  const other=world==='curated'?'private_model':'public_model';
  for(const kind of ['private_pic','private_clip']){
    test(world+' '+kind+' refuses the other or an unverified work lane before grant',async()=>{
      const {x,issue,stats}=fixture(world,kind);
      for(const value of [other,'needs_review',undefined,null,'public','private','sigil','', [laneOf(world)]]){
        x.session.fields.model_work_lane=value;
        const res=await issue();
        assert.equal((await res.json()).availability.eligible,false);
        assert.equal(x.issued(),0);
      }
      assert.equal(stats.reads,0);
    });

    test(world+' '+kind+' status and open deny a lane change on the same booking',async()=>{
      const {x,grant,unused,stats}=fixture(world,kind);
      const access=await grant();
      const raw=x.f.grant.fields.payload_json;
      assert.equal((await access.status()).status,200);
      for(const value of [other,'needs_review',undefined,null]){
        x.session.fields.model_work_lane=value;
        assert.equal((await access.status()).status,403);
        assert.equal((await access.open()).status,403);
      }
      x.session.fields.model_work_lane=laneOf(world);
      for(const value of [other,undefined,'needs_review']){
        x.f.grant.fields.payload_json=JSON.stringify({...JSON.parse(raw),work_lane:value});
        assert.equal((await access.status()).status,403);
        assert.equal((await access.open()).status,403);
      }
      assert.equal(stats.reads,0);unused();
      x.f.grant.fields.payload_json=raw;
      assert.equal((await access.open()).status,200);
      assert.equal((await access.open()).status,410);
    });
  }

  test(world+' refreshes booking after object HEAD before issuing a grant',async()=>{
    const {x,issue}=fixture(world);
    const head=x.env.VFINAL_QA_MEDIA.head;
    x.env.VFINAL_QA_MEDIA.head=async(...args)=>{
      const value=await head(...args);
      x.session.fields.model_work_lane=other;
      return value;
    };
    assert.equal((await (await issue()).json()).availability.eligible,false);
    assert.equal(x.issued(),0);
  });

  test(world+' lane revoked during object GET does not consume the grant',async()=>{
    const {x,grant,unused,stats}=fixture(world);
    const access=await grant();
    stats.onRead=()=>{x.session.fields.model_work_lane=other};
    assert.equal((await access.open()).status,403);
    assert.equal(stats.reads,1);unused();
  });

  test(world+' lost server authority denies media even with active session',async()=>{
    const {x,grant,unused,stats}=fixture(world);
    const access=await grant();
    stats.onRead=()=>{x.AUTH.env.QA_LINE_PROFILE.readHomeAudience=async()=>null};
    assert.equal((await access.open()).status,403);
    assert.equal(stats.reads,1);unused();
  });
}

test('ambiguous membership authority fails before inventory lookup',async()=>{
  const x=setup('curated');
  x.AUTH.allowsSigilSubject=async()=>true;
  assert.equal((await x.call('/my-mmd/booking')).status,403);
  assert.equal(x.acts.length,0);
});

for(const state of ['revoked','checking','unavailable']){
  const withdraw=x=>{
    if(state==='unavailable'){
      Object.defineProperty(x.env,'fixtureAccess',{get(){throw Error('offline')}});
    }else x.env.fixtureAccess=state;
  };
  test('sigil canonical access '+state+' during clip read, no one-use debit',async()=>{
    const {x,grant,unused,stats}=fixture('sigil');
    const access=await grant();
    stats.onRead=()=>withdraw(x);
    const r=await access.open();
    assert.equal(r.status,403);
    assert.equal(stats.reads,1);unused();
    assert.equal(x.identity.member_profile.membership_status,'active');
  });
  test('sigil canonical access '+state+' blocks full and ranged member bytes',async()=>{
    for(const headers of [{},{range:'bytes=0-1'}]){
      const {x,stats}=fixture('sigil');
      stats.onRead=()=>withdraw(x);
      const r=await x.call('/api/member/app/profile-media?model_id='+x.model+'&media='+x.member.fields.media_id,{headers});
      assert.equal(r.status,404);
      assert.equal(stats.reads,1);
      assert.equal(x.identity.member_profile.membership_status,'active');
    }
  });
}

test('sigil r5 checks canonical authority before spending clip and before returning a profile',async t=>{
  const selectionStore=openSelectionStore(':memory:');
  t.after(()=>selectionStore.close());
  const a=await lab('sigil',{selectionStore,modelTier:'premium'});
  seed(a);
  const {x,key}=connect(a);
  assert.equal(a.approve(a.owner),200);
  assert.equal(await a.release(a.owner),200);
  deposit(a);
  const direct='/my-mmd/profiles/action?id='+a.id+'&op=film';
  const open=()=>x.call(direct,{method:'POST',headers:{'x-profile-preview':'1'}});
  const media=a.book.media;
  a.book.media=async(...args)=>{
    x.env.fixtureAccess='revoked';
    return media(...args);
  };
  assert.equal((await open()).status,403);
  a.book.media=media;
  x.env.fixtureAccess='granted';
  assert.equal((await open()).status,200);
  assert.equal((await open()).status,404);
  const read=a.book.read;
  a.book.read=async(...args)=>{
    const projection=await read(...args);
    x.env.fixtureAccess='revoked';
    return projection;
  };
  assert.equal((await x.call('/api/member/app/model-profile?model='+key)).status,403);
});
