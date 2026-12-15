import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';
import { handleByYourRequestAdmin } from '../../admin-worker/src/by-your-request-admin.js';
import { jobBoardCandidateReview } from '../../admin-worker/src/job-board-candidate-review.js';

const ORIGIN='https://mmdbkk.com', RECORD='recAAAAAAAAAAAAAA', CLIENT='recBBBBBBBBBBBBBB';
const MID='1'.repeat(32), PID='a'.repeat(32), NOW=Date.parse('2030-12-15T05:00:00Z');
async function until(check) { for(let i=0;i<200;i++){if(check())return;await new Promise(r=>setTimeout(r,5));}assert.ok(check(),'DOM state did not settle'); }
function field(root,text){const label=[...root.querySelectorAll('label')].find(x=>x.querySelector('span')?.textContent===text);assert.ok(label,text);return label.querySelector('input,textarea,select');}
function button(root,text){const el=[...root.querySelectorAll('button')].find(x=>x.textContent===text);assert.ok(el,text);return el;}
async function ownerDom({closed=false,item=null,matches=[{job_id:'JOB-ONE',application_ref:'APP-ONE',nickname:'Model A',media_slots:[1],rank:1}],jobs=null,sourceJob=null,sourceReason=null,failOnce=null,hash=''}={}) {
 // Exercise the real server-rendered bootstrap before hydrating the owner UI.
 // The former fixture passed an empty environment and relied on the browser
 // fetching a synthetic queue; that no longer represents the first page.
 const serverReads=[],browserQueueReads=[];
 const payload={schema:'mmd_customer_request_v1',request_id:'req_0123456789abcdef',request_type:'your_request',source:'my_mmd_liff',canonical_client_id:CLIENT,created_at:'2030-12-14T00:00:00Z',status:closed?'closed':'received',model:{display_name:'หาโมเดลใหม่ตามสเปก',audience:'public',reason:'คำขอหาโมเดลใหม่ สเปก พิธีกร งบรวม 10,000 บาท วันเวลา 2030-12-15 18:00 (Asia/Bangkok) ย่าน สาทร'},identity_evidence:[],evidence_ids:[]};
 if(sourceReason)payload.model.reason=sourceReason;
 if(sourceJob)Object.assign(payload,{source:'owner_job_board',source_job_id:sourceJob,line_user_id:'U'+'b'.repeat(32),archival:false,quota_exempt:true,visibility:'internal_only',
  owner_assignment:{confirmed:true,actor_id:'owner-fixture',confirmed_at:payload.created_at,per_rename:'Client fixture',identity_index_record_id:'recDDDDDDDDDDDDDD',identity_source_record_id:'recEEEEEEEEEEEEEE',job_updated_at:payload.created_at,job_brief_revision:1,operation_id:'00000000-0000-4000-8000-000000000001',request_fingerprint:'a'.repeat(64)}});
 const env={AIRTABLE_API_KEY:'fixture-key',AIRTABLE_BASE_ID:'appFixture',AIRTABLE_HTTP:{async fetch(url,init={}){
  assert.equal(init.method||'GET','GET');
  const u=new URL(url),table=decodeURIComponent(u.pathname.split('/').at(-1));
  serverReads.push(table);
  if(table==='MMD — Console Inbox'){
   assert.match(u.searchParams.get('filterByFormula')||'',/mmd_customer_request_v1/);
   return Response.json({records:[{id:RECORD,fields:{payload_json:JSON.stringify(payload)}}]});
  }
  if(table==='tblwn6I9VWie5d7Ui')return Response.json({records:[]});
  if(table==='tblVv58TCbwh5j1fS')return Response.json({records:[{id:CLIENT,fields:{'Client Name':'ลูกค้าทดสอบ'}}]});
  throw Error('unexpected server read '+table);
 }}};
 const response=await handleByYourRequestAdmin(new Request(ORIGIN+'/internal/admin/my-mmd/your-request'),env,{id:'owner',role:'owner'});
 assert.equal(response.status,200);
 const html=await response.text();
 const bootstrap=JSON.parse(html.match(/<script id="request-initial-data" type="application\/json">([\s\S]*?)<\/script>/)[1]);
 assert.equal(bootstrap.ok,true,JSON.stringify(bootstrap));
 assert.equal(bootstrap.items.length,1);
 assert.equal(bootstrap.items[0].canonical_client_id,CLIENT);
 assert.equal(bootstrap.items[0].source_job_id,sourceJob);
 assert.equal(Boolean(bootstrap.items[0].sourcing),!closed);
 assert.equal(serverReads.filter(table=>table==='MMD — Console Inbox').length,1);
 const board=!!sourceJob;
 const boardJob=board?{...(jobs?.find(j=>j.id===sourceJob)||{id:sourceJob,status:'published',public:{world:'public',listing_kind:'job',title:'งานคัดสรร'}}),updated_at:payload.created_at}:null;
 const source=bootstrap.items[0].sourcing;
 const boardBinding=board?{record_id:RECORD,request_id:payload.request_id,canonical_client_id:CLIENT,per_rename:'Client fixture',source_job_id:sourceJob,status:payload.status,
  url:'/internal/admin/my-mmd/your-request?q='+payload.request_id,curated_source:source?{spec:source.spec,budget:source.budget,start:source.start,area:source.area}:null}:null;
 const boardCandidates=matches.map(m=>({job_id:sourceJob,application_ref:m.application_ref,submission_status:'submitted',workflow_status:'candidate_pending_owner',
  applicant:{nickname:m.nickname,share_profile_consent:true},uploads:(m.presentation_photo_slots||[]).map(slot=>({slot,kind:'photo',content_type:'image/webp',sha256:'a'.repeat(64)}))}));
 const calls=[],errors=[],matchReads=[];let generated=null;
 const console=new VirtualConsole();console.on('jsdomError',error=>errors.push(error.message));
 const dom=new JSDOM(board?jobBoardCandidateReview():html,{url:ORIGIN+(board?'/internal/admin/jobs/job-board?job_id='+sourceJob:'/internal/admin/my-mmd/your-request'+hash),runScripts:'dangerously',virtualConsole:console,beforeParse(window){
  window.confirm=()=>true;
  window.Date.now=()=>NOW;
  window.fetch=async (url,init={})=>{
   const u=new URL(url,ORIGIN),body=init.body?JSON.parse(init.body):null;
   if(board&&u.pathname==='/v1/admin/jobs/broadcast/'+sourceJob+'/candidates')return Response.json({ok:true,job:boardJob,candidates:boardCandidates,next_cursor:null});
   if(board&&u.pathname==='/v1/admin/my-mmd/your-request'&&u.searchParams.get('owner_job')===sourceJob)return Response.json({ok:true,job:{...boardJob,eligible:true},binding:boardBinding});
   if(u.pathname==='/v1/admin/jobs/broadcast')return Response.json({ok:true,jobs:jobs||[{id:'JOB-ONE',status:'published',public:{world:'public',listing_kind:'recruitment',title:'งานคัดสรร'}}],next_cursor:null});
   if(u.pathname==='/v1/admin/my-mmd/your-request'&&u.searchParams.has('match_record')){assert.equal(u.searchParams.get('match_record'),RECORD);matchReads.push(u.searchParams.get('job'));return Response.json({ok:true,matches,next_cursor:null});}
   if(u.pathname==='/v1/admin/my-mmd/your-request'){browserQueueReads.push(u.href);return Response.json(bootstrap);}
   assert.equal(u.pathname,'/v1/admin/model-selections/curated');calls.push(body||{action:'inspect'});
   if(!body)return Response.json({ok:true,item});
   if(failOnce===body.action||failOnce?.action===body.action){const failure=typeof failOnce==='string'?{error:'temporary_unavailable',status:503}:failOnce;failOnce=null;return Response.json({ok:false,error:failure.error},{status:failure.status});}
   if(body.action==='reissue')return Response.json({ok:true,item:{...item,state:'active',can_reissue:false,revision:3}});
   if(body.action==='generate'){
    generated=body;item={presentation_id:PID,state:'active',request_active:true,can_prepare_candidates:true,expires_at:'2030-12-18T05:00:00Z',selectionVersion:1,jobSchedule:body.job_schedule?{date:body.job_schedule.date,time:body.job_schedule.time,endTime:body.job_schedule.end_time||null,timeZone:'Asia/Bangkok',source:'owner'}:null,deadlines:{friendSelectionAt:body.deadlines?.friend_selection_at,customerReturnAt:body.deadlines?.customer_return_at},revisionRounds:{used:0,limit:2,pending:null},brief:body.brief,models:body.candidates.map((c,i)=>({id:(i+1).toString(16).repeat(32),name:c.display_name,job_id:c.job_id,application_ref:c.application_ref,slots:c.slots})),participants:body.participants.map((p,i)=>({id:String(i+3).repeat(32),...p,status:'pending',revision:0,response:null})),summary:{total:body.participants.length,submitted:0,pending:body.participants.length,ranking:[]}};
    return Response.json({ok:true,item,invitations:item.participants.map((p,i)=>({participant_id:p.id,label:p.label,url:ORIGIN+'/partner/models?curated=selection#p='+PID+'&u='+p.id+'&t='+String.fromCharCode(65+i).repeat(43)}))});
   }
   if(body.action==='append_volume'){
    assert.equal(body.selection_version,item.selectionVersion);
    assert.equal(item.can_append_volume,true);
    assert.equal(body.remove_model_ids,undefined);
    item={...item,can_append_volume:false,selectionVersion:item.selectionVersion+1,models:[...item.models,...body.candidates.map(c=>({volume:2,id:'9'.repeat(32),name:c.display_name,job_id:c.job_id,application_ref:c.application_ref,slots:c.slots}))]};
    return Response.json({ok:true,item,receipt_id:'appended'});
   }
   if(body.action==='prepare_candidates'){
    assert.equal(body.selection_version,item.selectionVersion);assert.match(body.operation_id,/^[a-f0-9-]{36}$/);
    assert.equal(item.can_prepare_candidates,true);
    item={...item,selectionVersion:item.selectionVersion+1,models:[...item.models.filter(m=>!(body.remove_model_ids||[]).includes(m.id)),...body.candidates.map((c,i)=>({id:(item.models.length+i+1).toString(16).repeat(32),name:c.display_name,job_id:c.job_id,application_ref:c.application_ref,slots:c.slots}))]};
    return Response.json({ok:true,item,receipt_id:'prepared'});
   }
   if(body.action==='rotate_link'){
    const p=item.participants.find(p=>p.id===body.participant_id);assert.ok(p);
    return Response.json({ok:true,item,invitations:[{participant_id:p.id,label:p.label,url:ORIGIN+'/partner/models?curated=selection#p='+PID+'&u='+p.id+'&t='+'Z'.repeat(43)}]});
   }
   if(body.action==='attach_payment'){item={...item,payment:{session_id:body.session_id,model_ids:body.payable_model_ids,reviewed_at:'2030-12-15T00:00:00Z'}};return Response.json({ok:true,item});}
   if(body.action==='configure'){
    assert.equal(body.selection_version,item.selectionVersion);assert.match(body.operation_id,/^[a-f0-9-]{36}$/);
    const nextVersion=item.selectionVersion+1,selectionChanged=Boolean(body.job_schedule);
    item={...item,selectionVersion:nextVersion,...(body.deadlines?{deadlines:{friendSelectionAt:body.deadlines.friend_selection_at,customerReturnAt:body.deadlines.customer_return_at}}:{}),...(body.job_schedule?{jobSchedule:{date:body.job_schedule.date,time:body.job_schedule.time,endTime:body.job_schedule.end_time||null,timeZone:'Asia/Bangkok',source:'owner'}}:{}),participants:item.participants.map(p=>({...p,queueRequest:null,needsReview:selectionChanged||p.needsReview===true,response:!selectionChanged&&!p.needsReview&&p.response?{...p.response,selectionVersion:nextVersion}:p.response})),...(selectionChanged?{summary:{...item.summary,submitted:0,pending:item.participants.length,ranking:[]}}:{})};
    return Response.json({ok:true,item,receipt_id:'configured'});
   }
   if(body.action==='fulfill_revision'){
    assert.equal(body.selection_version,item.selectionVersion);assert.equal(body.revision_request_id,item.revisionRounds.pending.id);
    item={...item,selectionVersion:item.selectionVersion+1,revisionRounds:{...item.revisionRounds,pending:null},models:[...item.models,...body.candidates.map((c,i)=>({id:String(i+7).repeat(32),name:c.display_name,job_id:c.job_id,application_ref:c.application_ref,slots:c.slots}))],brief:body.brief||item.brief,participants:item.participants.map(p=>({...p,needsReview:true,queueRequest:null})),summary:{...item.summary,submitted:0,pending:item.participants.length,ranking:[]}};
    return Response.json({ok:true,item,receipt_id:'fulfilled'});
   }
   if(body.action==='revoke'){item={...item,state:'revoked'};return Response.json({ok:true,item});}
   throw Error('unexpected mutation');
  };
 }});
 const prepare=async(refs=null)=>{
  const doc=dom.window.document;
  await until(()=>!doc.querySelector('#jb-shortlist').hidden);
  const selected=refs?new Set(refs):null;
  for(const b of doc.querySelectorAll('[data-jb-shortlist]')){
   const want=!selected||selected.has(b.dataset.jbShortlist);
   if((b.getAttribute('aria-pressed')==='true')!==want)b.click();
  }
  assert.equal(doc.querySelector('#jb-shortlist-next').disabled,false);
  await doc.querySelector('#jb-shortlist-next').onclick();
 };
 if(board){
  await until(()=>!dom.window.document.querySelector('#jb-shortlist').hidden);
  if(hash)await prepare(new URLSearchParams(hash.slice(1)).getAll('jb_ref'));
 }else await until(()=>dom.window.document.querySelector('article.card:not([data-initial-request])'));
 assert.equal(browserQueueReads.length,0,'initial hydration must reuse the server data without refetching the inbox');
 assert.deepEqual(errors,[]);
 return {dom,prepare,get document(){return dom.window.document;},calls,errors,matchReads,get generated(){return generated;},get item(){return item;}};
}

