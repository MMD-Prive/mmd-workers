import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {setup} from './fixture.mjs';
import {QA} from './shared.mjs';

const grantPath = '/api/member/app/private-teaser/grant';
const previewPath = '/api/member/app/private-preview';
const post = body => ({method:'POST',body:JSON.stringify(body)});
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function scenario(lane = 'curated', kind = 'private_pic') {
  const x = setup(lane,kind);
  x.protectedReadCount = 0;
  const read = x.env.VFINAL_QA_MEDIA.get;
  x.env.VFINAL_QA_MEDIA.get = async (...args) => {
    x.protectedReadCount++;
    return read(...args);
  };
  x.issue = (booking = 'booking-1') => x.call(grantPath,post({
    purpose:'profile_booking_deposit',booking,model_id:x.model,kind,
  }));
  x.token = async () => {
    const response = await x.issue();
    assert.equal(response.status,200);
    assert.equal(x.issued(),1);
    const {grant} = await response.json();
    return new URL(grant.viewer_url,QA).hash.slice(3);
  };
  x.status = token => x.call(previewPath+'/status?t='+encodeURIComponent(token));
  x.consume = token => x.call(previewPath+'/consume',post({t:token}));
  return x;
}

function assertUnused(x) {
  assert.equal(x.f.storage.has('consumed'),false);
  assert.equal(x.f.grant.fields.view_count,0);
  assert.equal(x.f.audits.length,0);
  assert.equal(x.f.writes.length,0);
}

for (const [lane,kind] of [['curated','private_pic'],['sigil','private_clip']]) {
  test(lane+' issues and consumes only the pinned approved bytes',async () => {
    const x = scenario(lane,kind);
    const token = await x.token();
    const pin = JSON.parse(x.f.grant.fields.payload_json);
    const bytes = (await x.env.VFINAL_QA_MEDIA.get(x.f.asset.fields.private_original_key)).body;
    assert.match(pin.media_binding_sha256,/^[a-f0-9]{64}$/);
    assert.equal(pin.media_sha256,digest(bytes));
    assert.equal((await x.status(token)).status,200);
    const response = await x.consume(token);
    assert.equal(response.status,200);
    assert.equal(digest(Buffer.from(await response.arrayBuffer())),pin.media_sha256);
    assert.equal(x.f.storage.get('consumed').media_sha256,pin.media_sha256);
    assert.equal(JSON.parse(x.f.audits[0].payload_json).media_sha256,pin.media_sha256);
    assert.equal((await x.consume(token)).status,410);
  });
}

test('matching booking string and explicit single payer are required at issuance',async () => {
  const x = scenario();
  const deny = async response => {
    assert.equal((await (await response).json()).availability.eligible,false);
    assert.equal(x.issued(),0);
  };
  await deny(x.issue('booking-other'));
  for (const clients of [undefined,[],['recOther'],['recClient','recOther']]) {
    x.payment.fields.Client = clients;
    await deny(x.issue());
  }
  x.payment.fields.Client = ['recClient'];
  await x.token();
});

const policyFailures = [
  ['wrong token',404,x => token => token+'wrong'],
  ['expired grant',410,x => { x.f.grant.fields.expires_at = '2000-01-01T00:00:00Z'; }],
  ['wrong client',403,x => { x.f.grant.fields.Client = ['recWrong']; }],
  ['wrong model',403,x => { x.session.fields['Canonical Model'] = ['recWrong']; }],
  ['wrong booking',403,x => { x.payment.fields.session_id = 'booking-other'; }],
  ['wrong payer',403,x => { x.payment.fields.Client = ['recWrong']; }],
  ['ambiguous payer',403,x => { x.payment.fields.Client.push('recWrong'); }],
  ['withdrawn deposit verification',403,x => { x.payment.fields['Verification Status'] = 'pending_review'; }],
  ['inactive member',403,x => { x.identity.member_profile.membership_status = 'revoked'; }],
  ['hidden inventory',404,x => { x.inventory.controls.hide = true; }],
  ['required new model approval',403,x => { x.f.profileGate = 'Verified deposit + Per approval'; }],
  ['member consent only',503,x => { x.f.asset.fields.profile_audience_fixture = 'members_only'; }],
  ['blank consent',503,x => { x.f.asset.fields.profile_audience_fixture = ''; }],
  ['revoked media approval',503,x => { x.f.asset.fields.review_status = 'rejected'; }],
];

for (const [name,status,mutate] of policyFailures) {
  test('status and consume reject '+name+' before reading protected bytes',async () => {
    const x = scenario();
    const issued = await x.token();
    const rewrite = mutate(x);
    const token = rewrite ? rewrite(issued) : issued;
    assert.equal((await x.status(token)).status,status);
    assert.equal((await x.consume(token)).status,status);
    assert.equal(x.protectedReadCount,0);
    assertUnused(x);
  });
}

