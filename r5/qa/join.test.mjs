import test from 'node:test';
import assert from 'node:assert/strict';
import {lab} from '../flush/lab.mjs';
import {seed,deposit} from './seed.mjs';
import {connect} from './join.mjs';
import {demoReviews} from './ratings-data.mjs';
import {customerReviews} from '../vfinal/approved-reviews.mjs';
import {setup} from '../../qa/vfinal-booking-profiles/fixture.mjs';

async function run(side,release=true,opts={}){
 const a=await lab(side,opts);seed(a);
 const {x,ratings,key}=connect(a),get=x.call;
 if(release){assert.equal(a.approve(a.owner),200);assert.equal(await a.release(a.owner),200)}
 const api='/api/member/app/model-profile?model='+key,html='/my-mmd/qa-preview/model-profile.html?model='+key;
 const page='/my-mmd/?model_profile='+a.id,home='/my-mmd/home?view=discovery',photo=home+'&new_model_photo='+a.id;
 const media='/my-mmd/profiles/media?id='+a.id+'&item=demo_opening&mode=media';
 const action='/my-mmd/profiles/action?id='+a.id+'&op=portrait';
 const optsPost={method:'POST',headers:{'x-profile-preview':'1'}};
 return {x,a,get,ratings,key,home,api,html,page,photo,media,action,optsPost};
}
const privateData=/PRIVATE_TEXT|PRIVATE_MODEL_NOTE|PRIVATE_MMD_NOTE|mock-customer-|mock-evidence-|mock-session-|mock-job-|memberRef|raw_note|private_original_key|review_rating_raw|private_model_message|line_user_id/;
for(const side of ['public','sigil']){
 test(side+' | only Owner release + catalog + current approved main photo',async()=>{
  const {a,x,get,api,html,home,page,photo}=await run(side,false);
  for(const p of [api,html,page,photo])assert.equal((await get(p)).status,404);
  assert.doesNotMatch(await (await get(home)).text(),/data-curated-flush-photo=/);
  assert.equal(await a.release(a.owner),409);assert.equal(a.approve(a.owner),200);
  assert.equal(await a.release(a.owner),200);
  const first=await a.receipt();
  assert.equal((await get('/my-mmd/home')).status,200);
  const fromBooking=await get(html);assert.equal(fromBooking.status,200);
  assert.match(await fromBooking.text(),/id="profile-view"/);
  const before=await (await get(photo)).arrayBuffer();
  assert.equal((await a.save('demo_opening',['premium','vip'])).status,303);
  const {items}=await (await get(api)).json();
  assert.equal(items.length,1);assert.deepEqual(Object.keys(items[0].main_photo),['thumbnail']);
  assert.equal(items[0].main_photo.thumbnail,photo+'&variant=thumbnail');
  assert.notDeepEqual(await (await get(photo)).arrayBuffer(),before);
  assert.equal((await a.receipt()).first_visible_at,first.first_visible_at);
  assert.deepEqual([...new Set(x.inventory.controls.actions)],['search']);
  assert.equal(x.inventory.controls.denied,0);
  a.profiles.get(a.id).approvals.get('demo_opening').customerApproved=false;
  for(const p of [api,html,page,photo])assert.equal((await get(p)).status,404);
 });
 test(side+' | hidden customer denied on search, profile, thumbnail, full image, member and deposit URLs',async()=>{
  const {a,get,api,html,page,home,media,photo,action,optsPost}=await run(side);
  assert.equal((await get(media)).status,200);
  assert.equal((await get(action,optsPost)).status,404);
  deposit(a);
  assert.equal((await get(action,optsPost)).status,200);
  a.member.hiddenModels=[a.id];
  for(const p of [api,html,page,media,photo,photo+'&variant=thumbnail'])assert.equal((await get(p)).status,404);
  assert.equal((await get(action,optsPost)).status,404);
  assert.doesNotMatch(await (await get(home)).text(),/data-curated-flush-photo=/);
  assert.equal((await get('/api/member/app/profile-media')).status,404);
 });
 test(side+' | session, lane and model cannot be selected by the browser',async()=>{
  const {x,a,get,page,api,photo,home,action,optsPost}=await run(side);
  assert.equal((await get(page,{headers:{cookie:''}})).status,401);
  assert.equal((await get(page+'&lang=zh&lang=th')).status,400);
  assert.equal((await get(home+'&tier=vip')).status,400);
  assert.equal((await get(api+'&scope=private')).status,400);
  assert.equal((await get(action,{...optsPost,headers:{origin:'https://mock.invalid'}})).status,403);
  assert.equal((await get(photo.replace(a.id,'rec99999999999999'))).status,404);
  x.inventory.controls.hide=true;
  assert.equal((await get(photo)).status,404);
  x.inventory.controls.hide=false;
  x.inventory.record.fields.folder_name='Other PN';
  assert.equal((await get(api)).status,404);
  x.identity.member_id='other-member';
  assert.notEqual((await get(page)).status,200);
 });
 test(side+' | current membership and points, no cross-customer deposit',async()=>{
  const {a,get,page,action,optsPost,x}=await run(side);
  a.member.earnedTotal=120;assert.equal((await get(page)).status,404);
  a.member.earnedTotal=50;assert.equal((await get(page)).status,200);
  deposit(a).memberRef='wrong';assert.equal((await get(action,optsPost)).status,404);
  deposit(a).model_id='wrong';assert.equal((await get(action,optsPost)).status,404);
  deposit(a).paymentBooking='wrong';assert.equal((await get(action,optsPost)).status,404);
  if(side==='sigil'){x.env.fixtureAccess='checking';assert.equal((await get(page)).status,403)}
  else{x.identity.member_profile.membership_status='suspended';assert.equal((await get(page)).status,403)}
 });
 test(side+' | aggregate is recomputed from confirmed jobs, ignores canned averages and hides private notes',async()=>{
  const {a,get,api,page,ratings}=await run(side);
  a.book.details.get(a.id).reviews={average:1,count:500,summary:{th:'PRIVATE_TEXT'}};
  const initial=await (await get(api)).text();
  assert.doesNotMatch(initial,privateData);
  const {reviews}=JSON.parse(initial).items[0];
  assert.equal(reviews.count,side==='public'?12:8);assert.equal(reviews.average,side==='public'?4.8:4.6);
  assert.deepEqual(Object.keys(reviews).sort(),['average','count','summary']);
  const html=await (await get(page)).text();assert.doesNotMatch(html,privateData);assert.ok(html.includes(reviews.summary.th));
  ratings.evidence[0].fields.Client=['other'];
  const reduced=(await (await get(api)).json()).items[0].reviews;
  assert.equal(reduced.count,reviews.count-1);assert.deepEqual(reduced.summary,{});
  ratings.permissions.length=0;
  assert.equal((await (await get(api)).json()).items[0].reviews,null);
  assert.doesNotMatch(await (await get(page)).text(),/class="stars"|PRIVATE_TEXT/);
 });
}
test('SĪGIL | no active entitlement even with valid mock Flush viewer',async()=>{
 const {x,get,photo}=await run('sigil');x.inventory.controls.entitled=false;
 assert.equal((await get(photo)).status,404);
});
test('catalog and MY MMD agree on work options and province, inconsistent projections stay hidden',async()=>{
 for(const side of ['public','sigil']){
   const {a,x,get,api,html,photo}=await run(side);
   const item=(await (await get(api)).json()).items[0];
   assert.deepEqual(item.public_profile.work_capabilities,side==='public'?['pn','vip']:['pn']);
   assert.equal(item.public_profile.province,side==='public'?'กรุงเทพมหานคร':'เชียงใหม่');
   const page=await (await get(html)).text();
   assert.ok(page.includes(item.public_profile.province)&&page.includes(item.skin_tone));
   assert.ok(page.includes(side==='public'?'PN + VIP':'PN เท่านั้น'));
   x.inventory.record.fields.private_service_level='none';
   assert.equal((await get(html)).status,404);assert.equal((await get(photo)).status,404);
 }
});
test('QA gateway respects release, access and binding even with active mock profile',async()=>{
 const {x,get,api,photo}=await run('sigil');
 const original=x.gateway.MY_MMD_VFINAL_PREVIEW_RELEASE;
 x.gateway.MY_MMD_VFINAL_PREVIEW_RELEASE='invalid';
 assert.equal((await get(photo)).status,503);
 x.gateway.MY_MMD_VFINAL_PREVIEW_RELEASE=original;
 assert.equal((await get(api)).status,200);
 x.env.MEMBER_STATUS_RESOLVER=null;
 assert.notEqual((await get(photo)).status,200);
 x.AUTH.env.QA_ENABLED='false';
 assert.equal((await get(api)).status,403);
});
test('r5 endpoints are not mounted in default PR fixture',async()=>{
 const x=setup();
 const r=await x.call('/my-mmd/profiles/media?id=invalid&item=portrait');
 assert.notEqual(r.status,200);
});
const id='rec33333333333333';
const total=data=>customerReviews(data,id,'public');
for(const [label,change] of Object.entries({
 'not closed':d=>d.sessions[0].fields.model_session_state='under_review',
 'owner hold':d=>d.sessions[0].fields.completion_review_status='hold',
 'invalid completion':d=>d.sessions[0].fields.customer_aftercare_json='{',
 'mismatched approval':d=>d.sessions[0].fields.customer_completed_at='2026-12-07T10:00:00Z',
 'wrong model':d=>d.evidence[0].fields['Mentioned Model']=['wrong'],
 'wrong lane':d=>d.sessions[0].fields.model_work_lane='private_model',
 'wrong related session':d=>d.evidence[0].fields['Related Session']=['unknown'],
 'ambiguous client':d=>d.sessions[0].fields.Client.push('wrong'),
 'unverified score':d=>d.evidence[0].fields.review_rating_verified=false,
 'rating mismatch':d=>d.evidence[0].fields.review_rating_normalized_5=3,
 'Owner release absent':d=>d.permissions[0].ownerApproved=false,
 'model only':d=>d.permissions[0].audience='model',
 'duplicate session':d=>d.sessions.push(structuredClone(d.sessions[0])),
 'duplicate approval':d=>d.permissions.push(structuredClone(d.permissions[0])),
 'duplicate review':d=>d.evidence.push(structuredClone(d.evidence[0]))
})){
 test('exclude evidence | '+label,()=>{
  const data=demoReviews(id,'public');change(data);const r=total(data);
  assert.equal(r.count,11);assert.deepEqual(r.summary,{});
 });
}
test('summary must match exact aggregate, approved copy, intended audience and lane',()=>{
 for(const change of [g=>g.ownerApproved=false,g=>g.side='sigil',g=>g.text.th='PRIVATE_TEXT',g=>g.audience='model']){
  const d=demoReviews(id,'public');change(d.summaries[0]);assert.deepEqual(total(d),{average:4.8,count:12,summary:{}});
 }
});
