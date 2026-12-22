import test from "node:test";
import assert from "node:assert/strict";
import { installReviewTestCoordinator } from "../public-model-review-test-coordinator.mjs";
import { handlePublicModelApplicationReviewRequest as handle, PUBLIC_MODEL_REVIEW_FIELDS as F, PUBLIC_MODEL_ASSET_FIELDS as A } from "../src/public-model-application-review.js";
import { handleMemberProfiles } from "../../member-pages-worker/src/member-profiles.js";
const owner={id:"per",role:"owner",auth_method:"credential"}, origin="https://mmdbkk.com";
const id="pma_jb_"+"a".repeat(32), model="rec12345678901234", asset="pmua_jb_"+"d".repeat(32);
const transfer="jbc_"+"a".repeat(32), hash="b".repeat(64);
const api=origin+"/v1/admin/model-applications/";
function setup(){
 const p={application_source:"job_board",job_board_transfer_id:transfer,admission_round:"R2",share_profile_consent:true,
  shortlist_review:{presentation_id:"b".repeat(32),finalization_id:"c".repeat(32),finalized_at:"2026-12-19T02:00:00Z",photos:[{slot:1,sha256:hash}]}};
 const f={[F.applicationId]:id,[F.nickname]:"Demo",[F.applicationType]:"public_model",[F.reviewStatus]:"accepted",[F.intakeStatus]:"approved",[F.canonicalModel]:[model],[F.payloadJson]:JSON.stringify(p)};
 const a={[A.assetId]:asset,[A.applicationId]:id,[A.bucket]:"mmd-private-public-model-uploads",[A.objectKey]:"public-model/v1/job-board/"+transfer+"/1-"+hash+".jpg",
  [A.kind]:"photo",[A.contentType]:"image/jpeg",[A.uploadStatus]:"attached",[A.reviewStatus]:"approved"};
 const read=url=>Response.json({records:[{id:"recFixture",fields:String(url).includes("tblEhg3dsFzPERpNQ")?a:f}]});
 const env=installReviewTestCoordinator({AIRTABLE_BASE_ID:"test",AIRTABLE_API_KEY:"test",AIRTABLE_HTTP:{fetch:req=>read(req.url)},
  AIRTABLE_FETCH:async(url,init)=>{if(init.method==="PATCH")Object.assign(f,JSON.parse(init.body).fields);return read(url)}});
 const save=(channel,extra={},actor=owner)=>handle(new Request(api+id+"/travel-publication",{method:"POST",headers:{origin},body:JSON.stringify({id,model,asset,version:"",confirm_travel:true,channel,...extra})}),env,actor);
 const members=async()=> (await (await handleMemberProfiles(new Request(origin+"/member/api/liff/profiles"),env,{
  readSession:async()=>({lineUserId:"test"}),readEntitlement:async()=>({source_status:"verified",fail_closed:true,capability_state:{active:["public_member"]}})})).json()).items;
 return {save,members,f,a,env};
}
test("MY MMD alone works with no website permission, replay fails and withdrawal hides it",async()=>{
 const {save,members,f,a}=setup();
 assert.equal((await save("web")).status,409);
 assert.equal((await save("member")).status,409);
 const response=await save("member",{permission:"fixture"});assert.equal(response.status,200);
 assert.equal(f[F.publicProfileApproved],false);
 assert.equal((await members()).length,1);
 a[A.objectKey]=a[A.objectKey].replace(hash,"e".repeat(64));assert.equal((await members()).length,0);
 assert.equal((await save("r2")).status,409);
 assert.equal((await save("r2",{version:(await response.json()).version})).status,200);
 assert.equal(JSON.parse(f[F.payloadJson]).mmd_member_profile,undefined);
});
test("owner only, category and exact approved asset enforced",async()=>{
 const {save,f,env}=setup();
 assert.equal((await save("member",{},{})).status,403);
 assert.equal((await save("member",{confirm_travel:false,permission:"ok"})).status,409);
 assert.equal((await save("member",{asset:"wrong",permission:"ok"})).status,409);
 const queue=async()=> (await (await handle(new Request(api+"curated-travel"),env,owner)).json()).items;
 assert.deepEqual((await queue())[0].photos,[asset]);
 f[F.category]="Standard";assert.equal((await queue()).length,0);
 assert.equal((await save("member",{permission:"ok"})).status,409);
});
test("website and both preserve existing public approval gates",async()=>{
 const {save,f,members}=setup();
 Object.assign(f,{fldFm1ouEn5TlyLUo:true,fldEkwim5KmCjA4rg:["male"],fldUMJEUVK3GNmomA:true,fldsD2K6T1UGyggvp:"granted",
 fld8M8tXWQsDpsouB:"2026-12-19T02:00:00Z",fldbI0gUNjwtIUXd2:"mmd-public-promo-consent-v1-20260922",fldB5TqIGAOvF01uj:"mmd_model",
 fldQgqdiVPTMRfawj:["everyday_companion"],[F.approvedRoles]:["everyday_companion"],[F.bookingMode]:"curated"});
 const result=await save("web");assert.equal(result.status,200);assert.equal(f[F.publicProfileApproved],true);assert.equal((await members()).length,0);
 assert.equal((await save("both",{permission:"fixture",version:(await result.json()).version})).status,200);
 assert.equal((await members()).length,1);assert.equal(f[F.publicProfileApproved],true);
});
test("owner page renders a valid script",async()=>{
 const page=origin+"/internal/admin/model-applications?view=curated-travel";
 assert.equal((await handle(new Request(page),{},{})).status,403);
 const html=await (await handle(new Request(page),{},owner)).text();
 assert.match(html,/Curated Travel Models/);
 new Function(html.split("<script>")[1].split("</script>")[0]);
});

