// Curated Selection extends the existing Partner Shortlist storage/preview
// machinery. Never treat a callback inquiry as an approved profile.
const REQ = /^req_[A-Za-z0-9_-]{12,80}$/;
const REC = /^rec[A-Za-z0-9]{14}$/;
const REF = /^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/;
const ID = /^[a-f0-9]{32}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const PREFIX = "partner-shortlists/v1/curated/";
const OWNER = "/v1/admin/model-selections/curated";
const GUEST = "/v1/partner/model-selections/curated";
const INTERNAL = "/__internal/curated-selection";
const PUBLIC_PAGE = "/partner/models";
const MAX_MODELS = 12;
const MAX_PHOTOS = 20;
const MAX_GUESTS = 10;
const DAY = 86400000;
const REVIEWABLE = new Set(["candidate_pending_owner", "owner_approved", "bound_after_owner_review", "new_candidate"]);
const MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const key = id => PREFIX + "records/" + id + ".json";
const photoKey = (id, photo) => PREFIX + "previews/" + id + "/" + photo;
const now = () => new Date().toISOString();
const json = (data, status=200) => Response.json(data, {status, headers: {"cache-control":"private, no-store","x-content-type-options":"nosniff","x-robots-tag":"noindex,nofollow,noarchive","referrer-policy":"no-referrer"}});
const fail = (code,status=400) => {throw Object.assign(new Error(code),{code,status});};
const clean = (value,max) => typeof value==="string" ? value.trim().slice(0,max) : "";
const number = (value,min,max) => Number.isInteger(value)&&value>=min&&value<=max ? value : null;
const safeIds = (value,max) => {
  if(!Array.isArray(value)||!value.length||value.length>max||value.some(x=>typeof x!=="string"||!ID.test(x))||new Set(value).size!==value.length) fail("invalid_selection");
  return value;
};
const active = value => value.state==="active" && Date.parse(value.expiresAt)>Date.now();
const memberUrl = requestId => PUBLIC_PAGE+"?curated=member#r="+encodeURIComponent(requestId);
export function isCuratedPath(path,host) {
  return path===OWNER || path.startsWith(OWNER+"/") || path.startsWith(GUEST+"/") || (host==="curated-selection.internal"&&path===INTERNAL);
}
export async function handleCurated(request,env,h) {
  try {
    const url=new URL(request.url),path=url.pathname.replace(/\/+$/,"");
    if(path===INTERNAL&&url.hostname==="curated-selection.internal") {
      if(request.method!=="POST"||request.headers.get("x-mmd-service-caller")!=="member-pages-worker") fail("service_auth_required",403);
      return await memberAction(await h.body(request),env,h);
    }
    h.checkOrigin(request);
    if(url.searchParams.has("t")||url.searchParams.has("token")||url.searchParams.has("g")) fail("token_header_required",400);
    if(path===OWNER||path.startsWith(OWNER+"/")) return await ownerAction(request,env,h);
    if(path.startsWith(GUEST+"/")) return await guestAction(request,env,h,path.slice(GUEST.length+1).split("/"));
    fail("not_found",404);
  } catch(error){return json({ok:false,error:error.code||"curated_unavailable"},error.status||503);}
}
async function idFor(h,clientId,requestId){
  if(!REC.test(clientId||"")||!REQ.test(requestId||"")) fail("invalid_request_scope");
  return (await h.hash("curated-selection:"+clientId+":"+requestId)).slice(0,32);
}
async function read(env,h,id,required=true){
  if(!ID.test(id||""))fail("not_found",404);
  const obj=await h.store(env).get(key(id));
  if(!obj){if(required)fail("not_found",404);return null;}
  const value=await obj.json();
  if(value?.schema!=="mmd_curated_presentation_v1"||value.id!==id||value.audience!=="public"||!REC.test(value.recordId||"")||!REC.test(value.clientId||"")||!REQ.test(value.requestId||"")||!Array.isArray(value.models)||!Array.isArray(value.guests)||!Array.isArray(value.receipts)||!Number.isInteger(value.revision))fail("record_unavailable",503);
  return {value,etag:obj.etag};
}
async function save(env,h,entry,next){
  next={...next,revision:entry.value.revision+1,updatedAt:now()};
  if(!await h.store(env).put(key(next.id),JSON.stringify(next),{onlyIf:{etagMatches:entry.etag},httpMetadata:{contentType:"application/json"}}))fail("revision_conflict",409);
  return next;
}
async function assertSources(env,value,models=value.models){
  if(!env.PUBLIC_JOB_BOARD_SOURCE?.fetch)fail("source_authority_unavailable",503);
  const response=await env.PUBLIC_JOB_BOARD_SOURCE.fetch(new Request("https://public-job-board.internal/__internal/job-board/curated-source-check",{
    method:"POST",headers:{"content-type":"application/json","x-mmd-service-caller":"partner-shortlist-worker"},
    body:JSON.stringify({audience:value.audience,candidates:models.map(m=>({job_id:m.jobId,application_ref:m.applicationRef,photos:m.photos.map(p=>({slot:p.slot,sha256:p.sourceHash}))}))}),signal:AbortSignal.timeout(15000)
  }));
  const data=await response.json().catch(()=>null);
  if(!response.ok||data?.ok!==true)fail(response.status===409?"source_review_required":"source_authority_unavailable",response.status===409?409:503);
}
async function assertRequestActive(env,value){
  if(!env.ADMIN?.fetch)fail("request_authority_unavailable",503);
  const response=await env.ADMIN.fetch(new Request("https://curated-selection-admin.internal/__internal/admin/curated-request-check",{
    method:"POST",headers:{"content-type":"application/json","x-mmd-service-caller":"partner-shortlist-worker"},
    body:JSON.stringify({record_id:value.recordId,request_id:value.requestId,canonical_client_id:value.clientId}),signal:AbortSignal.timeout(10000)
  }));
  const data=await response.json().catch(()=>null);
  if(!response.ok||data?.ok!==true)fail(response.status===409||response.status===404?"link_closed":"request_authority_unavailable",response.status===409||response.status===404?410:503);
}
async function ownerScope(request,env,h,cookie,recordId){
  if(!REC.test(recordId||""))fail("invalid_request_scope");
  const response=await h.adminFetch(request,env,"/v1/admin/my-mmd/your-request?presentation_record="+encodeURIComponent(recordId),cookie);
  const data=await response.json().catch(()=>null);
  if(!response.ok||data?.ok!==true||data.request?.record_id!==recordId)fail("request_scope_unavailable",response.status===403?403:409);
  const scope=data.request;
  if(scope.audience!=="public")fail("private_presentation_policy_required",403);
  if(!REC.test(scope.canonical_client_id||"")||!REQ.test(scope.request_id||""))fail("invalid_request_scope",409);
  return scope;
}
async function candidate(request,env,h,cookie,spec){
  if(!REF.test(spec.job_id||"")||!REF.test(spec.application_ref||"")||spec.reviewed!==true||!Array.isArray(spec.slots)||!spec.slots.length||spec.slots.length>4||spec.slots.some(x=>!Number.isInteger(x)||x<1||x>8)||new Set(spec.slots).size!==spec.slots.length)fail("photo_review_required");
  let cursor="",row=null,job;
  const seen=new Set();
  for(let page=0;page<100;page++){
    const query=new URLSearchParams({page:"1",...(cursor?{cursor}:{})});
    const response=await h.adminFetch(request,env,"/v1/admin/jobs/broadcast/"+encodeURIComponent(spec.job_id)+"/candidates?"+query,cookie);
    const data=await response.json().catch(()=>null);
    if(!response.ok||data?.ok!==true||data.job?.id!==spec.job_id||!Array.isArray(data.candidates))fail("candidate_source_unavailable",503);
    job=data.job;
    row=data.candidates.find(a=>a.application_ref===spec.application_ref);
    if(row)break;
    if(data.next_cursor===null)break;
    cursor=data.next_cursor;
    if(!cursor||seen.has(cursor))fail("candidate_source_unavailable",503);
    seen.add(cursor);
  }
  if(!row||job.public?.world!=="public"||job.public?.listing_kind!=="recruitment"||!["published","closed"].includes(job.status)||row.job_id!==job.id||row.application_kind==="direct_contact"||row.submission_status!=="submitted"||!REVIEWABLE.has(row.workflow_status)||row.applicant?.share_profile_consent!==true)fail("candidate_not_eligible",409);
  // The owner attests each selected photo was visually checked for private
  // text/contacts and approved for THIS request. Guest sharing is separate.
  const guestConsent=clean(spec.guest_consent_reference,160);
  if(spec.guest_share===true&&!guestConsent)fail("guest_consent_reference_required");
  const label=clean(spec.display_name,80);
  if(!label)fail("reviewed_display_name_required");
  const selected=spec.slots.map(slot=>{
    const u=row.uploads?.find(x=>x.slot===slot);
    if(!u||!MIME.has(u.content_type)||!DIGEST.test(u.sha256||""))fail("photo_not_approved",409);
    return {slot,sourceHash:u.sha256,sourceType:u.content_type};
  });
  return {id:h.randomId(),jobId:job.id,applicationRef:row.application_ref,name:label,
    age:number(row.applicant.age,18,100),height:number(row.applicant.height_cm,120,230),weight:number(row.applicant.weight_kg,35,250),
    reviewedAt:now(),guestShare:spec.guest_share===true,guestConsentReference:guestConsent,photos:selected};
}
function projection(value,models=value.models){
  return {id:value.id,revision:value.revision,expiresAt:value.expiresAt,models:models.map(m=>({id:m.id,name:m.name,age:m.age,height:m.height,weight:m.weight,photos:m.photos.map(p=>({id:p.id}))}))};
}
function summary(value){
  return {request_id:value.requestId,presentation_id:value.id,expires_at:value.expiresAt,presentation_url:memberUrl(value.requestId),
    selected_names:(value.selection?.modelIds||[]).map(id=>value.models.find(m=>m.id===id)?.name).filter(Boolean),
    selected_count:value.selection?.modelIds?.length||0,friend_feedback_count:value.guests.filter(g=>g.feedback).length};
}
function ownerProjection(value){
  return {...summary(value),state:value.state,revision:value.revision,
    selected:value.selection||null,
    guests:value.guests.filter(g=>g.feedback).map(g=>({feedback:g.feedback,createdAt:g.createdAt})),models:value.models.map(m=>({id:m.id,name:m.name,job_id:m.jobId,application_ref:m.applicationRef,slots:m.photos.map(p=>p.slot),guest_share:m.guestShare}))};
}
async function ownerAction(request,env,h){
  const cookie=await h.requireOwner(request,env);
  const url=new URL(request.url);
  if(url.pathname.replace(/\/+$/,"")!==OWNER)fail("not_found",404);
  const input=request.method==="GET"?{action:"inspect",record_id:url.searchParams.get("record_id")}:await h.body(request);
  const scope=await ownerScope(request,env,h,cookie,input.record_id);
  const id=await idFor(h,scope.canonical_client_id,scope.request_id),existing=await read(env,h,id,false);
  if(input.action==="inspect")return json({ok:true,item:existing?ownerProjection(existing.value):null});
  if(request.method!=="POST")fail("method_not_allowed",405);
  if(input.action==="revoke"){
    if(!existing)fail("not_found",404);
    const next=existing.value.state==="revoked"?existing.value:await save(env,h,existing,{...existing.value,state:"revoked",guests:[]});
    return json({ok:true,item:ownerProjection(next)});
  }
  if(input.action!=="generate")fail("invalid_action");
  if(existing)fail("presentation_already_exists",409);
  if(!Array.isArray(input.candidates)||!input.candidates.length||input.candidates.length>MAX_MODELS)fail("invalid_candidates");
  const total=input.candidates.reduce((n,x)=>n+(Array.isArray(x?.slots)?x.slots.length:0),0);
  if(total>MAX_PHOTOS||new Set(input.candidates.map(x=>x?.job_id+":"+x?.application_ref)).size!==input.candidates.length)fail("invalid_candidates");
  const models=[];
  for(const spec of input.candidates)models.push(await candidate(request,env,h,cookie,spec));
  const value={schema:"mmd_curated_presentation_v1",id,recordId:scope.record_id,clientId:scope.canonical_client_id,requestId:scope.request_id,audience:"public",state:"active",revision:1,createdAt:now(),updatedAt:now(),expiresAt:new Date(Date.now()+3*DAY).toISOString(),models,guests:[],selection:null,receipts:[]};
  await assertRequestActive(env,value);
  await assertSources(env,value);
  for(const m of models){
    for(const p of m.photos){
      const path="/v1/admin/jobs/broadcast/"+encodeURIComponent(m.jobId)+"/candidates/"+encodeURIComponent(m.applicationRef)+"/media/"+p.slot;
      const res=await h.adminFetch(request,env,path,cookie);
      if(!res.ok||(res.headers.get("content-type")||"").split(";")[0]!==p.sourceType)fail("photo_source_unavailable",503);
      const data=await h.bytes(res.body,10*1024*1024);
      if(await h.hash(data)!==p.sourceHash)fail("photo_source_changed",409);
      h.checkImage(data,p.sourceType);
      const preview=await h.makePreview(env,data);
      p.id=h.randomId();p.preview=preview.metadata;
      if(!await h.store(env).put(photoKey(id,p.id),preview.data,{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"image/webp"},customMetadata:{sha256:p.preview.sha256,presentation_id:id}}))fail("preview_store_conflict",409);
    }
  }
  await assertRequestActive(env,value);
  await assertSources(env,value);
  if(!await h.store(env).put(key(id),JSON.stringify(value),{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}}))fail("presentation_already_exists",409);
  return json({ok:true,item:ownerProjection(value)},201);
}
async function media(env,h,value,models,photoId){
  const photo=models.flatMap(m=>m.photos).find(p=>p.id===photoId);
  if(!photo)fail("not_found",404);
  const obj=await h.store(env).get(photoKey(value.id,photo.id));
  if(!obj||obj.httpMetadata?.contentType!=="image/webp"||obj.size!==photo.preview.bytes||obj.customMetadata?.sha256!==photo.preview.sha256||obj.customMetadata?.presentation_id!==value.id)fail("preview_unavailable",503);
  const data=await h.bytes(obj.body,2*1024*1024);
  if(await h.hash(data)!==photo.preview.sha256)fail("preview_unavailable",503);
  return new Response(data,{headers:{"content-type":"image/webp","cache-control":"private,no-store","x-content-type-options":"nosniff","x-robots-tag":"noindex,noarchive","content-disposition":"inline"}});
}
async function memberAction(input,env,h){
  if(!REC.test(input.client_id||""))fail("invalid_request_scope");
  if(input.action==="list"){
    if(!Array.isArray(input.request_ids)||input.request_ids.length>50||input.request_ids.some(x=>!REQ.test(x)))fail("invalid_request_scope");
    const items=[];
    for(const requestId of [...new Set(input.request_ids)]){
      const entry=await read(env,h,await idFor(h,input.client_id,requestId),false);
      if(entry&&active(entry.value)&&entry.value.clientId===input.client_id&&entry.value.requestId===requestId){
        // A stale or withdrawn photo must not be projected as a ready option.
        try{await assertSources(env,entry.value);items.push(summary(entry.value));}
        catch(error){if(error.status!==409)throw error;items.push({request_id:requestId,state:"review_required",selected_count:0,friend_feedback_count:0});}
      }
    }
    return json({ok:true,items});
  }
  const id=await idFor(h,input.client_id,input.request_id),entry=await read(env,h,id),value=entry.value;
  if(value.clientId!==input.client_id||value.requestId!==input.request_id||!active(value))fail("link_closed",410);
  await assertRequestActive(env,value);
  await assertSources(env,value);
  if(input.action==="view"){
    const view=projection(value);
    view.models=view.models.map(m=>({...m,guestShare:value.models.find(x=>x.id===m.id).guestShare===true}));
    return json({ok:true,...view,selection:value.selection,canShare:value.models.some(m=>m.guestShare),
      friendFeedback:value.guests.filter(g=>g.feedback).map(g=>({modelIds:g.feedback.modelIds,note:g.feedback.note,submittedAt:g.feedback.submittedAt}))});
  }
  if(input.action==="media")return media(env,h,value,value.models,input.photo_id);
  if(input.action==="select"){
    const ids=safeIds(input.model_ids,MAX_MODELS),note=clean(input.note,1000),operation=clean(input.operation_id,100);
    if(!/^[A-Za-z0-9_-]{16,100}$/.test(operation)||ids.some(id=>!value.models.some(m=>m.id===id)))fail("invalid_selection");
    const fingerprint=await h.hash(JSON.stringify({ids,note}));
    const old=value.receipts.find(r=>r.operation===operation);
    if(old){if(old.fingerprint!==fingerprint)fail("idempotency_conflict",409);return json({ok:true,receipt_id:old.id,duplicate:true});}
    if(input.revision!==value.revision)fail("revision_conflict",409);
    if(value.receipts.length>=100)fail("submission_limit",429);
    const receipt={id:h.randomId(),operation,fingerprint};
    const next=await save(env,h,entry,{...value,selection:{modelIds:ids,note,submittedAt:now(),receiptId:receipt.id},receipts:[...value.receipts,receipt]});
    return json({ok:true,receipt_id:receipt.id,revision:next.revision});
  }
  if(input.action==="share"){
    const ids=safeIds(input.model_ids,MAX_MODELS);
    if(ids.some(id=>!value.models.some(m=>m.id===id&&m.guestShare)))fail("guest_consent_required",403);
    if(value.guests.length>=MAX_GUESTS)fail("share_limit",429);
    const token=h.randomToken(),guest={id:h.randomId(),tokenHash:await h.hash(token),modelIds:ids,createdAt:now(),expiresAt:new Date(Math.min(Date.parse(value.expiresAt),Date.now()+DAY)).toISOString(),feedback:null};
    await save(env,h,entry,{...value,guests:[...value.guests,guest]});
    return json({ok:true,url:"https://mmdbkk.com"+PUBLIC_PAGE+"?curated=guest#p="+value.id+"&g="+token,expires_at:guest.expiresAt});
  }
  fail("invalid_action");
}
async function guestAction(request,env,h,parts){
  const [id,action,photoId]=parts;
  const auth=request.headers.get("authorization")||"";
  if(!auth.startsWith("Bearer ")||!TOKEN.test(auth.slice(7)))fail("invalid_link",401);
  const entry=await read(env,h,id),value=entry.value;
  const hash=await h.hash(auth.slice(7)),guest=value.guests.find(g=>g.tokenHash===hash);
  if(!active(value)||!guest||Date.parse(guest.expiresAt)<=Date.now())fail("link_closed",410);
  const models=value.models.filter(m=>m.guestShare&&guest.modelIds.includes(m.id));
  if(!models.length)fail("link_closed",410);
  await assertRequestActive(env,value);
  await assertSources(env,value,models);
  if(action==="view"&&parts.length===2&&request.method==="GET")return json({ok:true,...projection(value,models),expiresAt:guest.expiresAt,feedback:guest.feedback});
  if(action==="media"&&parts.length===3&&request.method==="GET")return media(env,h,value,models,photoId);
  if(action==="feedback"&&parts.length===2&&request.method==="POST"){
    const input=await h.body(request),ids=safeIds(input.model_ids,MAX_MODELS),note=clean(input.note,1000);
    if(ids.some(id=>!models.some(m=>m.id===id)))fail("invalid_selection");
    const fingerprint=await h.hash(JSON.stringify({ids,note}));
    if(guest.feedback){if(guest.feedback.fingerprint!==fingerprint)fail("feedback_already_submitted",409);return json({ok:true,duplicate:true});}
    const feedback={modelIds:ids,note,fingerprint,submittedAt:now()};
    await save(env,h,entry,{...value,guests:value.guests.map(g=>g.id===guest.id?{...g,feedback}:g)});
    return json({ok:true});
  }
  fail("not_found",404);
}
