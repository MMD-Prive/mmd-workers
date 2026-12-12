import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lab} from '../flush/lab.mjs';
import {connect} from './join.mjs';
import {seed,deposit} from './seed.mjs';
import {customerReviews,reviewPin} from '../vfinal/approved-reviews.mjs';
import {handleCustomerAftercare,writeOwnedCustomerAftercare} from '../../events-worker/src/customer-aftercare-v2.js';
import {readReviewRegistry} from '../vfinal/review-release.mjs';
import {demoReviews} from './ratings-data.mjs';
import {chosenRow} from '../flush/main-asset.mjs';

async function setup(side){
 const a=await lab(side);seed(a);
 const {x,key,ratings}=connect(a);
 assert.equal(a.approve(a.owner),200);assert.equal(await a.release(a.owner),200);
 const page='/my-mmd/?model_profile='+a.id,api='/api/member/app/model-profile?model='+key;
 const home='/my-mmd/home?view=discovery',full=home+'&new_model_photo='+a.id;
 const media='/my-mmd/profiles/media?id='+a.id+'&item=demo_opening&mode=media';
 const paid='/my-mmd/profiles/action?id='+a.id+'&op=portrait';
 const request=x.call,binding=a.profiles.get(a.id);
 const fields=x.inventory.record.fields;
 return {a,x,binding,fields,ratings,api,page,home,request,media,full,async denied(){
  for(const path of [api,page,full,full+'&variant=thumbnail',media]){
    assert.equal((await request(path)).status,404,path);
  }
  deposit(a);
  assert.equal((await request(paid,{method:'POST',headers:{'x-profile-preview':'1'}})).status,404);
  assert.doesNotMatch(await (await request(home)).text(),/data-curated-flush-photo=/);
 }};
}
// Exercise both actual intake paths. All storage, identity and HTTP are fakes.
for(const action of ['submit_private_review','submit_review','member-only']){
 test('aftercare | persist intake mode without accepting a browser-supplied grant: '+action,async()=>{
   const row=demoReviews('rec33333333333333','public').sessions[0],f=row.fields;
   const original=JSON.parse(f.customer_aftercare_json);
   delete original.customer_rating_consent;
   f.customer_aftercare_json=JSON.stringify({...original,review:null});
   const input={action,rating:5,token:'fixture-only',idempotency_key:'mock-approval-01',
     private_feedback_only:false,customer_rating_consent:{status:'granted'}};
   const env={AIRTABLE_API_KEY:'fake',AIRTABLE_BASE_ID:'mock',ALLOWED_ORIGINS:'https://mock.invalid',
     SESSION_COMPLETION_STATE:{get:async()=>null,put:async()=>({etag:'mock'})},
     PAYMENTS_HTTP:{fetch:async()=>Response.json({ok:true,role:'customer',session_id:f.session_id})},
     AIRTABLE_HTTP:{async fetch(req){
       if(req.method==='GET')return Response.json({records:[row]});
       assert.equal(req.method,'PATCH');
       const {fields}=await req.json();
       assert.deepEqual(Object.keys(fields),['customer_aftercare_json']);
       Object.assign(f,fields);return Response.json(row);
     }}};
   if(action==='member-only'){
     const result=await writeOwnedCustomerAftercare(env,f.session_id,{...input,action:'submit_review'},v=>v.id===row.id);
     assert.equal(result.reviewed,true);
   }else{
     const req=new Request('https://mock.invalid/v1/customer/session/aftercare',{method:'POST',
       headers:{origin:'https://mock.invalid'},body:JSON.stringify(input)});
     const res=await handleCustomerAftercare(req.clone(),env);
     assert.equal(res.status,201);
     const persisted=f.customer_aftercare_json;
     const retry=await handleCustomerAftercare(req,env);
     assert.equal(retry.status,200);
     assert.equal((await retry.json()).idempotent,true);
     assert.equal(f.customer_aftercare_json,persisted);
   }
   const saved=JSON.parse(f.customer_aftercare_json);
   assert.equal(saved.review.private_feedback_only,action!=='submit_review');
   assert.equal(saved.customer_rating_consent,undefined);
   assert.equal(saved.review.customer_rating_consent,undefined);
 });
}
for(const side of ['public','sigil']){
 const id=side==='public'?'rec33333333333333':'rec66666666666666';
 const expected=side==='public'?12:8;
 test(side+' | even a freshly issued Owner approval cannot replace customer consent',()=>{
   for(const [reason,change] of Object.entries({
     legacy:x=>{delete x.review.private_feedback_only;delete x.customer_rating_consent},
     private:x=>x.review.private_feedback_only=true,
     conflict:x=>x.review.privateFeedbackOnly=true,
     unmarked:x=>delete x.review.private_feedback_only,
     missing:x=>delete x.customer_rating_consent,
     revoked:x=>x.customer_rating_consent.status='revoked',
     withdrawn:x=>x.customer_rating_consent.revoked_at='2026-12-01T03:00:00Z',
     wrongPurpose:x=>x.customer_rating_consent.scope='model_only',
     wrongActor:x=>x.customer_rating_consent.by='owner',
     blank:x=>x.customer_rating_consent.receipt_id='',
     tooEarly:x=>x.customer_rating_consent.decided_at='2026-11-01T01:00:00Z',
     afterApproval:x=>x.customer_rating_consent.decided_at='2026-12-02T01:00:00Z',
     ...Object.fromEntries(['review_id','session_id','client_id','model_id','lane'].map(k=>
       [k,x=>x.customer_rating_consent[k]='other']))
   })){
     const d=demoReviews(id,side),s=d.sessions[0].fields,review=JSON.parse(s.customer_aftercare_json);
     change(review);s.customer_aftercare_json=JSON.stringify(review);
     d.evidence[0].fields.customer_review_sha256=reviewPin(id,side,d.evidence[0],s);
     const r=customerReviews(readReviewRegistry(d.sessions,d.evidence,d.snapshots),id,side);
     assert.equal(r.count,expected-1,reason);assert.deepEqual(r.summary,{},reason);
   }
 });
 test(side+' | only materialized evidence can count, regardless of matching and console permissions',()=>{
   for(const state of ['staged','matched','approved_for_console','approved_for_matching','needs_review',
     'error','ignored','approved','unknown','',null,undefined,'materialized']){
     const d=demoReviews(id,side);
     for(const e of d.evidence)e.fields.review_status=state;
     const r=customerReviews(d,id,side);
     if(state==='materialized')assert.equal(r.count,expected);
     else assert.equal(r,null,String(state));
   }
 });
 test(side+' | unrelated notes do not disqualify a review, conflicting review rows do',()=>{
   const d=demoReviews(id,side),before=customerReviews(d,id,side);
   const second=structuredClone(d.evidence[0]);second.id='other-row';
   d.evidence.push(second);
   for(const type of ['client_spec','trust_note','risk_note','other','client_review','service_feedback']){
     second.fields.evidence_type=type;
     const r=customerReviews(readReviewRegistry(d.sessions,d.evidence,d.snapshots),id,side);
     if(['client_review','service_feedback'].includes(type)){
       assert.equal(r.count,expected-1);assert.deepEqual(r.summary,{});
     }else assert.deepEqual(r,before);
   }
 });
 test(side+' | revoke a summary in either order, including incomplete decisions and cached snapshots',async()=>{
   const {ratings:d,request,api,page}=await setup(side);
   const approved=d.snapshots[0],oldText=d.summaries[0].text.th;
   const revoked={fields:{...approved.fields,customer_review_status:'revoked',customer_review_decided_at:'2026-12-02T01:00:00Z'}};
   for(const rows of [[approved,revoked],[revoked,approved],[approved,{fields:{...revoked.fields,customer_review_sha256:''}}]]){
     assert.deepEqual(customerReviews(readReviewRegistry(d.sessions,d.evidence,rows),id,side).summary,{});
   }
   for(const patch of [{snapshot_scope:'internal'},{Model:['other']},{customer_review_lane:side==='public'?'private_model':'public_model'}]){
     const other={fields:{...revoked.fields,...patch}};
     assert.equal(customerReviews(readReviewRegistry(d.sessions,d.evidence,[approved,other]),id,side).summary.th,oldText);
   }
   d.snapshots.push(revoked);
   const out=(await (await request(api)).json()).items[0].reviews;
   assert.equal(out.count,expected);assert.deepEqual(out.summary,{});
   const html=await (await request(page)).text();
   assert.match(html,/class="stars"/);assert.ok(!html.includes(oldText));
   d.snapshots.pop();approved.fields.customer_review_status='revoked';
   assert.deepEqual(customerReviews(d,id,side).summary,{});
 });
 test(side+' | ambiguous revocations block only implicated summaries in either order',()=>{
   const d=demoReviews(id,side),approved=d.snapshots[0],before=customerReviews(d,id,side);
   const revoke={...approved.fields,customer_review_status:'revoked'};
   delete revoke.customer_review_lane; // An empty Airtable select is omitted.
   const linked={...revoke,Model:['other',id],customer_review_lane:approved.fields.customer_review_lane};
   const read=rows=>customerReviews(readReviewRegistry(d.sessions,d.evidence,rows),id,side);
   for(const fields of [revoke,{...revoke,customer_review_lane:'needs_review'},linked,
     {...linked,customer_review_sha256:''},{...revoke,Model:[id,'other']},{...revoke,Model:[]}]){
     for(const rows of [[approved,{fields}],[{fields},approved]]){
       assert.deepEqual(read(rows),{...before,summary:{}});
     }
   }
   const opposite=side==='public'?'private_model':'public_model';
   for(const fields of [{...linked,customer_review_lane:opposite},{...revoke,Model:['other']},
     {...linked,Model:['other','third']},{...revoke,snapshot_scope:'internal'},
     {...revoke,Model:[],customer_review_sha256:'0'.repeat(64)}]){
     assert.deepEqual(read([approved,{fields}]),before);
   }
   assert.deepEqual(read([{fields:{...linked,customer_review_status:'approved'}}]).summary,{});
 });
 test(side+' | ambiguous revocation invalidates cached text on API and profile but keeps stars',async()=>{
   const {ratings:d,request,api,page}=await setup(side);
   const original=customerReviews(d,id,side),fields=d.snapshots[0].fields;
   for(const change of [{customer_review_lane:''},{Model:[id,'other']}]){
     d.snapshots.push({fields:{...fields,...change,customer_review_status:'revoked'}});
     assert.deepEqual((await (await request(api)).json()).items[0].reviews,{...original,summary:{}});
     for(const lang of ['th','en','zh']){
       const res=await request(page+'&lang='+lang);assert.equal(res.status,200);
       const html=await res.text();
       assert.match(html,/class="stars"/);assert.ok(!html.includes(original.summary[lang]));
     }
     d.snapshots.pop();
   }
 });
 test(side+' | multi-session reviews quarantine every linked job, unrelated notes do not',()=>{
   const d=demoReviews(id,side),before=customerReviews(d,id,side);
   const [first,second]=d.sessions.map(s=>s.id);
   const read=rows=>customerReviews(readReviewRegistry(d.sessions,rows,d.snapshots),id,side);
   const remaining=read(d.evidence.slice(2));
   assert.equal(remaining.count,expected-2);
   for(const type of ['client_review','service_feedback','client_spec','trust_note']){
     const row={id:'mock-multi',fields:{evidence_type:type,'Related Session':[second,first]}};
     const want=['client_review','service_feedback'].includes(type)?remaining:before;
     assert.deepEqual(read([row,...d.evidence]),want);
     assert.deepEqual(read([...d.evidence,row]),want);
   }
   const withLinks=links=>read([...d.evidence,{id:'mock-extra',fields:{evidence_type:'client_review','Related Session':links}}]);
   assert.deepEqual(withLinks([first,'unknown']),read(d.evidence.slice(1)));
   assert.deepEqual(withLinks([first,first]),read(d.evidence.slice(1)));
   assert.deepEqual(withLinks(['other','unknown']),before);
   assert.equal(withLinks(d.sessions.map(s=>s.id)),null);
 });
 test(side+' | API and profile reflect held sessions and recover after correcting links',async()=>{
   const {ratings:d,request,api,page}=await setup(side);
   const before=customerReviews(d,id,side),links=d.sessions.slice(0,2).map(s=>s.id);
   d.evidence.push({id:'mock-multi',fields:{evidence_type:'service_feedback','Related Session':links}});
   const get=async()=>(await (await request(api)).json()).items[0].reviews;
   const reduced=await get();
   assert.equal(reduced.count,expected-2);assert.deepEqual(reduced.summary,{});
   const html=await (await request(page)).text();
   assert.ok(html.includes('class="review-count">'+(expected-2)+' '));
   assert.ok(!html.includes(before.summary.th));
   d.evidence.pop();assert.deepEqual(await get(),before);
 });
 test(side+' | changed consent receipt invalidates the old pin, withdrawal hides all rating UI',async()=>{
   const {ratings:d,request,api,page}=await setup(side);
   const s=d.sessions[0].fields,first=JSON.parse(s.customer_aftercare_json);
   first.customer_rating_consent.receipt_id+='-new';s.customer_aftercare_json=JSON.stringify(first);
   const reduced=customerReviews(d,id,side);
   assert.equal(reduced.count,expected-1);assert.deepEqual(reduced.summary,{});
   for(const row of d.sessions){
     const v=JSON.parse(row.fields.customer_aftercare_json);
     v.customer_rating_consent.status='revoked';row.fields.customer_aftercare_json=JSON.stringify(v);
   }
   assert.equal((await (await request(api)).json()).items[0].reviews,null);
   const res=await request(page);assert.equal(res.status,200);
   assert.doesNotMatch(await res.text(),/class="stars"|class="review-count"|mock-consent-|PRIVATE_TEXT/);
 });
 for(const [label,change] of Object.entries({
  'duplicate primary':rows=>rows[1].fields.asset_role='profile_main',
  'no primary':rows=>rows[0].fields.asset_role='profile_candidate',
  'wrong primary':rows=>{rows[0].fields.asset_role='gallery_candidate';rows[2].fields.asset_role='profile_main'},
  'wrong owner':rows=>rows[0].fields.Model=['recWrongOwner00001'],
  'ambiguous owner':rows=>rows[0].fields.Model.push('recWrongOwner00001'),
  'duplicated media':rows=>rows[1].fields.media_id=rows[0].fields.media_id,
  'revoked release':rows=>rows[0].fields.review_status='rejected',
  'stale receipt':rows=>rows[0].fields['MMD — Model Review Requests']=['different']
 })){
  test(side+' | close all customer paths for '+label,async()=>{
   const {a,binding,denied}=await setup(side);change(binding.assets);await denied();
   const before=structuredClone(a.entry);
   assert.ok([409,422].includes((await a.save('demo_opening',['premium'])).status));
   assert.deepEqual(a.entry,before);
  });
 }
 test(side+' | exact primary, switch twice, unchanged release, reject stale writes',async()=>{
  const {a,binding}=await setup(side);
  const start=await a.receipt(),original=chosenRow(binding,a.entry.main);
  assert.equal(original.fields.media_id,a.asset.media_id);
  for(const name of ['demo_opening','demo_ask','demo_dash']){
    assert.equal((await a.save(name,['premium'])).status,303);
    assert.equal(binding.assets.filter(r=>r.fields.asset_role==='profile_main').length,1);
    assert.equal(chosenRow(binding,name).fields.asset_role,'profile_main');
    assert.equal((await a.receipt()).first_visible_at,start.first_visible_at);
    assert.equal((await a.save('demo_ask',['vip'],0)).status,409);
    assert.equal(a.entry.main,name);
  }
 });
 test(side+' | revoked replacement cannot fall back to original',async()=>{
   const {a,binding,denied}=await setup(side);
   assert.equal((await a.save('demo_opening',['premium'])).status,303);
   const f=chosenRow(binding,a.entry.main).fields;
   if(side==='public')f.public_safe=false;
   else f['MMD — Model Review Requests']=[];
   await denied();
 });
 test(side+' | reverse link, folder and account are mandatory',async()=>{
  const {fields,denied,x}=await setup(side);
  const link='MMD — Model Media Assets',ids=fields[link];
  fields[link]=ids.slice(1);await denied();
  fields[link]=[...ids,ids[0]];await denied();
  fields[link]=ids;fields.folder_name='';await denied();
  x.identity.member_profile.membership_status='suspended';
  assert.equal((await x.call('/my-mmd/home')).status,403);
 });
 test(side+' | optional descriptions stay empty and never replace access checks',async()=>{
   const {request,page,api,fields,a,denied}=await setup(side);
   const missing=['public_province','public_nationality','customer_lane','height_cm','weight_kg','body_type','skin_tone'];
   const snapshot={...fields};
   for(const key of missing){
     delete fields[key];const r=await request(page);assert.equal(r.status,200,key);
     assert.equal(((await r.text()).match(/<dd>/g)||[]).length,7,key);
     fields[key]=snapshot[key];
   }
   for(const key of missing)delete fields[key];
   fields.orientation_label='gay';
   const r=await request(api);assert.equal(r.status,200);
   const model=(await r.json()).items[0];
   for(const k of ['customer_lane','nationality','province'])assert.equal(model.public_profile[k],'');
   const html=await (await request(page)).text();
   assert.equal((html.match(/<dd>/g)||[]).length,1);
   assert.doesNotMatch(html,/Straight|>Gay<|เชียงใหม่|กรุงเทพมหานคร|>ไทย</);
   a.member.hiddenModels=[a.id];await denied();
 });
 test(side+' | the four completion states and unknown values independently of permissions',()=>{
   for(const state of ['clear','resolved','pending_review','hold','approved','',null]){
    const d=demoReviews(id,side);for(const r of d.sessions)r.fields.completion_review_status=state;
    const got=customerReviews(d,id,side);
    if(['clear','resolved'].includes(state))assert.equal(got.count,expected);
    else assert.equal(got,null,String(state));
   }
 });
 test(side+' | permissions on the model dashboard never authorize customer publication',()=>{
    for(const patch of [{customer_review_status:'revoked'},{customer_review_status:''},
      {customer_review_sha256:''},{customer_review_decided_by:''},{customer_review_decided_at:'invalid'},
      {review_privacy_redaction_status:'blocked'},{privacy_level:'private'},{privacy_level:'boss_per_only'},
      {review_status:'ignored'},{evidence_type:'trust_note'}]){
      const d=demoReviews(id,side);
      for(const row of d.evidence)Object.assign(row.fields,patch,{review_model_visible:true,review_model_visible_text:'PRIVATE_TEXT'});
      assert.equal(customerReviews(d,id,side),null);
    }
 });
 test(side+' | summary blocked on revocation, copy change, duplicate approval, model or lane mismatch',()=>{
   const d=demoReviews(id,side),g=d.summaries[0];
   const fields={snapshot_scope:'customer_profile',Model:[id],customer_review_lane:side==='public'?'public_model':'private_model',
      customer_review_sha256:g.digest,customer_review_decided_by:'owner-mock',customer_review_decided_at:'2026-12-12T01:00:00Z',
      customer_review_status:'approved',customer_review_summary_th:g.text.th,customer_review_summary_en:g.text.en,
      customer_review_summary_zh:g.text.zh,model_visible_dashboard:true,dashboard_summary_th:'PRIVATE_TEXT'};
   const summary=(...rows)=>customerReviews(readReviewRegistry(d.sessions,d.evidence,rows.map(fields=>({fields}))),id,side).summary;
   assert.deepEqual(summary(fields),g.text);assert.deepEqual(summary(fields,fields),{});
   for(const patch of [{customer_review_status:'revoked'},{customer_review_summary_en:'CHANGED'},
     {Model:['recOther']},{customer_review_lane:'needs_review'},{snapshot_scope:'12m'},{customer_review_decided_at:null}]){
      assert.deepEqual(summary({...fields,...patch}),{});
   }
 });
}