test("Per Rename is private, persisted with the channel, and editable without changing the source name",async()=>{
 const {save,env,f,members}=setup();
 const queue=async()=> (await (await handle(new Request(api+"curated-travel"),env,owner)).json()).items[0];
 const saved=await (await save("member",{permission:"fixture",per_rename:"  คิว 7  "})).json();
 assert.equal(saved.per_rename,"คิว 7");
 assert.equal((await queue()).per_rename,"คิว 7");
 assert.equal(f[F.nickname],"Demo");
 assert.equal((await members())[0].display_name,"Demo");
 assert.equal((await save("r2",{per_rename:"overwrite"})).status,409);
 const legacy=await (await save("r2",{version:saved.version})).json();
 assert.equal(legacy.per_rename,"คิว 7");
 await new Promise(resolve=>setTimeout(resolve,3));
 assert.equal((await save("r2",{version:legacy.version,per_rename:""})).status,200);
 assert.equal((await queue()).per_rename,"");
});
test("owner-only Per Rename validates before writing and is never displayed for another Model",async()=>{
 const {save,f,env}=setup();
 const original=f[F.payloadJson];
 for(const per_rename of [null,{},42,"x".repeat(81),"a\nb"]){
   assert.equal((await save("r2",{per_rename})).status,400);
   assert.equal(f[F.payloadJson],original);
 }
 assert.equal((await save("r2",{per_rename:"private"},{})).status,403);
 assert.equal((await save("r2",{per_rename:"private"})).status,200);
 f[F.canonicalModel]=["recABCDEFGHIJKLMN"];
 assert.equal((await (await handle(new Request(api+"curated-travel"),env,owner)).json()).items[0].per_rename,"");
});

for (const category of ['travel','extreme']) {
 test('Curated Job Board '+category+' requires explicit member approval, matching category and original photo',async()=>{
  const {save,members,f,a,env}=setup();
  f[F.category]=category;
  const grant={category,confirm_travel:false,permission:'owner review',per_rename:'private alias'};
  if(category==='extreme'){
    assert.equal((await save('member',{...grant,category:'travel'})).status,409);
    assert.equal((await save('both',grant)).status,409);
  }
  assert.equal((await members()).length,0);
  const response=await save('member',grant);
  assert.equal(response.status,200);
  const list=await members();
  assert.equal(list.length,1);
  assert.equal(list[0].display_name,'Demo');
  assert.ok(!JSON.stringify(list).includes('private alias'));
  f[F.category]=category==='travel'?'extreme':'travel';
  assert.equal((await members()).length,0);
  f[F.category]=category;
  const {jobBoardGallery}=await import('../../member-pages-worker/src/member-profiles.js');
  env.PUBLIC_MODEL_UPLOADS_R2={head:async()=>({}),get:async()=>new Blob(['tampered'])};
  assert.deepEqual(await jobBoardGallery(env,async key=>key===model),[{id:model,name:'Demo'}]);
  assert.deepEqual(await jobBoardGallery(env,async()=>false),[]);
  assert.equal((await jobBoardGallery(env,async()=>true,model)).status,404);
  assert.equal((await save('r2',{...grant,version:(await response.json()).version})).status,200);
  assert.deepEqual(await jobBoardGallery(env,async()=>true),[]);
 });
}

