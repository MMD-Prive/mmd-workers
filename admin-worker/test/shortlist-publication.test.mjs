import {listApproved,readApprovedPhoto} from '../../shortlist-reader-worker/src/shortlist-reader.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {handlePublicModelApplicationReviewRequest as handle} from '../src/public-model-application-review.js';
import {jobBoardGallery} from '../../member-pages-worker/src/member-profiles.js';
import {recordsPrefix,decisionPrefix} from '../../shared/shortlist-publication.mjs';

const origin='https://mmdbkk.com', url=origin+'/v1/admin/model-applications/shortlist-publication';
const owner={id:'per',role:'owner',auth_method:'credential'};
const id='a'.repeat(32), model='rec12345678901234';
const linked={identity_class:'VERIFIED_LINE_MODEL',verified_model_record_id:model};
const hex=n=>n.toString(16).padStart(32,'0');
const hash=data=>createHash('sha256').update(data).digest('hex');
function setup(){
 const models=[], sources=new Map(), previews=new Map(), decisions=new Map();
 const item={schema:'mmd_curated_presentation_v2',id,state:'active',sourceJobId:'JOB1',revision:19,models};
 for(let i=1;i<=17;i++){
  const photos=[1,2].map(slot=>{
   const bytes=Buffer.from('preview-'+i+'-'+slot), photo=hex(i*10+slot);
   previews.set('partner-shortlists/v1/curated/previews/'+id+'/'+photo,bytes);
   return {id:photo,slot,sourceHash:hash('source-'+photo),sourceType:'image/jpeg',preview:{sha256:hash(bytes),bytes:bytes.length,contentType:'image/webp'}};
  });
  const applicationRef='APP'+i;
  models.push({id:hex(i),name:'Candidate '+i,jobId:'JOB1',reviewedAt:'2026-12-17T10:00:00Z',applicationRef,guestShare:true,photos});
  sources.set('public-job-board/v2/applications/JOB1/'+applicationRef+'.json',{
   schema:'mmd_public_job_board_v2.application',job_id:'JOB1',application_ref:applicationRef,
   submission_status:'submitted',workflow_status:'candidate_pending_owner',applicant:{share_profile_consent:true},
   uploads:photos.map(p=>({slot:p.slot,sha256:p.sourceHash,content_type:p.sourceType}))});
 }
 const record=recordsPrefix+id+'.json';
 const bucket={
  async list({prefix}){return {objects:(prefix===recordsPrefix?[record]:[...decisions.keys()]).map(key=>({key}))}},
  async get(key){
   if(key===record)return {json:async()=>structuredClone(item)};
   const bytes=previews.get(key);
   if(bytes)return {size:bytes.length,arrayBuffer:async()=>new Uint8Array(bytes).buffer};
   const d=decisions.get(key);
   return d?{etag:d.version,json:async()=>structuredClone(d)}:null;
  },
  async put(key,value,{onlyIf}){
   assert.ok(key.startsWith(decisionPrefix));
   const d=decisions.get(key);
   if(d?onlyIf.etagMatches!==d.version:onlyIf.etagDoesNotMatch!=='*')return null;
   decisions.set(key,JSON.parse(value));return {};
  }
 };
 const env={PRIVATE_MODEL_MEDIA:bucket,JOB_BOARD_COMPCARDS:{list:bucket.list,put:bucket.put,
   get:async key=>key.startsWith(decisionPrefix)?bucket.get(key):({json:async()=>sources.get(key)})},
  AIRTABLE_BASE_ID:'test',AIRTABLE_API_KEY:'test',
  AIRTABLE_FETCH:async(url,init)=>{
   assert.equal(init.method,'GET');
   assert.ok(url.endsWith('/Models/'+model));
   return Response.json({id:model,fields:{status:'active'}});
  },AIRTABLE_HTTP:{fetch:async()=>Response.json({records:[]})}};
 const read=(query='',actor=owner)=>handle(new Request(url+query),env,actor);
 const save=async(fields={},actor=owner,site=origin)=>{
  const fingerprint=(await (await read()).json()).items[0]?.fingerprint;
  return handle(new Request(url,{method:'POST',headers:{origin:site},
  body:JSON.stringify({fingerprint,presentation:id,revision:19,candidate:hex(1),photo:hex(12),permission:'test evidence',category:'travel',
    action:'approve',version:'',verified:true,...fields})}),env,actor);
 };
 const gallery=(allow=true,photo=null)=>jobBoardGallery(env,async key=>allow&&key===model,photo);
 return {env,read,save,gallery,decisions,previews,item,source:[...sources.values()][0]};
}
test('17 candidates without hiring finalization, owner only and CSRF checked',async()=>{
 const {read,save,decisions}=setup();
 assert.equal((await read('',{})).status,403);
 assert.equal((await save({},{})).status,403);
 assert.equal((await save({},owner,'https://other.example')).status,403);
 const data=await (await read()).json();
 assert.equal(data.items.length,17);
 assert.ok(data.items.every(x=>!x.verified&&x.photos.length===2));
 const query='?presentation='+id+'&candidate='+hex(1)+'&photo=';
 assert.equal((await read(query+hex(21))).status,404);
 assert.equal((await read(query+hex(11),{})).status,403);
 assert.equal(await (await read(query+hex(11))).text(),'preview-1-1');
 assert.equal(decisions.size,0);
});
for(const category of ['travel','extreme'])test(category+' held until explicit reapproval, visible and hidden, withdrawal',async()=>{
 const {save,source,gallery,item,decisions}=setup();
 const before=structuredClone(item);
 const pending=await (await save({category,verified:false})).json();
 assert.equal(pending.state,'pending');
 source.identity=linked;
 assert.deepEqual(await gallery(),[]);
 assert.equal((await gallery(true,model)).status,404);
 const result=await (await save({category,version:pending.version})).json();
 assert.equal(result.state,'approved');
 assert.equal([...decisions.values()][0].category,category);
 assert.deepEqual(await gallery(),[{id:model,name:'Candidate 1'}]);
 assert.equal(await (await gallery(true,model)).text(),'preview-1-2');
 assert.deepEqual(await gallery(false),[]);
 assert.equal((await gallery(false,model)).status,404);
 assert.equal((await save({category})).status,409);
 assert.equal((await save({action:'withdraw',version:result.version})).status,200);
 assert.deepEqual(await gallery(),[]);
 assert.equal((await gallery(true,model)).status,404);
 assert.deepEqual(item,before);
});
test('deny missing permission, stale revision, wrong photo, identity changes and corrupt bytes',async()=>{
 const {save,source,previews,decisions}=setup();
 source.identity=linked;
 for(const body of [{permission:' '},{revision:18},{category:'standard'},{photo:hex(21)},{verified:false}])
  assert.equal((await save(body)).status,409);
 for(const bytes of previews.values())bytes[0]=0;
 assert.equal((await save()).status,409);
 assert.equal(decisions.size,0);
});
test('recheck source consent, owner binding, reviewed hash and presentation revocation on every open',async()=>{
 const {save,source,gallery,item}=setup();
 source.identity=linked;
 assert.equal((await save()).status,200);
 for(const [obj,key,value] of [[source.applicant,'share_profile_consent',false],[source,'identity',{}],[source.uploads[1],'sha256','bad'],[item,'state','revoked']]){
  const old=obj[key];obj[key]=value;
  assert.deepEqual(await gallery(),[]);
  assert.equal((await gallery(true,model)).status,404);
  obj[key]=old;
 }
});

