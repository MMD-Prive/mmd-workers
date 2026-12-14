import test from "node:test";
import assert from "node:assert/strict";
import {handleShortlist,hash} from "../src/index.js";
import worker from "../src/worker.js";
import {handlePublicJobBoardV2Request,createJobRecord} from "../../public-access-worker/src/public-job-board-v2.js";
import {handleByYourRequestAdmin,checkCuratedRequestActive} from "../../admin-worker/src/by-your-request-admin.js";
const ORIGIN="https://mmdbkk.com", COOKIE="mmd_admin_gate_v1=fixture.owner.credential";
const OWNER="/v1/admin/model-selections/curated", GUEST="/v1/partner/model-selections/curated";
const RECORD="recAAAAAAAAAAAAAA",CLIENT="recBBBBBBBBBBBBBB",OTHER="recCCCCCCCCCCCCCC",REQUEST="req_0123456789abcdef";
const jpeg=new Uint8Array([255,216,255,224,0,1,2,3,255,217]),webp=new TextEncoder().encode("RIFF0000WEBPfixture-preview");
class Bucket {
  rows=new Map(); serial=0;
  async get(key){const v=this.rows.get(key);if(!v)return null;return {...v,size:v.bytes.length,body:new Response(v.bytes).body,json:async()=>JSON.parse(new TextDecoder().decode(v.bytes)),text:async()=>new TextDecoder().decode(v.bytes)};}
  async put(key,value,options={}){const old=this.rows.get(key);if(options.onlyIf?.etagDoesNotMatch==="*"&&old||options.onlyIf?.etagMatches&&options.onlyIf.etagMatches!==old?.etag)return null;const v={key,bytes:typeof value==="string"?new TextEncoder().encode(value):new Uint8Array(value),etag:String(++this.serial),httpMetadata:options.httpMetadata||{},customMetadata:options.customMetadata||{}};this.rows.set(key,v);return {etag:v.etag};}
  async list({prefix="",limit=1000}={}){return {objects:[...this.rows.values()].filter(v=>v.key.startsWith(prefix)).slice(0,limit),truncated:false};}
}
async function fixture(){
  const bucket=new Bucket(),source=new Bucket(),sourceHash=await hash(jpeg),root="public-job-board/v2/";
  const requestPayload={schema:"mmd_customer_request_v1",request_type:"your_request",request_id:REQUEST,canonical_client_id:CLIENT,line_user_id:"U"+"a".repeat(32),status:"received",model:{display_name:"หาโมเดลใหม่ตามสเปก",audience:"public",reason:"คำขอหาโมเดลใหม่ สเปก พิธีกร งบรวม 12,000 บาท วันเวลา 2030-12-15 18:00 (Asia/Bangkok) ย่าน สาทร"}};
  const job=createJobRecord({id:"JOB-TEST-CURATED",world:"public",listing_kind:"recruitment",status:"published",brief:"งานทดสอบ"});
  await source.put(root+"jobs/"+job.id+".json",JSON.stringify(job));
  const rows=["APP-FIRST","APP-SECOND"].map((application_ref,i)=>({schema:"mmd_public_job_board_v2.application",job_id:job.id,application_ref,submission_status:"submitted",workflow_status:"candidate_pending_owner",applicant:{nickname:"Original"+i,line_id:"do-not-expose-line",phone:"do-not-expose-phone",age:27,height_cm:180,share_profile_consent:true},uploads:[{slot:1,content_type:"image/jpeg",sha256:sourceHash}]}));
  const saveRow=async row=>source.put(root+"applications/"+job.id+"/"+row.application_ref+".json",JSON.stringify(row));
  for(const row of rows)await saveRow(row);
  const sourceEnv={PUBLIC_ACCESS_EVIDENCE:source,PUBLIC_JOB_BOARD_SIGNING_SECRET:"local-fixture-signing-secret-at-least-32",INTERNAL_TOKEN:"fixture-owner"};
  const adminEnv={AIRTABLE_API_KEY:"fixture",AIRTABLE_BASE_ID:"fixture",AIRTABLE_HTTP:{fetch:async()=>Response.json({id:RECORD,fields:{payload_json:JSON.stringify(requestPayload)}})}};
  const env={SHORTLIST_STORE:bucket,IMAGES:{input:()=>({transform:()=>({output:async()=>({response:()=>new Response(webp,{headers:{"content-type":"image/webp"}})})})})},PUBLIC_JOB_BOARD_SOURCE:{fetch:req=>handlePublicJobBoardV2Request(req,sourceEnv)},ADMIN:{fetch:async req=>{
    const url=new URL(req.url);
    if(url.hostname==="curated-selection-admin.internal")return checkCuratedRequestActive(req,adminEnv);
    assert.equal(req.headers.get("cookie"),COOKIE);
    if(url.pathname==="/v1/admin/compcards/config")return Response.json({ok:true,drive_roots:[]});
    if(url.pathname==="/v1/admin/my-mmd/your-request")return handleByYourRequestAdmin(req,adminEnv,{id:"owner-fixture",role:"owner"});
    if(url.pathname.endsWith("/candidates"))return Response.json({ok:true,job,candidates:rows,next_cursor:null});
    if(url.pathname.endsWith("/media/1"))return new Response(jpeg,{headers:{"content-type":"image/jpeg"}});
    return Response.json({ok:false},{status:404});
  }}};
  const owner=(input,method="POST")=>handleShortlist(new Request(ORIGIN+OWNER+(method==="GET"?"?record_id="+RECORD:""),{method,headers:{cookie:COOKIE,...(method==="POST"?{origin:ORIGIN,"content-type":"application/json"}:{})},...(method==="POST"?{body:JSON.stringify(input)}:{})}),env);
  const member=(action,extra={},client=CLIENT)=>handleShortlist(new Request("https://curated-selection.internal/__internal/curated-selection",{method:"POST",headers:{"content-type":"application/json","x-mmd-service-caller":"member-pages-worker"},body:JSON.stringify({action,client_id:client,request_id:REQUEST,...extra})}),env);
  const guest=(id,token,action,extra)=>handleShortlist(new Request(ORIGIN+GUEST+"/"+id+"/"+action,{method:extra?"POST":"GET",headers:{authorization:"Bearer "+token,...(extra?{origin:ORIGIN,"content-type":"application/json"}:{})},...(extra?{body:JSON.stringify(extra)}:{})}),env);
  const specs=rows.map((r,i)=>({job_id:job.id,application_ref:r.application_ref,slots:[1],display_name:"Model "+i,reviewed:true,guest_share:i===0,guest_consent_reference:i===0?"owner-consent-fixture":""}));
  const generate=(candidates=specs)=>owner({action:"generate",record_id:RECORD,candidates});
  return {bucket,source,env,sourceEnv,adminEnv,requestPayload,job,rows,specs,saveRow,owner,member,guest,generate};
}
test("owner generates exact approved images, member chooses, friend sees only consented model and returns separate feedback",async()=>{
  const f=await fixture();
  const noReview=await f.generate([{...f.specs[0],reviewed:false}]);assert.equal(noReview.status,400);
  const noGuestConsent=await f.generate([{...f.specs[0],guest_consent_reference:""}]);assert.equal(noGuestConsent.status,400);
  const created=await f.generate();assert.equal(created.status,201,await created.clone().text());
  const ownerItem=(await created.json()).item;assert.equal(ownerItem.models.length,2);
  assert.equal((await f.generate()).status,409);
  const response=await f.member("view");assert.equal(response.status,200,await response.clone().text());const view=await response.json();
  assert.equal(view.models.length,2);assert.equal(view.models[0].guestShare,true);assert.equal(view.models[1].guestShare,false);
  assert.doesNotMatch(JSON.stringify(view),/do-not-expose|canonical_client_id|application_ref|sourceHash|consent-fixture/);
  assert.equal((await f.member("view",{},OTHER)).status,404);
  const media=await f.member("media",{photo_id:view.models[0].photos[0].id});assert.equal(media.status,200);assert.equal(media.headers.get("content-type"),"image/webp");
  assert.equal((await f.member("share",{model_ids:[view.models[1].id]})).status,403);
  const selection={model_ids:[view.models[1].id],revision:view.revision,operation_id:"fixture-operation-000001",note:"primary"};
  assert.equal((await f.member("select",selection)).status,200);
  assert.equal((await (await f.member("select",selection)).json()).duplicate,true);
  const share=await f.member("share",{model_ids:[view.models[0].id]});assert.equal(share.status,200,await share.clone().text());
  const {url}=await share.json(),params=new URLSearchParams(new URL(url).hash.slice(1)),id=params.get("p"),token=params.get("g");
  assert.match(token,/^[A-Za-z0-9_-]{43}$/);
  const guestView=await (await f.guest(id,token,"view")).json();assert.equal(guestView.models.length,1);assert.equal(guestView.models[0].id,view.models[0].id);
  assert.equal("selection" in guestView,false);assert.equal("canShare" in guestView,false);
  assert.equal((await f.guest(id,token,"media/"+view.models[1].photos[0].id)).status,404);
  assert.equal((await f.guest(id,token,"select",{model_ids:[view.models[0].id]})).status,404);
  assert.equal((await f.guest(id,token,"feedback",{model_ids:[view.models[0].id],note:"friend"})).status,200);
  const summary=await (await f.member("list",{request_ids:[REQUEST]})).json();
  assert.deepEqual(summary.items[0].selected_names,["Model 1"]);assert.equal(summary.items[0].friend_feedback_count,1);
  const after=await (await f.member("view")).json();assert.deepEqual(after.selection.modelIds,[view.models[1].id]);assert.equal(after.friendFeedback[0].note,"friend");
  const stored=await (await f.bucket.get("partner-shortlists/v1/curated/records/"+id+".json")).json();
  assert.ok(!JSON.stringify(stored).includes(token));
  assert.equal((await f.owner({action:"revoke",record_id:RECORD})).status,200);
  assert.equal((await f.guest(id,token,"view")).status,410);
  assert.equal((await f.member("view")).status,410);
});
test("current source consent and request closure revoke future access; private and callback are excluded",async()=>{
  const f=await fixture();
  assert.equal((await f.generate()).status,201);
  const view=await (await f.member("view")).json();
  const share=await (await f.member("share",{model_ids:[view.models[0].id]})).json(),p=new URLSearchParams(new URL(share.url).hash.slice(1));
  f.rows[0].applicant.share_profile_consent=false;await f.saveRow(f.rows[0]);
  assert.equal((await f.member("view")).status,409);
  assert.equal((await f.guest(p.get("p"),p.get("g"),"view")).status,409);
  f.rows[0].applicant.share_profile_consent=true;await f.saveRow(f.rows[0]);
  f.requestPayload.status="closed";assert.equal((await f.guest(p.get("p"),p.get("g"),"view")).status,410);
  const second=await fixture();second.requestPayload.model.audience="private";assert.equal((await second.generate()).status,403);
  second.requestPayload.model.audience="public";second.rows[0].application_kind="direct_contact";await second.saveRow(second.rows[0]);
  assert.equal((await second.generate([second.specs[0]])).status,409);
});
test("guest page remains a blank protected shell and public internal RPC is denied",async()=>{
  const f=await fixture();
  const page=await worker.fetch(new Request(ORIGIN+"/partner/models?curated=guest"),f.env),html=await page.text();
  assert.equal(page.status,200);assert.match(html,/CURATED SELECTION/);assert.match(html,/nonce=/);
  assert.doesNotMatch(html,/Original0|do-not-expose/);
  assert.doesNotThrow(()=>new Function(html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]));
  assert.equal((await handleShortlist(new Request(ORIGIN+"/__internal/curated-selection",{method:"POST",headers:{"content-type":"application/json",origin:ORIGIN,"x-mmd-service-caller":"member-pages-worker"},body:JSON.stringify({action:"view",client_id:CLIENT,request_id:REQUEST})}),f.env)).status,404);
  const ownerForbidden=await handleByYourRequestAdmin(new Request(ORIGIN+"/v1/admin/my-mmd/your-request?presentation_record="+RECORD),f.adminEnv,{id:"admin",role:"admin"});
  assert.equal(ownerForbidden.status,403);
});