for(const category of ['travel','extreme']){
 test(category+' rejects a successful write response when storage loses the member grant',async()=>{
  const {env,save,f}=setup();
  f[F.category]=category;
  const original=env.AIRTABLE_FETCH;
  let patches=0;
  env.AIRTABLE_FETCH=async(url,init)=>{
   const response=await original(url,init);
   if(init.method==='PATCH'){
    patches++;
    const payload=JSON.parse(f[F.payloadJson]);
    delete payload.mmd_member_profile;
    f[F.payloadJson]=JSON.stringify(payload);
   }
   return response;
  };
  const response=await save('member',{permission:'verified',confirm_travel:false,category});
  assert.equal(patches,1);
  assert.equal(response.status,409);
  assert.equal((await response.json()).error,'save_unverified');
 });
}
test('reject category drift from Extreme to Travel before writing',async()=>{
 const {save,f}=setup();
 f[F.category]='travel';
 const before=f[F.payloadJson];
 assert.equal((await save('member',{permission:'verified',category:'extreme',confirm_travel:false})).status,409);
 assert.equal(f[F.payloadJson],before);
});

test("owner UI accepts only verified saves for the selected publication",async()=>{
 const page=origin+"/internal/admin/model-applications?view=curated-travel";
 const html=await (await handle(new Request(page),{},owner)).text();
 const js=html.split("<script>")[1].split("</script>")[0];
 const apiFn=js.slice(js.indexOf("async function api("),js.indexOf("function statusClass("));
 const verifyFn=js.slice(js.indexOf("function verifiedTravelSave("),js.indexOf("async function travelView("));
 const check=new Function("fetch","body",apiFn+verifyFn+';return api("/test").then(result=>verifiedTravelSave(result,body))');
 assert.match(js,/if\(!verifiedTravelSave\(result,body\)\)throw/);
 for(const category of ["travel","extreme"]){
  const {f,save}=setup();
  f[F.category]=category;
  const body={id,model,category,asset,version:"",channel:"member"};
  const saved=await (await save("member",{category,confirm_travel:false,permission:"fixture"})).json();
  assert.equal(await check(async()=>Response.json(saved),body),true);
  assert.equal(await check(async()=>new Response("<html>Login</html>"),body),false);
  for(const change of [{verified:false},{model:"other"},{asset:"other"},{channel:"web"},{version:""}]){
   assert.equal(await check(async()=>Response.json({...saved,...change}),body),false);
  }
 }
});

for (const choice of ["travel","extreme"]) {
 test("owner explicitly categorizes an unlabelled R2 member photo as "+choice,async()=>{
  const {save,f,members,env}=setup();
  const request={category:"unknown",selected_category:choice,confirm_travel:choice==="travel",permission:"fixture"};
  assert.equal((await save("member",{...request,permission:""})).status,409);
  assert.equal((await save("member",{...request,asset:"other"})).status,409);
  if(choice==="extreme"){
   assert.equal((await save("both",request)).status,409);
   assert.equal((await save("member",{...request,confirm_travel:true})).status,409);
  }
  assert.equal(JSON.parse(f[F.payloadJson]).mmd_member_profile,undefined);
  const result=await (await save("member",request)).json();
  assert.equal(result.verified,true);
  assert.equal(result.category,choice);
  const queue=await (await handle(new Request(api+"curated-travel"),env,owner)).json();
  assert.equal(queue.items[0].category,choice);
  assert.equal(queue.items[0].asset,asset);
  assert.equal((await members()).length,1);
  assert.equal((await save("member",{...request,version:result.version})).status,409);
  assert.equal((await save("r2",{category:choice,version:result.version,confirm_travel:false})).status,200);
  assert.equal((await members()).length,0);
 });
}
test("category picker cannot override classified or previously confirmed applications",async()=>{
 const {save,f}=setup();
 const request={permission:"fixture",selected_category:"extreme",confirm_travel:false};
 f[F.category]="travel";
 assert.equal((await save("member",{...request,category:"travel"})).status,409);
 delete f[F.category];
 const first=await (await save("member",{permission:"fixture"})).json();
 assert.equal((await save("member",{...request,category:"unknown",version:first.version})).status,409);
});
