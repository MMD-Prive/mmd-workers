import {test} from 'node:test';
import assert from 'node:assert/strict';
import {composeProfile,profileBase,receiptProfile,displayTier} from './qa-profile.mjs';

const env={QA_ENABLED:'true',QA_PROFILE_PREVIEW:'true',MY_MMD_QA_MEMBER_SESSION:'true'};
const host='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const cookie='__Host-mmd-qa='+crypto.randomUUID();
const request=(path='/member/api/liff/profile',c=cookie)=>new Request(new URL(path,host),{headers:{cookie:c}});
const day=days=>new Date(Date.now()+days*86400000+25200000).toISOString().slice(0,10);
const receipt=(extra={})=>({source:'isolated_qa_receipt',qaOnly:true,
  member:{tier:'Premium',state:'active',expiresAt:day(400),...extra}});
const project=body=>receiptProfile(request(),env,()=>Response.json(body));

test('pinned QA bundle rejects changed inputs',()=>{
  assert.throws(()=>composeProfile('old',{}),/drift/);
  assert.throws(()=>composeProfile(profileBase,{}),/drift/);
  assert.throws(()=>composeProfile(profileBase,Object.fromEntries(Array.from({length:156},(_,i)=>[i,'other']))),/drift/);
});

for(const [tier,label,audience] of [['Premium','Premium','sigil'],['Standard','Curated','public']]){
  test(tier+' reads the current owner once and only returns presentation fields',async()=>{
    let calls=0;
    const res=await receiptProfile(request(),env,(r,e)=>{
      calls++;
      assert.equal(e,env);
      assert.equal(r.headers.get('cookie'),cookie);
      assert.equal(r.url,host+'/qa/next-lv/membership');
      assert.equal(r.method,'GET');
      assert.equal(r.redirect,'manual');
      return Response.json(receipt({tier,ref:'private',accountKey:'private'}));
    });
    assert.equal(calls,1);
    assert.equal(res.status,200);
    assert.deepEqual(res.data,{tier,brand_audience:audience,qaOnly:true,displayOnly:true,
      source:'isolated_qa_receipt',actual_access:'checking',expiresAt:day(400),membership_status:'active'});
    assert.equal(displayTier(res.data),label);
    for(const change of [{tier:'unknown'},{brand_audience:'wrong'},{displayOnly:false},
      {actual_access:'restricted'},{actual_access:'granted'},{membership_status:'expired'},
      {expiresAt:day(-1)},{expiresAt:'2030-02-30'},{source:'unverified'}])
      assert.equal(displayTier({...res.data,...change}),null);
    const next=await project(receipt({tier,expiresAt:day(800)}));
    assert.equal(next.data.expiresAt,day(800));
  });
}

test('missing, ambiguous or non-QA session never reaches receipt reader',async()=>{
  let calls=0;
  for(const [r,e] of [[request(undefined,''),env],[request(undefined,cookie+'; '+cookie),env],
      [request('https://example.invalid/member/api/liff/profile'),env],[request('/member/api/liff/profile?id=other'),env],
      [request(),{...env,QA_ENABLED:'false'}],[request(),{...env,MY_MMD_QA_MEMBER_SESSION:'false'}]]){
    assert.ok((await receiptProfile(r,e,()=>{calls++})).status>=400);
  }
  assert.equal(calls,0);
});

test('ownership denial, malformed or failed reader never falls back to a previous account',async()=>{
  for(const status of [401,403,503]){
    const out=await receiptProfile(request(),env,()=>Response.json(receipt(),{status}));
    assert.deepEqual(out,{status});
  }
  for(const read of [()=>new Response('{'),()=>{throw Error('unavailable')}]){
    assert.deepEqual(await receiptProfile(request(),env,read),{status:503});
  }
  for(const bad of [{},{...receipt(),qaOnly:false},{...receipt(),simulated:true},
      {...receipt(),source:'other'},receipt({reviewRequired:true}),receipt({tier:'VIP'}),
      receipt({actual_access:'restricted'}),receipt({state:'grace'}),receipt({state:'expired'}),
      receipt({expiresAt:day(-1)}),receipt({expiresAt:'2030-02-30'}),receipt({expiresAt:''})])
    assert.deepEqual(await project(bad),{status:503});
});