function setNewTiming(panel){
 field(panel,'วันงาน').value='2030-12-20';field(panel,'เวลาเริ่มงาน').value='18:00';field(panel,'เวลาสิ้นสุด (ถ้าทราบ)').value='21:00';
 field(panel,'เพื่อนส่งตัวเลือกภายใน').value='2030-12-16T18:00';field(panel,'ลูกค้าส่งกลับ MMD ภายใน').value='2030-12-17T18:00';
}
function approveCandidate(candidate,reference='permission'){
 for(const key of ['slot','reviewed','guest']){const input=candidate.querySelector('[data-curated-'+key+']');if(!input.checked)input.click();}
 candidate.querySelector('[data-curated-guest-ref]').value=reference;
}
const threeMatches=[
 {job_id:'JOB-ONE',application_ref:'APP-ONE',nickname:'Model A',media_slots:[1],presentation_photo_slots:[1],rank:3},
 {job_id:'JOB-ONE',application_ref:'APP-TWO',nickname:'Model B',media_slots:[1,2],presentation_photo_slots:[1,2],rank:2},
 {job_id:'JOB-ONE',application_ref:'APP-THREE',nickname:'Model C',media_slots:[1],presentation_photo_slots:[1],rank:1},
];

test('automatic preparation uses the bound request facts, keeps Bangkok time and preserves all manual edits without sending',async()=>{
 const sourceReason='คำขอหาโมเดลใหม่ สเปก พิธีกรสำหรับกลุ่ม งบรวม 15,000 บาท วันเวลา 2030-12-20 00:30 (Asia/Bangkok) ย่าน สาทร';
 const jobs=[{id:'JOB-OTHER',status:'published',public:{world:'public',listing_kind:'job',title:'งานอื่น'}},
  {id:'JOB-ONE',status:'published',owner_note:'secret-owner-note',public:{world:'public',listing_kind:'job',title:'งานของกลุ่มนี้',compensation:'3,500',brief:'secret-job-contact',date:'2030-12-19',time:'18:00'}}];
 const matches=[{...threeMatches[1],rank:1},{...threeMatches[0],rank:3,media_slots:[1,2,9,10],presentation_photo_slots:[1,2]},
  {job_id:'JOB-ONE',application_ref:'APP-UNSUPPORTED',nickname:'Unsupported',media_slots:[1,9,10],presentation_photo_slots:[],rank:2}];
 const f=await ownerDom({sourceJob:'JOB-ONE',sourceReason,jobs,matches});try{
  await f.prepare();await until(()=>f.document.querySelector('.curated-owner')&&f.calls.some(c=>c.action==='inspect'));
  const panel=f.document.querySelector('.curated-owner'),candidates=[...f.document.querySelectorAll('[data-curated-candidate]')];
  assert.deepEqual(f.matchReads,['JOB-ONE']);
  assert.equal(field(panel,'ชื่อ Presentation').value,'งานของกลุ่มนี้');
  const brief=field(panel,'โจทย์ที่ให้ทุกคนใช้เลือก').value;
  assert.match(brief,/พิธีกรสำหรับกลุ่ม/);assert.match(brief,/15,000/);assert.match(brief,/สาทร/);
  assert.doesNotMatch(brief,/3,500|secret-|งานอื่น/);
  assert.equal(field(panel,'วันงาน').value,'2030-12-20');assert.equal(field(panel,'เวลาเริ่มงาน').value,'00:30');
  assert.equal(field(panel,'เพื่อนส่งตัวเลือกภายใน').value,'');assert.equal(field(panel,'ลูกค้าส่งกลับ MMD ภายใน').value,'');
  button(panel,'เตรียมชุดอัตโนมัติ').click();
  assert.deepEqual(candidates.filter(c=>c.querySelector('[data-curated-slot]:checked')).map(c=>c.dataset.application),['APP-ONE','APP-TWO']);
  assert.ok(candidates.every(c=>!c.querySelector('[data-curated-reviewed]').checked&&!c.querySelector('[data-curated-guest]').checked&&!c.querySelector('[data-curated-guest-ref]').value));
  assert.deepEqual(f.calls,[{action:'inspect'}]);
  const first=candidates[0];first.querySelector('[data-curated-slot="2"]').click();first.querySelector('[data-curated-name]').value='ชื่อที่ตรวจแล้ว';
  field(panel,'ชื่อ Presentation').value='ชื่อที่แก้เอง';field(panel,'โจทย์ที่ให้ทุกคนใช้เลือก').value='โจทย์ที่แก้เอง';field(panel,'วันงาน').value='2030-12-21';
  button(panel,'เตรียมชุดอัตโนมัติ').click();
  assert.deepEqual([...first.querySelectorAll('[data-curated-slot]:checked')].map(x=>x.dataset.curatedSlot),['1','2']);
  assert.equal(first.querySelector('[data-curated-name]').value,'ชื่อที่ตรวจแล้ว');assert.equal(field(panel,'ชื่อ Presentation').value,'ชื่อที่แก้เอง');
  assert.equal(field(panel,'โจทย์ที่ให้ทุกคนใช้เลือก').value,'โจทย์ที่แก้เอง');assert.equal(field(panel,'วันงาน').value,'2030-12-21');
  button(panel,'สร้าง Presentation และลิงก์รายคน').click();assert.deepEqual(f.calls,[{action:'inspect'}],'preparation never claims owner review or sends a presentation');
  assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});

test('automatic preparation preserves ranking and existing photos within both model and photo caps',async t=>{
 for(const selectedFirst of [false,true])await t.test(selectedFirst?'preserves manual photos within 20 total':'selects at most 12 distinct models',async()=>{
  const rows=Array.from({length:15},(_,i)=>({job_id:'JOB-ONE',application_ref:'APP-'+String(i).padStart(2,'0'),nickname:'Model '+i,media_slots:[1,2,3,4],presentation_photo_slots:[1,2,3,4],rank:15-i}));
  const f=await ownerDom({matches:[...rows].reverse().concat(rows[0],{job_id:'JOB-ONE',application_ref:'APP-LEGACY',nickname:'Legacy',media_slots:[1],rank:100})});try{
   button(f.document,'จับคู่ผู้สมัคร').click();await until(()=>f.document.querySelector('.curated-owner'));
   const panel=f.document.querySelector('.curated-owner'),candidates=[...f.document.querySelectorAll('[data-curated-candidate]')];
   if(selectedFirst)for(const id of ['APP-00','APP-01','APP-02'])for(const cb of candidates.find(c=>c.dataset.application===id).querySelectorAll('[data-curated-slot]'))cb.click();
   button(panel,'เตรียมชุดอัตโนมัติ').click();
   const chosen=candidates.filter(c=>c.querySelector('[data-curated-slot]:checked')),refs=chosen.map(c=>c.dataset.application);
   assert.equal(chosen.length,selectedFirst?11:12);assert.equal(new Set(refs).size,chosen.length);
   assert.deepEqual(refs,rows.slice(0,chosen.length).map(row=>row.application_ref));
   assert.equal(chosen.reduce((n,c)=>n+c.querySelectorAll('[data-curated-slot]:checked').length,0),selectedFirst?20:12);
   assert.ok(chosen.every(c=>c.querySelectorAll('[data-curated-slot]:checked').length<=4));
   assert.equal(f.calls.length,0);assert.deepEqual(f.errors,[]);
  }finally{f.dom.window.close();}
 });
});

test('automatic additions count the existing presentation photos and keep its links and revision state untouched',async()=>{
 const item=existingSelection({can_prepare_candidates:true,revisionRounds:{used:0,limit:2,pending:null},
  models:Array.from({length:9},(_,i)=>({id:(i+1).toString(16).repeat(32),name:'Existing '+i,job_id:'JOB-ONE',application_ref:'APP-OLD-'+i,slots:[1,2],guest_share:true})),
  participants:[{id:'3'.repeat(32),label:'ลูกค้า 1',role:'primary',status:'pending',revision:0,response:null}],summary:{total:1,submitted:0,pending:1,ranking:[]}});
 const before=structuredClone(item),f=await ownerDom({item,sourceJob:'JOB-ONE',matches:threeMatches});try{
  await f.prepare();await until(()=>f.document.querySelector('[data-curated-preparation]'));
  const preparation=f.document.querySelector('[data-curated-preparation]');
  await until(()=>preparation.querySelectorAll('[data-curated-candidate]').length===3);
  button(preparation,'เตรียมชุดอัตโนมัติ').click();button(preparation,'เตรียมชุดอัตโนมัติ').click();
  assert.deepEqual([...preparation.querySelectorAll('[data-curated-candidate]')].filter(c=>c.querySelector('[data-curated-slot]:checked')).map(c=>c.dataset.application),['APP-ONE','APP-TWO']);
  assert.equal(preparation.querySelectorAll('[data-curated-slot]:checked').length,2,'18 existing photos leave only two available slots');
  assert.deepEqual(f.item,before);assert.deepEqual(f.calls,[{action:'inspect'}]);assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});

test('owner discovers Public job replies and reads the literal customer message before explicitly approving the selection',async()=>{
 const message='ข้อความถึงลูกค้า\n<img src=x onerror="alert(1)"> & <script>unsafe()</script>';
 const jobs=[
  {id:'JOB-ONE',status:'published',public:{world:'public',listing_kind:'job',title:'งาน EN'}},
  {id:'JOB-PRIVATE',status:'published',public:{world:'private',listing_kind:'job',title:'Private'}},
  {id:'JOB-PRIVATE-RECRUITMENT',status:'published',public:{world:'private',listing_kind:'recruitment',title:'Private recruitment'}},
  {id:'JOB-UNSUPPORTED',status:'published',public:{world:'public',listing_kind:'unknown',title:'Unsupported'}},
  {id:'JOB-CLOSED',status:'closed',public:{world:'public',listing_kind:'job',title:'Closed'}},
 ];
 const f=await ownerDom({jobs,matches:[{job_id:'JOB-ONE',application_ref:'APP-ONE',nickname:'Model A',media_slots:[1,9,10],rank:0,customer_message:message}]});try{
  button(f.document,'จับคู่ผู้สมัคร').click();await until(()=>f.document.querySelector('.curated-owner'));
  assert.deepEqual(f.matchReads,['JOB-ONE'],'only the open Public job enters this search');
  const messageBox=f.document.querySelector('.curated-customer-message'),review=f.document.querySelector('[data-curated-candidate]');
  assert.ok(messageBox);assert.equal(messageBox.querySelector('p').textContent,message);
  assert.equal(messageBox.querySelector('p').style.whiteSpace,'pre-wrap');assert.equal(messageBox.querySelectorAll('img,script,a').length,0);
  assert.ok(messageBox.compareDocumentPosition(review)&f.dom.window.Node.DOCUMENT_POSITION_FOLLOWING,'message is visible before review controls');
  assert.equal(review.querySelector('[data-curated-reviewed]').checked,false);
  assert.match(review.querySelector('[data-curated-reviewed]').parentElement.textContent,/ข้อความถึงลูกค้า/);
  assert.deepEqual([...review.querySelectorAll('[data-curated-slot]')].map(x=>x.dataset.curatedSlot),['1'],'clip and compcard stay owner-review media only');
  assert.equal(messageBox.parentElement.querySelectorAll('a[href*="/media/"]').length,3);
  const panel=f.document.querySelector('.curated-owner');field(panel,'โจทย์ที่ให้ทุกคนใช้เลือก').value='งาน EN';setNewTiming(panel);
  review.querySelector('[data-curated-slot]').click();review.querySelector('[data-curated-guest]').click();review.querySelector('[data-curated-guest-ref]').value='permission';
  button(panel,'สร้าง Presentation และลิงก์รายคน').click();assert.equal(f.generated,null,'viewing the message is not review approval');
  review.querySelector('[data-curated-reviewed]').click();button(panel,'สร้าง Presentation และลิงก์รายคน').click();await until(()=>f.generated);
  assert.equal(f.generated.candidates[0].reviewed,true);assert.equal(Object.hasOwn(f.generated.candidates[0],'customer_message'),false,'the source message is read by the server, never supplied by the browser');
  assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});

test('owner can generate just the primary invitation with no friend roster',async()=>{
 const f=await ownerDom();try{
  button(f.document,'จับคู่ผู้สมัคร').click();await until(()=>f.document.querySelector('.curated-owner'));
  const panel=f.document.querySelector('.curated-owner'),count=field(panel,'จำนวนผู้เลือก');
  assert.equal(count.value,'1');assert.equal([...panel.querySelectorAll('.curated-people>fieldset')].filter(p=>!p.hidden).length,1);
  field(panel,'โจทย์ที่ให้ทุกคนใช้เลือก').value='พิธีกร';setNewTiming(panel);
  for(const key of ['slot','reviewed','guest'])f.document.querySelector('[data-curated-'+key+']').click();
  f.document.querySelector('[data-curated-guest-ref]').value='permission';
  button(panel,'สร้าง Presentation และลิงก์รายคน').click();await until(()=>f.generated);
  assert.equal(f.generated.participants.length,1);assert.equal(f.generated.participants[0].role,'primary');assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});

test('owner selects three models into one Presentation for the primary customer and three friends',async()=>{
 const f=await ownerDom({matches:threeMatches});try{
  button(f.document,'จับคู่ผู้สมัคร').click();await until(()=>f.document.querySelector('.curated-owner'));
  const panel=f.document.querySelector('.curated-owner'),count=field(panel,'จำนวนผู้เลือก');
  count.value='4';count.dispatchEvent(new f.dom.window.Event('change'));
  field(panel,'โจทย์ที่ให้ทุกคนใช้เลือก').value='พิธีกรสำหรับกลุ่ม';setNewTiming(panel);
  for(const candidate of f.document.querySelectorAll('[data-curated-candidate]'))approveCandidate(candidate);
  button(panel,'สร้าง Presentation และลิงก์รายคน').click();await until(()=>panel.querySelectorAll('a[data-link]').length===4);
  assert.equal(f.calls.filter(c=>c.action==='generate').length,1);
  assert.deepEqual(f.generated.candidates.map(c=>c.application_ref),['APP-ONE','APP-TWO','APP-THREE']);
  assert.equal(f.generated.participants.filter(p=>p.role==='primary').length,1);assert.equal(f.generated.participants.filter(p=>p.role==='participant').length,3);
  assert.equal(new Set([...panel.querySelectorAll('a[data-link]')].map(a=>new URLSearchParams(new URL(a.href).hash.slice(1)).get('p'))).size,1);
  assert.deepEqual([...panel.querySelectorAll('[data-curated-models] li')].map(li=>li.textContent),['Model A','Model B','Model C']);
  assert.match(panel.querySelector('[role=status]').textContent,/ชุดเสนอ 3 โมเดล/);assert.doesNotMatch(panel.querySelector('[role=status]').textContent,/พร้อมให้เลือก/);
  assert.match(panel.textContent,/Presentation เดียวสำหรับลูกค้าหลักและเพื่อน/);assert.match(panel.textContent,/ทุกลิงก์เปิดชุดโมเดลเดียวกัน/);
  assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});

test('owner adds two reviewed same-job models to the existing Presentation without changing links or using a client revision',async()=>{
 const jobs=[{id:'JOB-ONE',status:'published',public:{world:'public',listing_kind:'job',title:'งานคัดสรร'}},{id:'JOB-OTHER',status:'published',public:{world:'public',listing_kind:'job',title:'งานอื่น'}}];
 const f=await ownerDom({matches:threeMatches,sourceJob:'JOB-ONE',jobs,failOnce:'prepare_candidates'});try{
  await f.prepare();await until(()=>f.document.querySelector('.curated-owner')&&f.calls.some(c=>c.action==='inspect'));
  const panel=f.document.querySelector('.curated-owner'),count=field(panel,'จำนวนผู้เลือก');
  count.value='4';count.dispatchEvent(new f.dom.window.Event('change'));
  field(panel,'โจทย์ที่ให้ทุกคนใช้เลือก').value='พิธีกรสำหรับกลุ่ม';setNewTiming(panel);
  const initial=[...f.document.querySelectorAll('[data-curated-candidate]')];
  for(const candidate of initial.slice(1))for(const cb of candidate.querySelectorAll('[data-curated-slot]:checked'))cb.click();
  approveCandidate(initial[0]);
  button(panel,'สร้าง Presentation และลิงก์รายคน').click();await until(()=>panel.querySelectorAll('a[data-link]').length===4);
  const before=structuredClone(f.item),links=[...panel.querySelectorAll('a[data-link]')].map(a=>a.href),preparation=panel.querySelector('[data-curated-preparation]');
  assert.ok(preparation);assert.equal(preparation.tagName,'DETAILS');assert.equal(preparation.open,true);assert.equal(preparation.querySelector('summary').textContent,'แก้รายชื่อ Presentation');
  assert.match(panel.querySelector('[role=status]').textContent,/ชุดเสนอ 1 โมเดล/);assert.doesNotMatch(panel.querySelector('[role=status]').textContent,/พร้อมให้เลือก/);
  assert.equal(panel.querySelector('[data-curated-revision]'),null);
  await until(()=>preparation.querySelectorAll('[data-curated-candidate]').length===2);
  assert.deepEqual(f.matchReads,['JOB-ONE','JOB-ONE'],'the existing request job scope is reused');
  const candidates=[...preparation.querySelectorAll('[data-curated-candidate]')];
  assert.deepEqual(candidates.map(c=>c.dataset.application),['APP-TWO','APP-THREE'],'the existing model is excluded');
  button(preparation,'เตรียมชุดอัตโนมัติ').click();
  assert.equal(f.item.models.length,1);assert.equal(f.calls.some(c=>c.action==='prepare_candidates'),false);
  button(preparation,'บันทึกการแก้ไข Presentation').click();assert.equal(f.calls.some(c=>c.action==='prepare_candidates'),false);
  assert.match(panel.querySelector('[role=status]').textContent,/ตรวจชื่อ.*หลักฐานสิทธิ์/);
  for(const candidate of candidates)approveCandidate(candidate,'group permission');
  button(preparation,'บันทึกการแก้ไข Presentation').click();await until(()=>panel.querySelector('[role=status]').textContent==='temporary_unavailable');
  button(preparation,'บันทึกการแก้ไข Presentation').click();await until(()=>panel.querySelectorAll('[data-curated-models] li').length===3);
  const changes=f.calls.filter(c=>c.action==='prepare_candidates'),sent=changes.at(-1);
  assert.equal(changes.length,2);assert.equal(changes[0].operation_id,sent.operation_id);assert.match(sent.operation_id,/^[a-f0-9-]{36}$/);
  assert.deepEqual(Object.keys(sent).sort(),['action','record_id','candidates','selection_version','operation_id'].sort());
  assert.equal(sent.record_id,RECORD);assert.equal(sent.selection_version,before.selectionVersion);
  assert.deepEqual(sent.candidates.map(c=>({job:c.job_id,ref:c.application_ref,reviewed:c.reviewed,guest:c.guest_share,consent:c.guest_consent_reference})),[
   {job:'JOB-ONE',ref:'APP-TWO',reviewed:true,guest:true,consent:'group permission'},
   {job:'JOB-ONE',ref:'APP-THREE',reviewed:true,guest:true,consent:'group permission'},
  ]);
  assert.equal(f.calls.filter(c=>c.action==='generate').length,1);assert.equal(f.calls.some(c=>c.action==='fulfill_revision'),false);
  assert.equal(f.item.presentation_id,before.presentation_id);assert.equal(f.item.selectionVersion,before.selectionVersion+1);assert.deepEqual(f.item.models[0],before.models[0]);
  for(const key of ['participants','brief','jobSchedule','deadlines','revisionRounds'])assert.deepEqual(f.item[key],before[key],key+' remains unchanged');
  assert.deepEqual([...panel.querySelectorAll('a[data-link]')].map(a=>a.href),links);assert.match(panel.textContent,/ขอปรับแล้ว 0 \/ 2 รอบ/);
  assert.deepEqual([...panel.querySelectorAll('[data-curated-models] li')].map(li=>li.textContent),['Model A','Model B','Model C']);
  assert.match(panel.querySelector('[role=status]').textContent,/ชุดเสนอ 3 โมเดล/);assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});

test('owner configures 3–5 independent links with one primary, retains other invitations when rotating, attaches reviewed invoice and revokes',async()=>{
 const f=await ownerDom();try{
  button(f.document,'จับคู่ผู้สมัคร').click();await until(()=>f.document.querySelector('.curated-owner'));
  const panel=f.document.querySelector('.curated-owner');
  const count=field(panel,'จำนวนผู้เลือก');count.value='5';count.dispatchEvent(new f.dom.window.Event('change'));
  const people=[...panel.querySelectorAll('.curated-people>fieldset')];assert.equal(people.filter(p=>!p.hidden).length,5);
  people[4].querySelector('[type=radio]').click();count.value='3';count.dispatchEvent(new f.dom.window.Event('change'));
  assert.equal(people.filter(p=>!p.hidden).length,3);assert.equal(people[0].querySelector('[type=radio]').checked,true);
  people[1].querySelector('[type=radio]').click();
  field(panel,'โจทย์ที่ให้ทุกคนใช้เลือก').value='พิธีกรสำหรับงานเลี้ยง สาทร ช่วงเย็น';
  setNewTiming(panel);
  for(const key of ['slot','reviewed','guest'])f.document.querySelector('[data-curated-'+key+']').click();
  f.document.querySelector('[data-curated-guest-ref]').value='permission reference';
  button(panel,'สร้าง Presentation และลิงก์รายคน').click();await until(()=>panel.querySelectorAll('a[data-link]').length===3);
  assert.equal(f.generated.participants.length,3);assert.equal(f.generated.participants[1].role,'primary');assert.equal(f.generated.participants.filter(p=>p.role==='primary').length,1);
  assert.deepEqual(f.generated.deadlines,{friend_selection_at:'2030-12-16T18:00:00+07:00',customer_return_at:'2030-12-17T18:00:00+07:00'});
  assert.deepEqual(f.generated.job_schedule,{date:'2030-12-20',time:'18:00',end_time:'21:00'});
  const oldLinks=[...panel.querySelectorAll('a[data-link]')].map(a=>a.href);
  button(panel,'ออกลิงก์ใหม่ให้ ลูกค้า 2').click();await until(()=>panel.querySelectorAll('a[data-link]')[1]?.href.endsWith('Z'.repeat(43)));
  const nextLinks=[...panel.querySelectorAll('a[data-link]')].map(a=>a.href);
  assert.equal(nextLinks.length,3);assert.equal(nextLinks[0],oldLinks[0]);assert.equal(nextLinks[2],oldLinks[2]);assert.notEqual(nextLinks[1],oldLinks[1]);
  field(panel,'รหัสงานจากใบแจ้งยอด').value='sess_curated_qa_001';
  const attachment=[...panel.querySelectorAll('details')].find(d=>d.querySelector('summary')?.textContent==='ผูกใบแจ้งยอด 20% / 80% ให้ลูกค้าหลัก');
  const checks=attachment.querySelectorAll('input[type=checkbox]');checks[0].click();checks[1].click();
  button(panel,'ตรวจยอดและผูกใบแจ้งยอด').click();await until(()=>panel.textContent.includes('sess_curated_qa_001 · Model A'));
  assert.deepEqual(f.calls.find(c=>c.action==='attach_payment'),{action:'attach_payment',record_id:RECORD,session_id:'sess_curated_qa_001',payable_model_ids:[MID],reviewed:true});
  button(panel,'ปิดลิงก์ทุกคน').click();await until(()=>panel.querySelectorAll('a[data-link]').length===0);
  assert.match(panel.querySelector('[role=status]').textContent,/ยังดูคำตอบที่ได้รับได้/);assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});

test('closed request has an owner result entry without displaying active invitations or generation controls',async()=>{
 const item={presentation_id:PID,state:'active',request_active:false,expires_at:'2030-12-20T18:00:00Z',brief:{title:'กลุ่มของคุณ',details:'พิธีกร',selection_limit:3},models:[{id:MID,name:'Model A'}],participants:[{id:'3'.repeat(32),label:'ลูกค้า 1',role:'primary',status:'submitted',response:{modelIds:[MID],note:'ตรงกับโจทย์',noMatch:false}}],summary:{total:3,submitted:1,pending:2,ranking:[{model_id:MID,name:'Model A',votes:1,first_choices:1}]}};
 const f=await ownerDom({closed:true,item});try{
  assert.equal(f.document.querySelector('[data-start]'),null);
  button(f.document,'Presentation · ผลการเลือก').click();await until(()=>f.document.querySelector('.curated-owner')?.textContent.includes('ส่งแล้ว 1 / 3 คน'));
  const panel=f.document.querySelector('.curated-owner');assert.match(panel.querySelector('[role=status]').textContent,/ปิดหรือหมดอายุแล้ว/);
  assert.equal([...panel.querySelectorAll('button')].some(b=>b.textContent.startsWith('ออกลิงก์ใหม่')),false);
  assert.equal(button(panel,'สร้าง Presentation และลิงก์รายคน').hidden,true);assert.match(panel.textContent,/ตรงกับโจทย์/);assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});

function existingSelection(overrides={}){
 return {presentation_id:PID,state:'active',request_active:true,can_prepare_candidates:false,expires_at:'2030-12-18T05:00:00Z',selectionVersion:3,
  brief:{title:'งานคัดสรร',details:'พิธีกรสำหรับงานเลี้ยง',selection_limit:3},
  jobSchedule:{date:'2030-12-20',time:'18:00',endTime:'21:00',timeZone:'Asia/Bangkok',source:'owner'},
  deadlines:{friendSelectionAt:'2030-12-16T11:00:00Z',customerReturnAt:'2030-12-17T11:00:00Z'},
  revisionRounds:{used:1,limit:2,pending:{id:'r'.repeat(32),round:1,note:'ขอเพิ่มคนที่เล่นดนตรีได้ <script>unsafe()</script>',requestedAt:'2030-12-15T05:00:00Z'}},
  models:[{id:MID,name:'Model A',job_id:'JOB-ONE',application_ref:'APP-ONE',slots:[1],guest_share:true}],
  participants:[{id:'3'.repeat(32),label:'ลูกค้า 1',role:'primary',status:'submitted',needsReview:false,starredModelIds:[MID],queueRequest:{state:'TBC',modelIds:[MID],requestedAt:'2030-12-15T05:00:00Z',expiresAt:'2030-12-17T11:00:00Z',selectionVersion:3,confirmed:false,calendarChanged:false},response:{modelIds:[MID],note:'ตรงโจทย์',noMatch:false}}],
  summary:{total:1,submitted:1,pending:0,ranking:[{model_id:MID,name:'Model A',votes:1,first_choices:1,interest_stars:1}]},...overrides};
}

test('owner sees the normal customer revision route when preparation closes during review',async()=>{
 const item=existingSelection({can_prepare_candidates:true,revisionRounds:{used:0,limit:2,pending:null},
  participants:[{id:'3'.repeat(32),label:'ลูกค้า 1',role:'primary',status:'pending',revision:0,response:null}],summary:{total:1,submitted:0,pending:1,ranking:[]}});
 const f=await ownerDom({item,matches:threeMatches,failOnce:{action:'prepare_candidates',error:'preparation_closed',status:409}});try{
  button(f.document,'Presentation · ผลการเลือก').click();await until(()=>f.document.querySelector('[data-curated-preparation]'));
  const panel=f.document.querySelector('.curated-owner'),preparation=panel.querySelector('[data-curated-preparation]');
  preparation.open=true;button(preparation,'เลือกโมเดลเพิ่มจากผู้สมัคร').click();await until(()=>preparation.querySelector('[data-curated-candidate]'));
  approveCandidate(preparation.querySelector('[data-curated-candidate]'));
  button(preparation,'บันทึกการแก้ไข Presentation').click();await until(()=>panel.querySelector('[role=status]').textContent.includes('ให้ลูกค้าหลักขอปรับตัวเลือก'));
  assert.match(panel.querySelector('[role=status]').textContent,/Presentation เดิม/);assert.deepEqual(f.item,item);
  assert.equal(f.calls.filter(c=>c.action==='prepare_candidates').length,1);assert.equal(f.calls.some(c=>c.action==='fulfill_revision'),false);assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});

test('owner additions reuse the authenticated applicant list, require reviewed sharing, and show stars and TBC honestly',async()=>{
 const f=await ownerDom({item:existingSelection(),matches:[
  {job_id:'JOB-ONE',application_ref:'APP-ONE',nickname:'Model A',media_slots:[1],rank:2},
  {job_id:'JOB-ONE',application_ref:'APP-TWO',nickname:'Model B',media_slots:[1,2],rank:1},
 ]});try{
  button(f.document,'Presentation · ผลการเลือก').click();await until(()=>f.document.querySelector('[data-curated-revision]'));
  const panel=f.document.querySelector('.curated-owner'),revision=panel.querySelector('[data-curated-revision]');
  assert.equal(panel.querySelector('[data-curated-preparation]'),null);assert.equal([...panel.querySelectorAll('button')].some(b=>b.textContent==='บันทึกการแก้ไข Presentation'),false);
  assert.match(panel.textContent,/ขอปรับแล้ว 1 \/ 2 รอบ/);assert.match(panel.textContent,/★ สนใจ · Model A · ยังไม่ใช่ผล Final/);
  assert.match(panel.querySelector('.curated-tbc').textContent,/TBC · ขอเช็กคิว Model A · รอยืนยัน ไม่ใช่การจอง/);
  assert.equal(panel.querySelectorAll('script').length,0);assert.match(revision.textContent,/<script>unsafe\(\)<\/script>/);
  button(revision,'เลือกโมเดลเพิ่มจากผู้สมัคร').click();await until(()=>revision.querySelector('[data-curated-candidate]'));
  const candidates=revision.querySelectorAll('[data-curated-candidate]');assert.equal(candidates.length,1);assert.equal(candidates[0].dataset.application,'APP-TWO');
  candidates[0].querySelector('[data-curated-slot="1"]').click();
  button(revision,'ส่งตัวเลือก / โจทย์รอบใหม่').click();assert.equal(f.calls.some(c=>c.action==='fulfill_revision'),false);
  assert.match(panel.querySelector('[role=status]').textContent,/ตรวจชื่อ.*หลักฐานสิทธิ์/);
  candidates[0].querySelector('[data-curated-reviewed]').click();candidates[0].querySelector('[data-curated-guest]').click();
  candidates[0].querySelector('[data-curated-guest-ref]').value='new group permission';
  button(revision,'ส่งตัวเลือก / โจทย์รอบใหม่').click();await until(()=>f.item.selectionVersion===4&&!panel.querySelector('[data-curated-revision]'));
  const sent=f.calls.find(c=>c.action==='fulfill_revision');assert.match(sent.operation_id,/^[a-f0-9-]{36}$/);
  assert.equal(sent.record_id,RECORD);assert.equal(sent.selection_version,3);assert.equal(sent.revision_request_id,'r'.repeat(32));
  assert.deepEqual(sent.candidates,[{job_id:'JOB-ONE',application_ref:'APP-TWO',slots:[1],display_name:'Model B',reviewed:true,guest_share:true,guest_consent_reference:'new group permission'}]);
  assert.equal(Object.hasOwn(sent,'brief'),false);assert.equal(panel.querySelector('[data-curated-revision]'),null);
  assert.equal(panel.querySelector('.curated-tbc'),null);assert.match(panel.textContent,/รอทบทวนและส่งคำตอบอีกครั้ง/);assert.match(panel.textContent,/คำตอบรอบก่อน · ยังไม่นับในผลรอบนี้/);assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});

test('owner configuration consumes returned versions, preserves answers for deadline changes, and retries the same operation after transient failure',async()=>{
 const f=await ownerDom({item:existingSelection({revisionRounds:{used:2,limit:2,pending:null}}),failOnce:'configure'});try{
  button(f.document,'Presentation · ผลการเลือก').click();await until(()=>f.document.querySelector('[data-curated-settings]'));
  const panel=f.document.querySelector('.curated-owner'),settings=panel.querySelector('[data-curated-settings]');
  assert.match(panel.textContent,/ขอปรับแล้ว 2 \/ 2 รอบ/);assert.equal(panel.querySelector('[data-curated-revision]'),null);
  assert.equal(field(settings,'เพื่อนส่งตัวเลือกภายใน').value,'2030-12-16T18:00');
  field(settings,'ลูกค้าส่งกลับ MMD ภายใน').value='2030-12-17T19:00';
  button(settings,'บันทึกวันงานและกำหนดส่ง').click();await until(()=>panel.querySelector('[role=status]').textContent==='temporary_unavailable');
  button(settings,'บันทึกวันงานและกำหนดส่ง').click();await until(()=>f.item.deadlines.customerReturnAt==='2030-12-17T19:00:00+07:00'&&!panel.querySelector('.curated-tbc'));
  const changes=f.calls.filter(c=>c.action==='configure');assert.equal(changes.length,2);assert.equal(changes[0].operation_id,changes[1].operation_id);
  assert.deepEqual(changes[1].deadlines,{friend_selection_at:'2030-12-16T18:00:00+07:00',customer_return_at:'2030-12-17T19:00:00+07:00'});
  assert.equal(Object.hasOwn(changes[1],'job_schedule'),false);assert.equal(f.item.selectionVersion,4);assert.equal(panel.querySelector('.curated-tbc'),null);
  assert.equal(f.item.participants[0].response.selectionVersion,4);assert.deepEqual(f.item.participants[0].response.modelIds,[MID]);
  assert.equal(f.item.participants[0].needsReview,false);assert.equal(panel.querySelector('.curated-review-needed'),null);assert.match(panel.textContent,/ส่งแล้ว 1 \/ 1 คน/);
  for(const time of ['20:00','19:00']){
   const returnedVersion=f.item.selectionVersion;
   const current=panel.querySelector('[data-curated-settings]');field(current,'ลูกค้าส่งกลับ MMD ภายใน').value='2030-12-17T'+time;
   button(current,'บันทึกวันงานและกำหนดส่ง').click();
   await until(()=>f.item.deadlines.customerReturnAt==='2030-12-17T'+time+':00+07:00'&&!button(panel,'บันทึกวันงานและกำหนดส่ง').disabled);
   assert.equal(f.calls.filter(c=>c.action==='configure').at(-1).selection_version,returnedVersion,'the next request must use the version from the previous server response');
   assert.equal(f.item.selectionVersion,returnedVersion+1);assert.equal(f.item.participants[0].response.selectionVersion,returnedVersion+1);assert.equal(f.item.participants[0].needsReview,false);
  }
  const restored=f.calls.filter(c=>c.action==='configure').at(-1);
  assert.equal(restored.selection_version,5);assert.deepEqual(restored.deadlines,changes[1].deadlines);
  assert.notEqual(restored.operation_id,changes[1].operation_id,'a later intentional restoration must not replay an old configure receipt');
  const updated=panel.querySelector('[data-curated-settings]');field(updated,'วันงาน').value='2030-12-21';
  button(updated,'บันทึกวันงานและกำหนดส่ง').click();await until(()=>f.item.selectionVersion===7&&panel.querySelector('.curated-review-needed'));
  const schedule=f.calls.filter(c=>c.action==='configure').at(-1);assert.equal(schedule.selection_version,6);assert.deepEqual(schedule.job_schedule,{date:'2030-12-21',time:'18:00',end_time:'21:00'});
  assert.equal(Object.hasOwn(schedule,'deadlines'),false);assert.match(panel.textContent,/รอทบทวนและส่งคำตอบอีกครั้ง/);assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});

test('new links require distinct future deadlines and a complete optional job schedule before making any mutation',async()=>{
 const f=await ownerDom();try{
  button(f.document,'จับคู่ผู้สมัคร').click();await until(()=>f.document.querySelector('.curated-owner'));
  const panel=f.document.querySelector('.curated-owner');field(panel,'โจทย์ที่ให้ทุกคนใช้เลือก').value='พิธีกร';
  for(const key of ['slot','reviewed','guest'])f.document.querySelector('[data-curated-'+key+']').click();
  f.document.querySelector('[data-curated-guest-ref]').value='permission';
  const generate=button(panel,'สร้าง Presentation และลิงก์รายคน');
  generate.click();assert.match(panel.querySelector('[role=status]').textContent,/กำหนดเวลาให้ครบ/);
  setNewTiming(panel);field(panel,'ลูกค้าส่งกลับ MMD ภายใน').value='2030-12-16T18:00';
  generate.click();assert.match(panel.querySelector('[role=status]').textContent,/เพื่อนต้องส่งก่อนลูกค้า/);
  field(panel,'ลูกค้าส่งกลับ MMD ภายใน').value='2030-12-20T18:00';generate.click();assert.match(panel.querySelector('[role=status]').textContent,/ภายในอายุลิงก์ 3 วัน/);
  setNewTiming(panel);field(panel,'เวลาเริ่มงาน').value='';generate.click();assert.match(panel.querySelector('[role=status]').textContent,/ระบุวันงานและเวลาเริ่มงานให้ครบ/);
  assert.equal(f.calls.length,0);
  for(const name of ['วันงาน','เวลาเริ่มงาน','เวลาสิ้นสุด (ถ้าทราบ)'])field(panel,name).value='';
  generate.click();await until(()=>f.generated&&panel.querySelector('.curated-meta'));
  assert.equal(Object.hasOwn(f.generated,'job_schedule'),false);assert.match(panel.textContent,/TBC · ยังไม่ระบุวันและเวลา/);assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});

test('Final keeps owner results readable but hides schedule and revision mutations',async()=>{
 const f=await ownerDom({item:existingSelection({finalization:{finalization_id:'f'.repeat(32)}})});try{
  button(f.document,'Presentation · ผลการเลือก').click();await until(()=>f.document.querySelector('.curated-owner')?.textContent.includes('ลูกค้า Final แล้ว'));
  const panel=f.document.querySelector('.curated-owner');assert.equal(panel.querySelector('[data-curated-settings]'),null);assert.equal(panel.querySelector('[data-curated-revision]'),null);assert.equal(panel.querySelector('.curated-tbc'),null);
  assert.equal(f.calls.filter(c=>c.action!=='inspect').length,0);assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});

test('owner renders self-entered names and permitted contact as unverified request-only text without replacing invitation labels',async()=>{
 const primary={id:'3'.repeat(32),label:'ลูกค้า 1',role:'primary',status:'pending',response:null,profile:{nickname:'ชื่อที่ลูกค้าแจ้ง',contact:'LINE: customer-fixture',contactPermission:true,purpose:'this_request',source:'self_reported',updatedAt:'2030-12-15T05:00:00Z'}};
 const nickname='<img src=x onerror="unsafe()">',contact='<a href="javascript:unsafe()">LINE</a> https://example.invalid/contact';
 const friend={id:'4'.repeat(32),label:'เพื่อนช่อง 2',role:'participant',status:'pending',response:null,profile:{nickname,contact,contactPermission:true,purpose:'this_request',source:'self_reported',updatedAt:'2030-12-15T05:00:00Z'}};
 const noContact={id:'5'.repeat(32),label:'เพื่อนช่อง 3',role:'participant',status:'pending',response:null,profile:{nickname:'เพื่อนที่ยังไม่ให้ช่องทางติดต่อ',contact:'not-permitted@example.invalid',contactPermission:false,purpose:'this_request',source:'self_reported',updatedAt:'2030-12-15T05:00:00Z'}};
 const noProfile={id:'6'.repeat(32),label:'เพื่อนช่อง 4',role:'participant',status:'pending',response:null,profile:null};
 const f=await ownerDom({item:existingSelection({participants:[primary,friend,noContact,noProfile],revisionRounds:{used:0,limit:2,pending:null},summary:{total:4,submitted:0,pending:4,ranking:[]}})});try{
  button(f.document,'Presentation · ผลการเลือก').click();await until(()=>f.document.querySelectorAll('[data-curated-profile]').length===3);
  const panel=f.document.querySelector('.curated-owner'),reported=panel.querySelector('[data-curated-profile="'+friend.id+'"]');
  assert.equal(reported.parentElement.querySelector('h4').textContent,'เพื่อนช่อง 2');
  assert.equal(reported.querySelector('p').textContent,'ชื่อที่แจ้ง · '+nickname);assert.equal(reported.querySelectorAll('p')[1].textContent,'ติดต่อเรื่องคำขอนี้ · '+contact);
  assert.match(reported.textContent,/เพื่อนของลูกค้าใน Presentation นี้/);assert.match(reported.textContent,/กรอกเอง ยังไม่ยืนยันตัวตน \/ ไม่ใช่ Per Rename · ใช้เฉพาะคำขอนี้/);
  assert.equal(reported.querySelector('a,img,script'),null,'self-entered data must stay text, including URL-looking contact');
  const owner=panel.querySelector('[data-curated-profile="'+primary.id+'"]');assert.match(owner.textContent,/ลูกค้าหลักใน Presentation นี้/);assert.match(owner.textContent,/LINE: customer-fixture/);
  assert.equal(owner.parentElement.querySelector('h4').textContent,'ลูกค้า 1 · ลูกค้าหลัก');
  assert.doesNotMatch(panel.textContent,/not-permitted@example\.invalid/);assert.equal(panel.querySelector('[data-curated-profile="'+noProfile.id+'"]'),null);
  assert.equal(f.calls.filter(c=>c.action!=='inspect').length,0);assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});


test('request page shows uploaded images when visible and prepares Kenji questions without sending LINE',async()=>{
 const evidenceId='evidence_'+'b'.repeat(32);
 const fixture=(id,data)=>({id,fields:{payload_json:JSON.stringify({schema:'mmd_customer_request_v1',request_type:'your_request',request_id:'req_'+id,created_at:'2030-12-14T00:00:00Z',status:'received',model:{display_name:'ทดสอบ',audience:'public',reason:'สอบถามรายละเอียด'},evidence_ids:[],identity_evidence:[],...data})}});
 const rows=[
  fixture(RECORD,{canonical_client_id:CLIENT,line_user_id:'U'+'b'.repeat(32),evidence_ids:[evidenceId]}),
  fixture('recCCCCCCCCCCCCCC',{source:'line_history_import',archival:true,canonical_client_id:null,missing_original:true,historical_provenance:{source_ref:'1_20240101_20261025_ชื่อเก่า.csv row 12',conversation_date:'2026-10-20T00:00:00Z',query:'สอบถามคนนี้'},evidence:[{type:'image',retrieval_status:'missing_from_export',source_row:12}]})
 ];
 const env={AIRTABLE_API_KEY:'fixture-key',AIRTABLE_BASE_ID:'appFixture',AIRTABLE_HTTP:{async fetch(url){
  const table=decodeURIComponent(new URL(url).pathname.split('/').at(-1));
  if(table==='MMD — Console Inbox')return Response.json({records:rows});
  if(table==='tblwn6I9VWie5d7Ui')return Response.json({records:[]});
  if(table==='tblVv58TCbwh5j1fS')return Response.json({records:[{id:CLIENT,fields:{'Client Name':'ลูกค้าทดสอบ'}}]});
  throw Error('unexpected server read');
 }}};
 const html=await (await handleByYourRequestAdmin(new Request(ORIGIN+'/internal/admin/my-mmd/your-request'),env,{id:'owner',role:'owner'})).text();
 const calls=[],errors=[];
 const console=new VirtualConsole();console.on('jsdomError',error=>errors.push(error.message));
 const dom=new JSDOM(html,{url:ORIGIN+'/internal/admin/my-mmd/your-request',runScripts:'dangerously',virtualConsole:console,beforeParse(window){
  window.URL.createObjectURL=()=> 'blob:'+ORIGIN+'/fixture-image';
  window.URL.revokeObjectURL=()=>{};
  window.IntersectionObserver=class {constructor(callback){this.callback=callback;}observe(tile){queueMicrotask(()=>this.callback([{isIntersecting:true,target:tile}]));}unobserve(){}disconnect(){}};
  window.fetch=async(url,init={})=>{
   const u=new URL(url,ORIGIN);
   calls.push({url:u.pathname,method:init.method,body:init.body?JSON.parse(init.body):null});
   assert.equal(u.pathname,'/v1/admin/my-mmd/your-request/evidence');
   return new Response(new Uint8Array([137,80,78,71]),{headers:{'content-type':'image/png'}});
  };
 }});
 try{
  await until(()=>dom.window.document.querySelector('.media-tile img'));
  const document=dom.window.document;
  assert.equal(document.querySelectorAll('.media-tile img').length,1);
  assert.equal(document.querySelector('.media-tile img').getAttribute('src'),'blob:'+ORIGIN+'/fixture-image');
  assert.deepEqual(calls,[{url:'/v1/admin/my-mmd/your-request/evidence',method:'POST',body:{record_id:RECORD,evidence_id:evidenceId}}]);
  const cards=[...document.querySelectorAll('article.card')];
  const archive=cards.find(card=>card.textContent.includes('ชื่อเก่า'));
  assert.ok(archive);
  assert.ok(archive.textContent.includes('ไม่มีไฟล์ต้นฉบับ'));
  assert.equal(archive.querySelector('img'),null);
  const draft=archive.querySelector('[data-kenji-draft]');
  assert.ok(draft.textContent.includes('ยังไม่ยืนยันผู้รับ'));
  const text=draft.querySelector('[data-kenji-text]');
  assert.match(text.value,/คำขอเดิม/);
  assert.match(text.value,/IG\/TikTok/);
  const date=draft.querySelector('[data-followup-topic=date]');
  date.checked=true;date.dispatchEvent(new dom.window.Event('change'));
  assert.match(text.value,/สะดวกวันไหน/);
  assert.ok(!text.value.includes('ชื่อเก่า'));
  assert.equal(calls.length,1,'drafting must not send LINE or mutate Airtable');
  assert.deepEqual(errors,[]);
 }finally{dom.window.close();}
});


test('Job Board inline shortlist auto prepares only owner-picked model refs and never auto-attests or sends',async()=>{
 const hash='#'+new URLSearchParams([['jb_job','JOB-ONE'],['jb_record',RECORD],['jb_ref','APP-TWO'],['jb_ref','APP-THREE']]);
 const f=await ownerDom({sourceJob:'JOB-ONE',matches:threeMatches,hash});try{
  await until(()=>f.document.querySelector('.curated-owner')&&f.calls.some(c=>c.action==='inspect'));
  const candidates=[...f.document.querySelectorAll('[data-curated-candidate]')];
  assert.deepEqual(candidates.map(c=>c.dataset.application),['APP-TWO','APP-THREE']);
  assert.ok(candidates.every(c=>c.querySelector('[data-curated-slot]:checked')&&!c.querySelector('[data-curated-reviewed]').checked&&!c.querySelector('[data-curated-guest]').checked));
  assert.deepEqual(f.calls,[{action:'inspect'}]);
  assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});

test('Job Board inline shortlist appends only chosen new candidates to the existing presentation draft',async()=>{
 const item=existingSelection({can_prepare_candidates:true,revisionRounds:{used:0,limit:2,pending:null},models:[{id:MID,name:'Model A',job_id:'JOB-ONE',application_ref:'APP-ONE',slots:[1],guest_share:true}],participants:[{id:'3'.repeat(32),label:'ลูกค้า',role:'primary',status:'pending',revision:0,response:null}],summary:{total:1,submitted:0,pending:1,ranking:[]}});
 const hash='#'+new URLSearchParams([['jb_job','JOB-ONE'],['jb_record',RECORD],['jb_ref','APP-ONE'],['jb_ref','APP-THREE']]);
 const f=await ownerDom({sourceJob:'JOB-ONE',matches:threeMatches,hash,item});try{
  await until(()=>f.document.querySelector('[data-curated-preparation] [data-curated-candidate]'));
  const panel=f.document.querySelector('[data-curated-preparation]');
  assert.equal(panel.open,true);assert.deepEqual([...panel.querySelectorAll('[data-curated-candidate]')].map(c=>c.dataset.application),['APP-THREE']);
  assert.ok(panel.querySelector('[data-curated-slot]:checked'));assert.equal(panel.querySelector('[data-curated-reviewed]').checked,false);
  assert.deepEqual(f.calls,[{action:'inspect'}]);assert.equal(f.item.models.length,1);assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});

test('existing Job Board Presentation allows replacing a prior model without a new link or shortlist handoff',async()=>{
 const item=existingSelection({can_prepare_candidates:true,revisionRounds:{used:0,limit:2,pending:null},participants:[{id:'3'.repeat(32),label:'ลูกค้า',role:'primary',status:'pending',revision:0,response:null}],summary:{total:1,submitted:0,pending:1,ranking:[]}});
 const f=await ownerDom({sourceJob:'JOB-ONE',item,matches:threeMatches});try{
  await until(()=>!f.document.querySelector('#jb-shortlist').hidden);await button(f.document,'Presentation / ผลการเลือก').onclick();
  await until(()=>f.document.querySelector('[data-curated-preparation]'));const prep=f.document.querySelector('[data-curated-preparation]');
  prep.open=true;prep.querySelector('[data-curated-remove]').click();
  button(prep,'บันทึกการแก้ไข Presentation').click();assert.equal(f.calls.some(c=>c.action==='prepare_candidates'),false);
  button(prep,'เลือกโมเดลเพิ่มจากผู้สมัคร').click();await until(()=>prep.querySelector('[data-curated-candidate]'));
  const added=prep.querySelector('[data-curated-candidate]');approveCandidate(added,'permission');
  button(prep,'บันทึกการแก้ไข Presentation').click();
  await until(()=>f.calls.some(c=>c.action==='prepare_candidates'));const body=f.calls.find(c=>c.action==='prepare_candidates');
  assert.deepEqual(body.remove_model_ids,[MID]);assert.equal(body.candidates.length,1);
  assert.equal(f.item.presentation_id,PID);assert.equal(f.item.models.length,1);assert.notEqual(f.item.models[0].id,MID);
  assert.equal(f.calls.some(c=>c.action==='generate'),false);assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});

test('reissue requires the full reviewed Job Board selection and never resubmits the brief',async()=>{
 const item=existingSelection({state:'revoked',source_job_id:'JOB-ONE',revision:2,can_reissue:true});
 const hash='#'+new URLSearchParams([['jb_job','JOB-ONE'],['jb_record',RECORD],['jb_ref','APP-TWO'],['jb_ref','APP-THREE']]);
 const f=await ownerDom({sourceJob:'JOB-ONE',matches:threeMatches,hash,item});try{
  await until(()=>f.document.querySelector('[data-curated-reissue]'));
  const issue=f.document.querySelector('[data-curated-reissue]');
  issue.click();assert.equal(f.calls.length,1);
  const rows=[...f.document.querySelectorAll('[data-curated-candidate]')];
  rows.forEach(row=>approveCandidate(row));
  const photo=rows[1].querySelector('[data-curated-slot]:checked');
  photo.click();issue.click();assert.equal(f.calls.length,1);
  photo.click();issue.click();
  await until(()=>f.calls.length===2&&!f.document.querySelector('[data-curated-reissue]'));
  const next=f.calls[1];assert.equal(next.action,'reissue');assert.equal(next.expected_revision,2);
  assert.deepEqual(next.candidates.map(c=>c.application_ref),['APP-TWO','APP-THREE']);
  assert.equal(next.brief,undefined);assert.equal(next.participants,undefined);
  assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});

test('Vol. 2 starts with new Job Board picks only and no preapproved consent',async()=>{
 const item=existingSelection({source_job_id:'JOB-ONE',can_append_volume:true,revisionRounds:{used:0,limit:2,pending:null}});
 const hash='#'+new URLSearchParams([['jb_job','JOB-ONE'],['jb_record',RECORD],['jb_ref','APP-ONE'],['jb_ref','APP-THREE']]);
 const f=await ownerDom({sourceJob:'JOB-ONE',matches:threeMatches,hash,item});try{
  await until(()=>f.document.querySelector('[data-curated-volume] [data-curated-candidate]'));
  const panel=f.document.querySelector('[data-curated-volume]');
  assert.deepEqual([...panel.querySelectorAll('[data-curated-candidate]')].map(c=>c.dataset.application),['APP-THREE']);
  panel.querySelector('.curated-primary').click();
  assert.deepEqual(f.calls,[{action:'inspect'}]);
  approveCandidate(panel.querySelector('[data-curated-candidate]'));
  button(panel,'เผยแพร่ Vol. 2 บนลิงก์เดิม').click();
  await until(()=>f.document.body.textContent.includes('คัดลอกข้อความส่ง Vol. 2'));
  assert.deepEqual(f.calls.map(c=>c.action),['inspect','append_volume']);
  assert.equal(f.item.models[0].id,MID);
  assert.equal(f.item.models[1].application_ref,'APP-THREE');
  assert.equal(f.item.models[1].volume,2);
  assert.deepEqual(f.errors,[]);
 }finally{f.dom.window.close();}
});