test('an identity swap between preview and save requires a fresh owner review',async()=>{
 const {read,source,save,decisions}=setup();
 source.identity=linked;
 const {fingerprint}=(await (await read()).json()).items[0];
 source.identity={...linked,verified_model_record_id:'rec00000000000000'};
 assert.equal((await save({fingerprint})).status,409);
 assert.equal(decisions.size,0);
});

test('admin rechecks the verified link in Models before approval, ignoring client model IDs',async()=>{
 const {env,read,save,source,decisions}=setup();
 source.identity=linked;
 const row=(await (await read()).json()).items[0];
 assert.ok(row.verified);
 for(const record of [{id:'rec00000000000000',fields:{status:'active'}},{id:model,fields:{status:'blocked'}},null]){
  env.AIRTABLE_FETCH=async()=>Response.json(record);
  assert.equal((await save({model,fingerprint:row.fingerprint})).status,409);
  assert.equal(decisions.size,0);
 }
});

for(const category of ['travel','extreme']) test(category+' through LINE member API: list, detail, photo and revocation',async()=>{
 const {handleMemberFlushDiscovery}=await import('../../member-pages-worker/src/member-flush-discovery.js');
 const {env,save,source,decisions}=setup();
 source.identity=linked;
 assert.equal((await save({category})).status,200);
 const admin={...env};
 delete env.JOB_BOARD_COMPCARDS;
 env.APPROVED_SHORTLIST={listApproved:id=>listApproved(admin,id),
  readApprovedPhoto:(id,v)=>readApprovedPhoto(admin,id,v)};
 const bucket=env.PRIVATE_MODEL_MEDIA, original=bucket.list;
 bucket.list=options=>options.prefix==='new-model-production/v1/main-photo-releases/'?
  {objects:[],truncated:false}:original(options);
 bucket.head=async()=>null;
 const fields={status:'active',client_visibility_status:'approved',approved_client_visibility:'standard',
  sales_layer:'public',access_folder:category,'MMD Public Category':category,
  customer_discovery_policy_json:JSON.stringify({schema_version:'model_customer_discovery_v1',
   require_verified_customer:true,blocked_member_refs:[],customer_tiers:['premium'],minimum_earned_points:50,
   blocked_contacts:[{kind:'phone',ref:'a'.repeat(64)}]})};
 env.AIRTABLE_HTTP={fetch:async req=>{
  assert.equal(req.method,'GET');
  assert.ok(req.url.endsWith('/Models/'+model));
  return Response.json({id:model,fields});
 }};
 const viewer={memberRef:hash('member'),tiers:['premium'],earnedPoints:50,contactRefs:{phone:[]}};
 let current=viewer;
 const session={lineUserId:'U'+'1'.repeat(32),memberId:'member_1',memberExists:true};
 const deps={readSession:async()=>session,verifyBinding:async()=>({ok:true,memberId:'member_1'}),
  readEntitlement:async()=>({source_status:'verified',fail_closed:true,capability_state:{active:['public_member']}}),
  buildViewer:async()=>current};
 const base=origin+'/member/api/liff/flush-profiles';
 const call=(suffix='',overrides={})=>handleMemberFlushDiscovery(new Request(base+suffix),env,{...deps,...overrides});
 const photo='/'+model+'/photo';
 assert.equal((await call('',{readSession:async()=>null})).status,401);
 assert.equal((await call(photo,{verifyBinding:async()=>({ok:true,memberId:'other'})})).status,403);
 assert.equal((await call(photo+'?tier=premium')).status,400);
 const list=await (await call()).json();
 assert.equal(list.items.length,1);
 assert.equal(list.items[0].image_url,base.slice(origin.length)+photo+'?scope=public');
 assert.ok(!JSON.stringify(list).includes('test evidence'));
 assert.equal((await call('/'+model)).status,200);
 assert.equal(await (await call(photo)).text(),'preview-1-2');
 for(current of [{...viewer,tiers:['standard']},{...viewer,earnedPoints:49},{...viewer,contactRefs:{phone:['a'.repeat(64)]}}]){
  assert.deepEqual((await (await call()).json()).items,[]);
  assert.equal((await call(photo)).status,404);
 }
 current=viewer;
 fields['MMD Public Category']=category==='travel'?'Extreme':'Travel';
 assert.equal((await call(photo)).status,404);
 fields['MMD Public Category']=category;
 let checks=0;
 assert.equal((await call(photo,{readSession:async()=>++checks===1?session:null})).status,401);
 assert.equal(checks,2);
 const originalGet=bucket.get;
 bucket.get=async key=>{
  const data=await originalGet(key);
  if(key.includes('/previews/'))decisions.clear();
  return data;
 };
 assert.equal((await call(photo)).status,404);
});

test('named reader returns only allowed fields and never accepts an R2 key or stale grant',async()=>{
 const {env,source,save,decisions}=setup();
 source.identity=linked;
 const {version}=await (await save()).json();
 const rows=await listApproved(env);
 assert.equal(rows.length,1);
 assert.deepEqual(Object.keys(rows[0]).sort(),['at','category','id','name','version']);
 assert.equal(rows[0].id,model);
 assert.equal(await readApprovedPhoto(env,model,'wrong'),null);
 for (const invalid of ['../records/',decisionPrefix,{},[model],recordsPrefix+id+'.json']) {
  assert.deepEqual(await listApproved(env,invalid),[]);
  assert.equal(await readApprovedPhoto(env,invalid,version),null);
 }
 assert.equal(new TextDecoder().decode(await readApprovedPhoto(env,model,version)),'preview-1-2');
 decisions.clear();
 assert.equal(await readApprovedPhoto(env,model,version),null);
 assert.deepEqual(await listApproved(env),[]);
});