test('missing, malformed and mismatched full media pins fail closed',async () => {
  const x = scenario();
  const token = await x.token();
  const good = JSON.parse(x.f.grant.fields.payload_json);
  const changedTail = good.media_sha256.slice(0,-1)+(good.media_sha256.endsWith('a')?'b':'a');
  for (const [changed,code] of [
    [{media_sha256:undefined},'PREVIEW_POLICY_MISSING'],
    [{media_sha256:good.media_sha256.slice(0,-1)},'PREVIEW_POLICY_MISSING'],
    [{media_sha256:good.media_sha256+'0'},'PREVIEW_POLICY_MISSING'],
    [{media_sha256:[good.media_sha256]},'PREVIEW_POLICY_MISSING'],
    [{media_sha256:changedTail},'MEDIA_VERSION_CHANGED'],
    [{media_binding_sha256:undefined},'PREVIEW_POLICY_MISSING'],
    [{media_binding_sha256:'invalid'},'PREVIEW_POLICY_MISSING'],
    [{media_binding_sha256:'a'.repeat(64)},'MEDIA_VERSION_CHANGED'],
  ]) {
    x.f.grant.fields.payload_json = JSON.stringify({...good,...changed});
    assert.equal((await (await x.status(token)).json()).error.code,code);
    assert.equal((await (await x.consume(token)).json()).error.code,code);
  }
  assert.equal(x.protectedReadCount,0);
  assertUnused(x);
});

test('a different asset binding with identical bytes cannot spend the grant',async () => {
  const x = scenario();
  const token = await x.token();
  const {asset,grant,object} = x.f;
  asset.id = 'recOtherAsset';
  grant.fields['Media Asset'] = [asset.id];
  assert.equal((await x.status(token)).status,409);
  assert.equal((await x.consume(token)).status,409);

  asset.id = 'recMedia';
  grant.fields['Media Asset'] = [asset.id];
  asset.fields.media_id = object.customMetadata.media_id = 'media_replacement';
  asset.fields.private_original_key = asset.fields.private_original_key.replace('media_example','media_replacement');
  assert.equal((await x.status(token)).status,409);
  assert.equal((await x.consume(token)).status,409);
  assert.equal(x.protectedReadCount,0);
  assertUnused(x);
});

test('a replacement between HEAD and GET cannot spend the grant or deliver bytes',async () => {
  const x = scenario('sigil','private_clip');
  const token = await x.token();
  const get = x.env.VFINAL_QA_MEDIA.get;
  const change = value => value.slice(0,-1)+(value.endsWith('a')?'b':'a');
  x.env.VFINAL_QA_MEDIA.get = async key => {
    const object = await get(key);
    return {...object,customMetadata:{...object.customMetadata,sha256:change(object.customMetadata.sha256)}};
  };
  assert.equal((await x.consume(token)).status,409);
  assertUnused(x);

  x.env.VFINAL_QA_MEDIA.get = async key => {
    const object = await get(key);
    const bytes = Buffer.from(object.body);
    bytes[0] ^= 1;
    return {...object,body:bytes};
  };
  const denial = await x.consume(token);
  assert.equal(denial.status,409);
  assert.deepEqual(await denial.json(),{ok:false,error:{code:'MEDIA_VERSION_CHANGED'}});
  assertUnused(x);

  x.env.VFINAL_QA_MEDIA.get = get;
  assert.equal((await x.consume(token)).status,200);
});

test('legacy private preview without a profile pin retains its one-use behavior',async () => {
  const x = scenario();
  const token = await x.token();
  const {fields} = x.f.grant;
  fields.required_gate = 'legacy_private_preview';
  fields.payload_json = JSON.stringify({preview_kind:'private_pic'});
  delete x.f.asset.fields.profile_audience_fixture;
  assert.equal((await x.status(token)).status,200);
  assert.equal((await x.consume(token)).status,200);
  assert.equal((await x.consume(token)).status,410);
});

test('deposit stays pinned to the original booking when session and payment both change',async()=>{
  const x=scenario(),token=await x.token();
  x.session.fields.session_id=x.payment.fields.session_id='different-booking';
  assert.equal((await x.consume(token)).status,403);
  assertUnused(x);
});
for(const [label,change] of [
  ['model hidden',x=>x.inventory.controls.hide=true],
  ['payment reversed',x=>x.payment.fields['Payment Status']='refunded'],
  ['session expired',x=>x.identity.expires_at=0],
  ['consent revoked',x=>x.f.asset.fields.profile_audience_fixture=''],
  ['grant revoked',x=>x.f.grant.fields.grant_status='revoked']
]){
  test('deny before spending a grant if '+label+' during object read',async()=>{
    const x=scenario(),token=await x.token(),original=x.env.VFINAL_QA_MEDIA.get;
    x.env.VFINAL_QA_MEDIA.get=async key=>{const result=await original(key);change(x);return result};
    const response=await x.consume(token);
    assert.ok([403,404,409,503].includes(response.status));
    assertUnused(x);
  });
}

for(const lane of ['curated','sigil']){
  test(lane+' direct member media revalidates hidden models, session and consent after GET',async()=>{
    for(const change of [
      x=>x.inventory.controls.hide=true,
      x=>x.identity.member_profile.membership_status='expired',
      x=>x.member.fields.profile_audience_fixture='deposit_only'
    ]){
      const x=setup(lane);
      const url='/api/member/app/profile-media?model_id='+x.model+'&media='+x.member.fields.media_id;
      assert.equal((await x.call(url)).status,200);
      const read=x.env.VFINAL_QA_MEDIA.get;
      x.env.VFINAL_QA_MEDIA.get=async(...args)=>{const file=await read(...args);change(x);return file};
      const result=await x.call(url,{headers:{Range:'bytes=0-1'}});
      assert.equal(result.status,404);
    }
  });
}
