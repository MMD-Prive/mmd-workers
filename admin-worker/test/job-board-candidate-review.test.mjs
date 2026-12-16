import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAdminBroadcastRead, handleJobBoardContactAlert } from '../src/job-board-owner-publish.js';
import { matchApplication } from '../src/applicant-matching.js';
import { handlePublicJobBoardV2Request, createJobRecord } from '../../public-access-worker/src/public-job-board-v2.js';
import { jobBoardCandidateReview } from '../src/job-board-candidate-review.js';
import { handleSessionCreatorPageRequest } from '../src/session-creator-page-proxy.js';

function fixture(world='public') {
  const rows=new Map(); let writes=0;
  const job={...createJobRecord({brief:'Test job',world,status:'published'}),id:'JOB-TEST-ONE'};
  const ref='APP-TEST-ONE', prefix='public-job-board/v2/';
  const application={schema:'mmd_public_job_board_v2.application',application_ref:ref,job_id:job.id,submission_status:'submitted',workflow_status:'candidate_pending_owner',identity:{identity_class:'UNVERIFIED_CANDIDATE',verified_model_record_id:null},controls:{auto_bind:false},applicant:{nickname:'TEST',line_id:'test-line',phone:''},uploads:Array.from({length:10},(_,i)=>({slot:i+1,kind:i<8?'photo':i===8?'clip':'compcard',content_type:i===8?'video/mp4':'image/jpeg',key:prefix+'private-media/'+job.id+'/'+ref+'/'+(i+1)+(i===8?'.mp4':'.jpg')}))};
  rows.set(prefix+'jobs/'+job.id+'.json',JSON.stringify(job));
  const appKey=prefix+'applications/'+job.id+'/'+ref+'.json';rows.set(appKey,JSON.stringify(application));
  for(const u of application.uploads)rows.set(u.key,new Uint8Array([u.slot,7,8]));
  const env={PUBLIC_JOB_BOARD_SIGNING_SECRET:'local-test-signing-secret-32-characters',PUBLIC_ACCESS_EVIDENCE:{get:async key=>{if(!rows.has(key))return null;const data=rows.get(key);return {text:async()=>data,body:new Response(data).body}},list:async({prefix})=>({objects:[...rows.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))}),put:async()=>{writes++;throw Error('read must not write')}}};
  const adminEnv={PUBLIC_JOB_BOARD_WORKER:{fetch:r=>handlePublicJobBoardV2Request(r,env)}};
  const actor={id:'test-admin',role:'admin'};
  const read=(suffix='',who=actor)=>handleAdminBroadcastRead(new Request('https://mmdbkk.com/v1/admin/jobs/broadcast/'+job.id+'/candidates'+suffix),adminEnv,who);
  return {read,rows,application,appKey,env,writes:()=>writes};
}

test('existing admin scope reads job-bound submitted applicant and all ten media without mutations, including Private jobs',async()=>{
 for(const world of ['public','private']){
  const f=fixture(world), before=JSON.stringify([...f.rows]);
  const data=await (await f.read()).json();assert.equal(data.ok,true);assert.equal(data.job.id,'JOB-TEST-ONE');assert.equal(data.job.public.world,world);assert.equal(data.candidates[0].applicant.line_id,'test-line');
  for(let slot=1;slot<=10;slot++){const r=await f.read('/APP-TEST-ONE/media/'+slot);assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store, private');assert.equal(r.headers.get('cross-origin-resource-policy'),'same-origin');assert.deepEqual([...new Uint8Array(await r.arrayBuffer())],[slot,7,8]);}
  assert.equal(f.writes(),0);assert.equal(JSON.stringify([...f.rows]),before);assert.equal(data.candidates[0].identity.verified_model_record_id,null);assert.equal(data.candidates[0].controls.auto_bind,false);
 }
});

test('anonymous and non-admin actors cannot read either candidates or media',async()=>{
 const f=fixture();for(const actor of [null,{id:'test-model',role:'model'},{role:'admin'}])for(const suffix of ['', '/APP-TEST-ONE/media/1'])assert.equal((await f.read(suffix,actor)).status,401);
 const publicRead=await handlePublicJobBoardV2Request(new Request('https://sigil.mmdbkk.com/public/api/jobs/internal/jobs/JOB-TEST-ONE/candidates'),f.env);assert.equal(publicRead.status,403);
});

test('media rejects wrong application, cross-job record, cross-application key, dangerous MIME, absent object and unsubmitted draft',async()=>{
 const f=fixture();assert.equal((await f.read('/APP-OTHER/media/1')).status,404);
 for(const change of [a=>a.job_id='JOB-OTHER',a=>a.uploads[0].key='public-job-board/v2/private-media/JOB-OTHER/APP-OTHER/1.jpg',a=>a.uploads[0].content_type='text/html',a=>a.uploads[0].key+='missing',a=>a.submission_status='draft']){
 const a=structuredClone(f.application);change(a);f.rows.set(f.appKey,JSON.stringify(a));assert.equal((await f.read('/APP-TEST-ONE/media/1')).status,404);
 }
 assert.equal(f.writes(),0);
});

test('review is injected only on successful Job Board HTML, leaves composer and other pages intact',async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>new Response('<html><body><div id="root">composer</div></body></html>',{headers:{'content-type':'text/html'}});
 try{for(const page of ['job-board','all']){const html=await (await handleSessionCreatorPageRequest(new Request('https://mmdbkk.com/internal/admin/jobs/'+page))).text();assert.equal(html.includes('id="jb-review"'),page==='job-board');assert.ok(html.includes('composer'));}}
 finally{globalThis.fetch=original;}
 const html=jobBoardCandidateReview();const script=html.match(/<script>([\s\S]*)<\/script>/)[1];assert.doesNotThrow(()=>new Function(script));assert.ok(!html.includes('data-decision'));assert.ok(html.includes("credentials:'same-origin'"));
});

test('admin bridge forwards authenticated video range and preserves partial response headers',async()=>{
 const env={PUBLIC_JOB_BOARD_WORKER:{fetch:async r=>{assert.equal(r.headers.get('range'),'bytes=1-2');assert.match(r.headers.get('x-mmd-owner-scope'),/^[a-f0-9]{64}$/);return new Response(new Uint8Array([2,3]),{status:206,headers:{'content-type':'video/mp4','accept-ranges':'bytes','content-range':'bytes 1-2/4','content-length':'2','content-disposition':'inline; filename="clip.mp4"','content-security-policy':"default-src 'none'; sandbox"}})}}};
 const r=await handleAdminBroadcastRead(new Request('https://mmdbkk.com/v1/admin/jobs/broadcast/JOB-TEST/candidates/APP-TEST/media/9',{headers:{range:'bytes=1-2'}}),env,{id:'test-admin',role:'admin'});
 assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),'bytes 1-2/4');assert.equal(r.headers.get('content-length'),'2');assert.equal(r.headers.get('cache-control'),'no-store, private');assert.equal(r.headers.get('content-disposition'),'inline; filename="clip.mp4"');assert.equal(r.headers.get('content-security-policy'),"default-src 'none'; sandbox");assert.deepEqual([...new Uint8Array(await r.arrayBuffer())],[2,3]);
});

test('confidential callback has a separate owner review label, message and no profile-sharing implication',async()=>{
 const f=fixture();
 const a=structuredClone(f.application);a.application_kind='direct_contact';a.workflow_status='direct_contact_pending_owner';a.applicant.direct_contact_message='callback only';a.applicant.share_profile_consent=false;a.uploads=[];
 f.rows.set(f.appKey,JSON.stringify(a));
 const res=await f.read();assert.equal(res.status,200);
 const row=(await res.json()).candidates[0];
 assert.equal(row.application_kind,'direct_contact');assert.equal(row.applicant.direct_contact_message,'callback only');assert.equal(row.applicant.share_profile_consent,false);
 assert.equal((await f.read('/APP-TEST-ONE/media/1')).status,404);
 const html=jobBoardCandidateReview();assert.match(html,/ขอติดต่อส่วนตัว · ไม่ใช่ใบสมัคร/);assert.match(html,/message.textContent=profile.direct_contact_message/);assert.match(html,/ห้ามใช้เพื่อเสนอโปรไฟล์แก่ลูกค้า/);
 assert.doesNotThrow(()=>new Function(html.match(/<script>([\s\S]*)<\/script>/)[1]));
 assert.equal(f.writes(),0);
});

test('callback alert gateway rejects public and unclaimed requests without sending Telegram', async()=>{
 let sends=0;const env={AUTH_SERVICE_ADMIN_TO_TELEGRAM:'fixture',TELEGRAM_ROUTER:{fetch:async()=>{sends++;return Response.json({ok:true,telegram:{ok:true}})}},PUBLIC_JOB_BOARD_WORKER:{fetch:async()=>Response.json({ok:false},{status:404})}};
 const payload={job_id:'JOB-TEST',contact_ref:'APP-CONTACT-'+'a'.repeat(64)};
 const req=(host,caller,body=payload)=>new Request('https://'+host+'/__internal/job-board/direct-contact-alert',{method:'POST',headers:{'content-type':'application/json','x-mmd-service-caller':caller},body:JSON.stringify(body)});
 assert.equal((await handleJobBoardContactAlert(req('mmdbkk.com','public-access-worker'),env)).status,403);
 assert.equal((await handleJobBoardContactAlert(req('model-auth.internal','wrong-caller'),env)).status,403);
 assert.equal((await handleJobBoardContactAlert(req('model-auth.internal','public-access-worker',{job_id:'bad job',contact_ref:payload.contact_ref}),env)).status,400);
 assert.equal((await handleJobBoardContactAlert(req('model-auth.internal','public-access-worker'),env)).status,409);
 assert.equal(sends,0);
 const html=jobBoardCandidateReview();assert.match(html,/Telegram:/);assert.match(html,/ส่ง Telegram แล้ว/);assert.match(html,/deepLinkJob/);
});

function contactFixture(world='public') {
 const f=fixture(world),ref='APP-CONTACT-'+'a'.repeat(64);
 f.rows.delete(f.appKey);
 f.application={...f.application,application_ref:ref,application_kind:'direct_contact',workflow_status:'direct_contact_pending_owner',applicant:{...f.application.applicant,direct_contact_message:'Please review privately',share_profile_consent:false},uploads:[]};
 for(const [index,content_type] of ['image/png','video/mp4','audio/mpeg','application/pdf','text/html'].entries()){
  const slot=index+1,attachment_ref='DCA-'+String(slot).repeat(32);
  const upload={slot,kind:'attachment',attachment_ref,name:slot===5?'<img src=x onerror=alert(1)>.html':'ไฟล์เพิ่มเติม '+slot,content_type,bytes:3,sha256:'b'.repeat(64),key:'public-job-board/v2/private-media/JOB-TEST-ONE/'+ref+'/'+slot+'-'+attachment_ref+'.bin'};
  f.application.uploads.push(upload);f.rows.set(upload.key,new Uint8Array([slot,7,8]));
 }
 f.appKey='public-job-board/v2/applications/JOB-TEST-ONE/'+ref+'.json';f.rows.set(f.appKey,JSON.stringify(f.application));
 return f;
}

test('owner callback review opens safe media and downloads arbitrary files without executable same-origin content',async()=>{
 for(const world of ['public','private']){
  const f=contactFixture(world),ref=f.application.application_ref;
  const saved=(await (await f.read()).json()).candidates;
  assert.equal(saved.length,1);assert.equal(saved[0].applicant.share_profile_consent,false);
  for(const u of f.application.uploads){
   const r=await f.read('/'+ref+'/media/'+u.slot);assert.equal(r.status,200);
   assert.equal(r.headers.get('cache-control'),'no-store, private');assert.equal(r.headers.get('x-content-type-options'),'nosniff');assert.equal(r.headers.get('cross-origin-resource-policy'),'same-origin');assert.equal(r.headers.get('content-security-policy'),"default-src 'none'; sandbox");
   assert.equal(r.headers.get('content-type'),u.slot<=3?u.content_type:'application/octet-stream');
   assert.match(r.headers.get('content-disposition'),u.slot<=3?/^inline;/:/^attachment;/);
   assert.ok(r.headers.get('content-disposition').includes(encodeURIComponent(u.name).replace(/[!'()*]/g,c=>c==='!'?c:'%'+c.charCodeAt(0).toString(16).toUpperCase())));
   assert.deepEqual([...new Uint8Array(await r.arrayBuffer())],[u.slot,7,8]);
  }
  for(const type of ['image/svg+xml','application/zip','application/x-custom-format','text/javascript']){
   const a=structuredClone(f.application);a.uploads[0].content_type=type;a.uploads[0].name='folder/unsafe\r\nname\u202efile.bin';f.rows.set(f.appKey,JSON.stringify(a));
   const r=await f.read('/'+ref+'/media/1');assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'application/octet-stream');assert.match(r.headers.get('content-disposition'),/^attachment;/);assert.doesNotMatch(r.headers.get('content-disposition'),/[\r\n\u202e]/);
  }
  assert.equal(f.writes(),0);
 }
});

test('callback attachments keep owner authorization and exact job, application, slot and immutable object scope',async()=>{
 const f=contactFixture(),ref=f.application.application_ref,path='/'+ref+'/media/1';
 for(const actor of [null,{id:'model',role:'model'}])assert.equal((await f.read(path,actor)).status,401);
 assert.equal((await f.read('/APP-CONTACT-'+'b'.repeat(64)+'/media/1')).status,404);
 for(const change of [a=>a.job_id='JOB-OTHER',a=>a.submission_status='draft',a=>a.application_kind='ordinary',a=>a.uploads[0].kind='photo',a=>a.uploads[0].attachment_ref='DCA-'+'c'.repeat(32),a=>a.uploads[0].key=a.uploads[0].key.replace('/JOB-TEST-ONE/','/JOB-OTHER/'),a=>a.uploads[0].key=a.uploads[0].key.replace(ref,'APP-CONTACT-'+'c'.repeat(64)),a=>a.uploads[0].key=a.uploads[0].key.replace('/1-DCA-','/2-DCA-'),a=>a.uploads[0].key+='/../file.bin']){
  const a=structuredClone(f.application);change(a);f.rows.set(f.appKey,JSON.stringify(a));assert.equal((await f.read(path)).status,404);
 }
 const a=structuredClone(f.application);a.uploads[0].slot=6;f.rows.set(f.appKey,JSON.stringify(a));assert.equal((await f.read('/'+ref+'/media/6')).status,404);
 assert.equal(f.writes(),0);
});

test('actual owner review script renders contact attachments with literal filenames and authenticated media links', {timeout:2000}, async()=>{
 const f=contactFixture(),created=[];
 let complete;const rendered=new Promise(resolve=>{complete=resolve;});
 class Node {
  constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.style={};this.listeners={};this._text='';created.push(this);}
  append(...nodes){for(const node of nodes){if(node.parent){node.parent.children=node.parent.children.filter(x=>x!==node);}node.parent=this;this.children.push(node);}if(this.onAppend)this.onAppend();}
  replaceChildren(...nodes){this.children=[];this.append(...nodes);}
  addEventListener(type,fn){this.listeners[type]=fn;}
  set innerHTML(value){this.markup=value;if(this.tagName==='ARTICLE'&&value.includes('jb-media')){const media=new Node('div');media.className='jb-media';this.append(media);}}
  get innerHTML(){return this.markup||'';}
  set textContent(value){this._text=String(value);this.children=[];}
  get textContent(){return this._text+this.children.map(x=>x.textContent).join('');}
  querySelector(selector){return this.children.find(x=>selector==='.jb-media'&&x.className==='jb-media')||null;}
 }
 const controls=Object.fromEntries(['#jb-jobs','#jb-status','#jb-select','#jb-more','#jb-search','#jb-id','#jb-results','#jb-shortlist','#jb-shortlist-status','#jb-shortlist-next','#jb-shortlist-count'].map(id=>[id,new Node('div')]));
 controls['#jb-results'].onAppend=()=>{if(controls['#jb-results'].children.length)complete();};
 const root={querySelector:selector=>controls[selector]},document={getElementById:id=>id==='jb-review'?root:null,createElement:tag=>new Node(tag)};
 const fetch=async(url,options)=>{assert.equal(url,'/v1/admin/jobs/broadcast/JOB-TEST-ONE/candidates?page=1&owner_review=1');assert.equal(options.credentials,'same-origin');assert.equal(options.cache,'no-store');return Response.json({ok:true,job:{id:'JOB-TEST-ONE',public:{title:'Test job'}},candidates:[f.application],next_cursor:null});};
 const script=jobBoardCandidateReview().match(/<script>([\s\S]*)<\/script>/)[1];
 new Function('document','fetch','location',script)(document,fetch,{search:'?job_id=JOB-TEST-ONE'});
 await rendered;
 const figures=created.filter(n=>n.tagName==='FIGURE');assert.equal(figures.length,5);
 assert.equal(created.filter(n=>n.tagName==='IMG').length,1);assert.equal(created.filter(n=>n.tagName==='VIDEO').length,1);assert.equal(created.filter(n=>n.tagName==='AUDIO').length,1);
 assert.equal(created.filter(n=>['IFRAME','OBJECT','EMBED','SCRIPT'].includes(n.tagName)).length,0);
 for(const [index,figure] of figures.entries()){
  const upload=f.application.uploads[index],label=figure.children.find(n=>n.tagName==='FIGCAPTION'),link=figure.children.find(n=>n.tagName==='A');
  assert.equal(label.textContent,upload.name);assert.equal(link.href,'/v1/admin/jobs/broadcast/JOB-TEST-ONE/candidates/'+f.application.application_ref+'/media/'+upload.slot);assert.equal(link.rel,'noopener');assert.equal(link.target,'_blank');assert.equal(link.textContent,index<3?'เปิดไฟล์ขนาดเต็ม':'ดาวน์โหลดไฟล์');
 }
 assert.equal(created.some(n=>n.innerHTML.includes('<img src=x')),false);
 assert.match(controls['#jb-results'].textContent,/ห้ามใช้เพื่อเสนอโปรไฟล์แก่ลูกค้า/);
});

async function entrySettingsFixture({ world='public', mode, save, briefSave, closeSave, read, candidates, markup=jobBoardCandidateReview() }={}) {
 const { JSDOM }=await import('jsdom');
 let job={id:'JOB-20261214-4B0C9E512589',updated_at:'2026-12-14T12:00:00.000Z',status:'published',broadcast_url:'https://mmdbkk.com/j/4B0C9E512589',public:{world,listing_kind:'job',title:'งานเดิม',...(mode?{application_entry_mode:mode}:{})}};
 const calls=[];
 const dom=new JSDOM(markup,{url:'https://mmdbkk.com/internal/admin/jobs/job-board?job_id='+job.id,runScripts:'dangerously',beforeParse(window){window.fetch=async(url,options)=>{
  calls.push({url,options});assert.equal(options.credentials,'same-origin');
  if(options.method==='POST'){
   const body=JSON.parse(options.body);
   if(url.endsWith('/close')){
     assert.equal(url,'/v1/admin/jobs/broadcast/'+job.id+'/close');
     assert.deepEqual(body,{expected_updated_at:job.updated_at});
     const next={...job,status:'closed',updated_at:'2026-12-14T12:03:00.000Z'};
     if(closeSave)return closeSave({job,next,body,commit:(value=next)=>{job=value;}});
     job=next;return Response.json({ok:true,job});
   }
   if(url.endsWith('/brief')){
     assert.equal(url,'/v1/admin/jobs/broadcast/'+job.id+'/brief');
     assert.equal(body.expected_updated_at,job.updated_at);
     const next={...job,updated_at:'2026-12-14T12:02:00.000Z',public:{...job.public,...Object.fromEntries(Object.entries(body.fields).filter(([k])=>k!=='owner_note'&&k!=='media_count')),media_requirements:{count:body.fields.media_count||job.public.media_requirements?.count||8},brief_revision:(job.public.brief_revision||1)+1},protected:{owner_note:body.fields.owner_note||job.protected?.owner_note||''}};
     if(briefSave)return briefSave({job,next,body,commit:()=>{job=next;}});
     job=next;return Response.json({ok:true,job});
   }
   assert.equal(url,'/v1/admin/jobs/broadcast/'+job.id+'/entry-mode');assert.equal(body.expected_updated_at,job.updated_at);
   const next={...job,updated_at:'2026-12-14T12:01:00.000Z',public:{...job.public,application_entry_mode:body.application_entry_mode}};
   if(save)return save({job,next,commit:()=>{job=next;}});
   job=next;return Response.json({ok:true,job});
  }
  if(url.includes('/candidates?page=1')){const response=await (candidates?candidates({job}):Response.json({ok:true,job,candidates:[]}));const data=await response.json();return Response.json({...data,next_cursor:data.next_cursor??null},{status:response.status});}
  assert.equal(url,'/v1/admin/jobs/broadcast/'+job.id);
  if(read)return read({job});
  return Response.json({ok:true,job});
 }}});
 const q=selector=>dom.window.document.querySelector(selector);
 for(let n=0;n<50&&q('#jb-entry-settings').hidden;n++)await new Promise(resolve=>setImmediate(resolve));
 assert.equal(q('#jb-entry-settings').hidden,false);
 const choose=mode=>{q('#jb-entry-mode').value=mode;q('#jb-entry-mode').dispatchEvent(new dom.window.Event('change'));};
 return {dom,q,calls,choose,job:()=>job};
}

test('owner can switch an existing broadcast to backup and back through the rendered control without replacing its link',async()=>{
 const f=await entrySettingsFixture();try{
  assert.equal(f.q('#jb-entry-mode').value,'my_model');assert.equal(f.q('#jb-entry-save').disabled,true);
  assert.equal(f.q('#jb-entry-settings').open,false);
  f.choose('direct');assert.equal(f.q('#jb-entry-save').disabled,false);await f.q('#jb-entry-save').onclick();
  assert.equal(f.job().public.application_entry_mode,'direct');assert.equal(f.q('#jb-entry-link').href,'https://mmdbkk.com/j/4B0C9E512589');
  assert.match(f.q('#jb-entry-status').textContent,/บันทึกแล้ว/);assert.match(f.q('#jb-entry-current').textContent,/ส่งตรงผ่าน Job Board/);
  f.choose('my_model');await f.q('#jb-entry-save').onclick();
  assert.equal(f.job().public.application_entry_mode,'my_model');assert.equal(f.calls.filter(c=>c.options.method==='POST').length,2);
 }finally{f.dom.window.close();}
});

test('owner recovers an ambiguous saved mode by readback and never automatically resends the mutation',async()=>{
 const f=await entrySettingsFixture({save:({commit})=>{commit();throw Error('connection_lost');}});try{
  f.choose('direct');await f.q('#jb-entry-save').onclick();
  assert.equal(f.calls.filter(c=>c.options.method==='POST').length,1);
  assert.equal(f.q('#jb-entry-mode').value,'direct');assert.match(f.q('#jb-entry-status').textContent,/บันทึกแล้ว/);
 }finally{f.dom.window.close();}
});

test('owner refreshes a conflicting mode instead of silently overwriting another update',async()=>{
 const f=await entrySettingsFixture({save:()=>Response.json({ok:false,error:'job_entry_mode_conflict'},{status:409})});try{
  f.choose('direct');await f.q('#jb-entry-save').onclick();
  assert.equal(f.q('#jb-entry-mode').value,'my_model');assert.match(f.q('#jb-entry-status').textContent,/แก้ไขล่าสุด/);
  assert.equal(f.calls.filter(c=>c.options.method==='POST').length,1);
 }finally{f.dom.window.close();}
});

test('close readback confirms a lost success and never automatically repeats an uncertain or conflicting close',async()=>{
 for(const outcome of ['saved','uncertain','conflict']){
  const f=await entrySettingsFixture({closeSave:({job,commit})=>{
   if(outcome==='saved'){commit();throw Error('connection_lost');}
   if(outcome==='conflict'){commit({...job,updated_at:'2026-12-14T12:04:00.000Z',public:{...job.public,title:'บรีฟล่าสุด'}});return Response.json({ok:false,error:'job_close_conflict'},{status:409});}
   throw Error('connection_lost');
  }});try{
   await f.q('#jb-close').onclick();
   assert.equal(f.calls.filter(call=>call.options.method==='POST').length,1);
   assert.equal(f.q('#jb-close').hidden,outcome==='saved');
   assert.equal(f.q('#jb-close').disabled,false);
   assert.match(f.q('#jb-close-status').textContent,outcome==='saved'?/ปิดรับสมัครแล้ว/:outcome==='conflict'?/มีการแก้ไขล่าสุด/:/ยังยืนยันการปิดรับสมัครไม่ได้/);
   assert.equal(f.calls.filter(call=>call.url==='/v1/admin/jobs/broadcast/'+f.job().id).length,1,'an ambiguous mutation is checked by GET');
   if(outcome==='conflict')assert.equal(f.q('#jb-brief-form [name="title"]').value,'บรีฟล่าสุด');
  }finally{f.dom.window.close();}
 }
});

test('closing the selected job defeats an older read and never restores a job after selection is cleared',async()=>{
 for(const clear of [false,true]){
  let count=0,releaseRead,releaseClose;
  const f=await entrySettingsFixture({
   candidates:({job})=>++count===2?new Promise(resolve=>{releaseRead=()=>resolve(Response.json({ok:true,job,candidates:[]}));}):Response.json({ok:true,job,candidates:[]}),
   closeSave:({next,commit})=>new Promise(resolve=>{releaseClose=()=>{commit();resolve(Response.json({ok:true,job:next}));};}),
  });try{
   const closing=f.q('#jb-close').onclick();assert.equal(f.q('#jb-close').disabled,true);
   await f.q('#jb-close').onclick();assert.equal(f.calls.filter(call=>call.options.method==='POST').length,1);
   f.q('#jb-search').onsubmit({preventDefault(){}});assert.equal(typeof releaseRead,'function');
   if(clear){f.q('#jb-select').value='';f.q('#jb-select').onchange();}
   releaseClose();await closing;
   releaseRead();await new Promise(resolve=>setImmediate(resolve));
   assert.equal(f.q('#jb-close-controls').hidden,clear);
   if(!clear){assert.equal(count,3);assert.equal(f.q('#jb-close').hidden,true);assert.match(f.q('#jb-close-status').textContent,/ปิดรับสมัครแล้ว/);}
   else assert.match(f.q('#jb-status').textContent,/เลือกงาน/);
   assert.equal(f.calls.filter(call=>call.options.method==='POST').length,1);
  }finally{f.dom.window.close();}
 }
});

test('Private mode remains visibly MY MODEL and the rendered control cannot submit a direct switch',async()=>{
 const f=await entrySettingsFixture({world:'private'});try{
  assert.equal(f.q('#jb-entry-mode').disabled,true);assert.equal(f.q('#jb-entry-save').disabled,true);
  assert.match(f.q('#jb-entry-hint').textContent,/ยืนยันตัวตน/);
  f.choose('direct');await f.q('#jb-entry-save').onclick();
  assert.equal(f.calls.filter(c=>c.options.method==='POST').length,0);
 }finally{f.dom.window.close();}
});

test('owner review distinguishes verified Telegram contact from an unbound Model identity',async()=>{
 const application={schema:'mmd_public_job_board_v2.application',application_ref:'APP-CONTACT-CHECK',submission_status:'submitted',workflow_status:'candidate_pending_owner',identity:{identity_class:'UNVERIFIED_CANDIDATE',verified_model_record_id:null},applicant:{nickname:'Test Applicant',line_id:'test-contact'},uploads:[],notification_contact:{telegram:{verified:true,telegram_user_id:'123456789',telegram_username:'test_model',verified_at:'2026-12-14T12:00:00.000Z'}}};
 const f=await entrySettingsFixture({candidates:({job})=>Response.json({ok:true,job,candidates:[application]})});try{
  const note=f.q('.jb-telegram-contact');assert.ok(note);assert.match(note.textContent,/Telegram ยืนยันแล้ว/);
  assert.equal(note.querySelector('a').href,'https://t.me/test_model');
  assert.match(f.q('#jb-results').textContent,/ยังไม่ผูก Model/);assert.doesNotMatch(f.q('#jb-results').textContent,/123456789/);
 }finally{f.dom.window.close();}
});

test('owner review shows the stored customer message as literal multiline text alongside the same application media',async()=>{
 const stored=fixture();
 const message='สวัสดีครับ ยินดีที่ได้รู้จัก\n  <img src=x onerror="alert(1)">\n<script>alert(2)</script> & ข้อความถึงลูกค้า';
 stored.application.applicant.customer_message=message;
 stored.application.applicant.work_scope='ขอบเขตงานสำหรับตรวจหลังบ้าน';
 stored.rows.set(stored.appKey,JSON.stringify(stored.application));
 const before=JSON.stringify([...stored.rows]);
 const response=await stored.read();assert.equal(response.status,200);
 const {candidates}=await response.json();
 assert.equal(candidates[0].applicant.customer_message,message);
 const f=await entrySettingsFixture({candidates:({job})=>Response.json({ok:true,job,candidates})});try{
  const article=f.q('#jb-results article'),box=article.querySelector('.jb-customer-message');
  assert.ok(box,'the owner sees the applicant’s customer-directed message');
  assert.equal(box.querySelector('strong').textContent,'ข้อความถึงลูกค้า');
  assert.equal(box.querySelector('p').textContent,message);
  assert.equal(box.querySelector('p').style.whiteSpace,'pre-wrap');
  assert.equal(box.querySelectorAll('img,script,a').length,0,'message markup is displayed literally, never interpreted');
  assert.doesNotMatch(box.textContent,/ขอบเขตงานสำหรับตรวจหลังบ้าน/);
  assert.equal(article.querySelectorAll('.jb-media figure').length,10,'photos, clip and compcard remain in this applicant card');
  assert.equal(f.calls.some(call=>call.options.method==='POST'),false);
  assert.equal(stored.writes(),0);assert.equal(JSON.stringify([...stored.rows]),before);
 }finally{f.dom.window.close();}
});

test('owner review omits the customer-message section for old and blank records',async()=>{
 const base=fixture().application;
 const candidates=[undefined,'',' \n\t '].map((value,index)=>({
  ...base,application_ref:'APP-LEGACY-'+index,uploads:[],
  applicant:{nickname:'Legacy '+index,line_id:'test-line',...(value===undefined?{}:{customer_message:value})},
 }));
 const f=await entrySettingsFixture({candidates:({job})=>Response.json({ok:true,job,candidates})});try{
  assert.equal(f.dom.window.document.querySelectorAll('#jb-results article').length,3);
  assert.equal(f.q('#jb-results').querySelector('.jb-customer-message'),null);
  assert.doesNotMatch(f.q('#jb-results').textContent,/ข้อความถึงลูกค้า/);
 }finally{f.dom.window.close();}
});

test('clearing the selected job hides its mutation control and cancels an older pending read',async()=>{
 let count=0,release;
 const f=await entrySettingsFixture({candidates:({job})=>{
  if(++count===1)return Response.json({ok:true,job,candidates:[]});
  return new Promise(resolve=>{release=()=>resolve(Response.json({ok:true,job,candidates:[]}));});
 }});try{
  f.choose('direct');
  f.q('#jb-select').value='';f.q('#jb-select').onchange();
  assert.equal(f.q('#jb-entry-settings').hidden,true);
  assert.equal(f.q('#jb-close-controls').hidden,true);
  await f.q('#jb-entry-save').onclick();
  await f.q('#jb-close').onclick();
  assert.equal(f.calls.filter(c=>c.options.method==='POST').length,0);
  f.q('#jb-id').value=f.job().id;f.q('#jb-search').onsubmit({preventDefault(){}});
  assert.equal(typeof release,'function');
  f.q('#jb-select').value='';f.q('#jb-select').onchange();
  release();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.q('#jb-entry-settings').hidden,true);
  assert.match(f.q('#jb-status').textContent,/เลือกงาน/);
  await f.q('#jb-entry-save').onclick();
  assert.equal(f.calls.filter(c=>c.options.method==='POST').length,0);
 }finally{f.dom.window.close();}
});

test('a read started during a mode change cannot restore the old mode after the save completes',async()=>{
 let count=0,releaseRead,releaseSave;
 const f=await entrySettingsFixture({
  candidates:({job})=>{
   if(++count!==2)return Response.json({ok:true,job,candidates:[]});
   return new Promise(resolve=>{releaseRead=()=>resolve(Response.json({ok:true,job,candidates:[]}));});
  },
  save:({next,commit})=>new Promise(resolve=>{releaseSave=()=>{commit();resolve(Response.json({ok:true,job:next}));};}),
 });try{
  f.choose('direct');const saving=f.q('#jb-entry-save').onclick();
  f.q('#jb-search').onsubmit({preventDefault(){}});
  assert.equal(typeof releaseRead,'function');assert.equal(typeof releaseSave,'function');
  releaseSave();await saving;
  assert.equal(count,3,'refresh the selected job after its concurrent save');
  assert.equal(f.q('#jb-entry-mode').value,'direct');
  releaseRead();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.q('#jb-entry-mode').value,'direct');
  assert.match(f.q('#jb-entry-status').textContent,/บันทึกแล้ว/);
  assert.equal(f.calls.filter(c=>c.options.method==='POST').length,1);
 }finally{f.dom.window.close();}
});

test('per-job owner can edit the r5 brief repeatedly while the broadcast entry and link stay stable',async()=>{
 const f=await entrySettingsFixture();try{
  assert.equal(f.q('#jb-brief-settings').hidden,false);
  assert.equal(f.q('#jb-brief-settings').open,false);
  const title=f.q('#jb-brief-form [name="title"]'),venue=f.q('#jb-brief-form [name="venue_name"]');
  title.value='บรีฟแก้ครั้งแรก';venue.value='โรงแรมใหม่';
  const form=f.q('#jb-brief-form'),approved=f.q('#jb-brief-reviewed');
  form.dispatchEvent(new f.dom.window.Event('submit',{cancelable:true,bubbles:true}));
  assert.equal(f.calls.filter(c=>c.options.method==='POST').length,0,'explicit public-copy review is required');
  approved.checked=true;form.dispatchEvent(new f.dom.window.Event('submit',{cancelable:true,bubbles:true}));
  for(let n=0;n<70&&!f.q('#jb-brief-status').textContent.includes('บันทึกบรีฟแล้ว');n++)await new Promise(resolve=>setImmediate(resolve));
  assert.match(f.q('#jb-brief-status').textContent,/บันทึกบรีฟแล้ว/);
  assert.equal(f.job().public.title,'บรีฟแก้ครั้งแรก');
  assert.equal(f.job().public.venue_name,'โรงแรมใหม่');
  assert.equal(f.q('#jb-entry-mode').value,'my_model');
  assert.equal(f.q('#jb-entry-link').href,'https://mmdbkk.com/j/4B0C9E512589');
  title.value='บรีฟแก้ครั้งที่สอง';approved.checked=true;
  form.dispatchEvent(new f.dom.window.Event('submit',{cancelable:true,bubbles:true}));
  for(let n=0;n<70&&f.job().public.title!=='บรีฟแก้ครั้งที่สอง';n++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.job().public.title,'บรีฟแก้ครั้งที่สอง');
  assert.equal(f.calls.filter(c=>c.options.method==='POST').length,2);
  assert.equal(f.q('#jb-entry-link').href,'https://mmdbkk.com/j/4B0C9E512589');
 }finally{f.dom.window.close();}
});

test('brief edit network failure preserves what owner typed and requires re-review',async()=>{
 const f=await entrySettingsFixture({briefSave:()=>Response.json({ok:false,error:'job_brief_conflict'},{status:409})});try{
  const title=f.q('#jb-brief-form [name="title"]'),approved=f.q('#jb-brief-reviewed');
  title.value='ห้ามทำบรีฟที่พิมพ์หาย';approved.checked=true;
  f.q('#jb-brief-form').dispatchEvent(new f.dom.window.Event('submit',{cancelable:true,bubbles:true}));
  for(let n=0;n<70&&!f.q('#jb-brief-status').textContent.includes('ข้อความที่พิมพ์ยังอยู่');n++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(title.value,'ห้ามทำบรีฟที่พิมพ์หาย');assert.equal(approved.checked,false);
  assert.match(f.q('#jb-brief-status').textContent,/กรุณาตรวจและยืนยันใหม่/);
  assert.equal(f.job().public.title,'งานเดิม');
  assert.equal(f.calls.filter(c=>c.options.method==='POST').length,1);
 }finally{f.dom.window.close();}
});

test('bundled Internal Job Board changes mode and closes the existing job while preserving candidate and Curated access',async()=>{
 const {build}=await import('esbuild');const {fileURLToPath}=await import('node:url');
 const built=await build({entryPoints:[fileURLToPath(new URL('../../immigrate-worker/src/internal-pages.ts',import.meta.url))],bundle:true,format:'esm',platform:'browser',target:'es2022',keepNames:true,write:false});
 const compiled=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
 const markup=await compiled.renderJobBoardPage().text();
 const application=fixture().application;
 application.curated_application={queue_state:'released',admission_round:'R2',delivery:'contact_unverified',continuation_url:'https://sigil.mmdbkk.com/public/api/jobs/curated/jbc_'+'a'.repeat(32)+'#t=fixture-continuation'};
 const f=await entrySettingsFixture({markup,candidates:({job})=>Response.json({ok:true,job,candidates:[application]})});try{
  assert.equal(f.q('#job-board-entry-mode').value,'my_model');
  assert.equal(f.q('#jb-entry-mode').value,'my_model');
  f.choose('direct');await f.q('#jb-entry-save').onclick();
  assert.equal(f.q('#jb-entry-mode').value,'direct');
  assert.equal(f.q('#jb-entry-link').href,'https://mmdbkk.com/j/4B0C9E512589');
  assert.equal(f.q('#job-board-entry-mode').value,'my_model','existing-job control does not change the new-job composer');
  assert.match(f.q('#jb-entry-status').textContent,/บันทึกแล้ว/);
  const results=f.q('#jb-results').innerHTML,link=f.q('#jb-entry-link').href,selected=[];
  f.q('#jb-review').addEventListener('mmd-job-board-selected',event=>selected.push(event.detail.job));
  assert.equal(f.q('#jb-close-controls').hidden,false);assert.equal(f.q('#jb-close').hidden,false);
  await f.q('#jb-close').onclick();
  assert.equal(f.job().status,'closed');assert.equal(f.q('#jb-close').hidden,true);
  assert.match(f.q('#jb-close-status').textContent,/ปิดรับสมัครแล้ว.*คัดเลือกต่อได้/);
  assert.equal(f.q('#jb-results').innerHTML,results,'closing intake does not clear applicant cards, media or R2 links');
  assert.equal(f.q('#jb-entry-link').href,link);assert.equal(f.q('#jb-owner-request').hidden,false);
  assert.equal(selected.at(-1).status,'closed','the existing owner binding receives the authoritative closed job');
  assert.ok([...f.q('#jb-results').querySelectorAll('a')].some(a=>a.textContent==='เปิดใบสมัครต่อ'));
  await f.q('#jb-close').onclick();assert.equal(f.calls.filter(call=>call.url.endsWith('/close')).length,1);
 }finally{f.dom.window.close();}
});


test('owner overview summaries count submitted applications separately from drafts and contacts without returning applicant details',async()=>{
 const f=fixture();const prefix='public-job-board/v2/applications/JOB-TEST-ONE/';
 for(const [ref,kind,status] of [['APP-CONTACT-fixture','direct_contact','submitted'],['APP-DRAFT','application','draft']]){
   f.rows.set(prefix+ref+'.json',JSON.stringify({...f.application,application_ref:ref,application_kind:kind,submission_status:status}));
 }
 const data=await (await f.read('?page=1&summary=1')).json();
 assert.deepEqual(data,{ok:true,job:{id:'JOB-TEST-ONE'},counts:{applications:1,contacts:1,drafts:1,qa:0},next_cursor:null});
 assert.equal(f.writes(),0);assert.equal((await f.read('?page=1&summary=1',{id:'model',role:'model'})).status,401);
});

test('owner review labels are persisted separately from listing, protected from cross-origin and stale writes',async()=>{
 const f=fixture(),bucket=f.env.PUBLIC_ACCESS_EVIDENCE,key='public-job-board/v2/owner-review/JOB-TEST-ONE.json',original=f.rows.get('public-job-board/v2/jobs/JOB-TEST-ONE.json');
 const get=bucket.get;let etag='0';
 bucket.get=async k=>{const obj=await get(k);return k===key&&obj?{...obj,etag}:obj};
 bucket.put=async(k,value,options)=>{assert.equal(k,key);if(f.rows.has(k)?options.onlyIf.etagMatches!==etag:options.onlyIf.etagDoesNotMatch!=='*')return null;f.rows.set(k,value);etag=String(Number(etag)+1);return {etag}};
 const admin={PUBLIC_JOB_BOARD_WORKER:{fetch:r=>handlePublicJobBoardV2Request(r,f.env)}};
 const url='https://mmdbkk.com/v1/admin/jobs/broadcast/JOB-TEST-ONE/owner-review',actor={id:'owner',role:'owner'};
 const post=(body,who=actor,origin='https://mmdbkk.com')=>handleAdminBroadcastRead(new Request(url,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}),admin,who);
 const body={kind:'qa',completion:'completed',expected_revision:null};
 assert.equal((await post(body,{id:'model',role:'model'})).status,401);
 assert.equal((await post(body,actor,'https://example.org')).status,403);
 assert.equal((await post({...body,status:'closed'})).status,400);
 const result=await (await post(body)).json();assert.equal(result.ok,true);assert.equal(result.owner_review.kind,'qa');
 assert.equal((await post(body)).status,409);
 const list=await (await handleAdminBroadcastRead(new Request('https://mmdbkk.com/v1/admin/jobs/broadcast?limit=50&owner_review=1'),admin,actor)).json();
 assert.equal(list.jobs[0].owner_review.completion,'completed');
 assert.equal(list.jobs[0].status,'published');assert.equal(f.rows.get('public-job-board/v2/jobs/JOB-TEST-ONE.json'),original);
 const data=await (await f.read('?page=1&owner_review=1')).json();assert.equal(data.job.owner_review.revision,result.owner_review.revision);
 const changed=await (await post({kind:'real',completion:'in_progress',expected_revision:result.owner_review.revision})).json();
 assert.equal(changed.owner_review.kind,'real');assert.equal(changed.owner_review.completion,'in_progress');
});

test('overview opens automatically, shows scoped counts and test filter, then opens one job and returns',async()=>{
 const {JSDOM}=await import('jsdom');const calls=[],errors=[];
 const jobs=[
 {id:'JOB-20261214-4B0C9E512589',status:'published',public:{title:'EN casting',world:'public'},created_at:'2026-12-14T12:00:00Z',owner_review:{kind:'real',completion:'in_progress',revision:'r1'}},
 {id:'JOB-OTHER',status:'closed',public:{title:'Closed intake'},owner_review:{kind:'real',completion:'completed',revision:'r2'}},
 {id:'JOB-QA-FIXTURE',status:'draft',public:{title:'QA fixture'},owner_review:null}];
 const dom=new JSDOM(jobBoardCandidateReview(),{url:'https://mmdbkk.com/internal/admin/jobs/job-board',runScripts:'dangerously',beforeParse(window){window.fetch=async(url,opts)=>{
  calls.push(url);assert.equal(opts.credentials,'same-origin');const u=new URL(url,'https://mmdbkk.com');
  if(u.pathname==='/v1/admin/jobs/broadcast')return Response.json({ok:true,jobs,next_cursor:null});
  const job=jobs.find(j=>u.pathname.includes('/'+j.id+'/'));assert.ok(job);
  if(u.searchParams.get('summary'))return Response.json({ok:true,job:{id:job.id},counts:{applications:job.id===jobs[0].id?18:0,contacts:1,drafts:2,qa:1},next_cursor:null});
  return Response.json({ok:true,job,candidates:[],next_cursor:null});
 };window.addEventListener('error',event=>errors.push(event.message));}});
 const q=s=>dom.window.document.querySelector(s);const tick=async fn=>{for(let i=0;i<100&&!fn();i++)await new Promise(r=>setImmediate(r));assert.ok(fn());};
 try{
  await tick(()=>q('[data-count="'+jobs[0].id+'"]')?.textContent.includes('18'));
  assert.equal(dom.window.document.querySelectorAll('.jb-board-card').length,2);
  assert.match(q('[data-job-id="JOB-OTHER"]').textContent,/งานจบแล้ว/);
  assert.match(q('#jb-board-summary').textContent,/ระบุ QA 1/);
  q('#jb-board-filter').value='qa';q('#jb-board-filter').dispatchEvent(new dom.window.Event('change'));
  assert.equal(dom.window.document.querySelectorAll('.jb-board-card').length,1);assert.match(q('.jb-board-card').textContent,/QA fixture/);
  q('#jb-board-filter').value='all';q('#jb-board-filter').dispatchEvent(new dom.window.Event('change'));
  q('[data-job-id="'+jobs[0].id+'"]').click();
  await tick(()=>!q('#jb-owner-review').hidden&&q('#jb-status').textContent.includes('ตรวจครบทุกหน้า'));
  assert.equal(q('#jb-overview').hidden,true);assert.equal(q('#jb-review-kind').value,'real');assert.equal(q('#jb-review-completion').value,'in_progress');
  q('#jb-back').click();assert.equal(q('#jb-overview').hidden,false);assert.equal(errors.length,0);
 }finally{dom.window.close();}
});

test('dashboard metadata opt-in does not change matching reads; inaccessible metadata cannot block applicants',async()=>{
 const f=fixture(),bucket=f.env.PUBLIC_ACCESS_EVIDENCE,original=bucket.get;let reviewReads=0;
 bucket.get=async(key,...args)=>{if(key.includes('/owner-review/')){reviewReads++;throw Error('fixture metadata unavailable');}return original(key,...args);};
 const admin={PUBLIC_JOB_BOARD_WORKER:{fetch:r=>handlePublicJobBoardV2Request(r,f.env)}};
 const actor={id:'owner',role:'owner'},list=async(query)=>handleAdminBroadcastRead(new Request('https://mmdbkk.com/v1/admin/jobs/broadcast?limit=50'+query),admin,actor);
 const legacy=await (await f.read('?page=1')).json();assert.equal(legacy.ok,true);assert.equal(legacy.candidates.length,1);assert.equal(Object.hasOwn(legacy.job,'owner_review'),false);
 const listing=await (await list('')).json();assert.equal(listing.ok,true);assert.equal(Object.hasOwn(listing.jobs[0],'owner_review'),false);
 const summary=await (await f.read('?page=1&summary=1')).json();assert.equal(summary.counts.applications,1);assert.equal(reviewReads,0);
 const dashboard=await (await f.read('?page=1&owner_review=1')).json();assert.equal(dashboard.ok,true);assert.equal(dashboard.candidates.length,1);assert.equal(dashboard.job.owner_review_unavailable,true);assert.equal(Object.hasOwn(dashboard.job,'owner_review'),false);
 const board=await (await list('&owner_review=1')).json();assert.equal(board.ok,true);assert.equal(board.jobs[0].owner_review_unavailable,true);assert.equal(reviewReads,2);assert.equal(f.writes(),0);
});

test('released applicant shows the Telegram result once even if LINE was unavailable', async()=>{
 const f=await entrySettingsFixture({candidates:({job})=>Response.json({ok:true,job,candidates:[{
  job_id:job.id,application_ref:'APP-TELEGRAM-1',submission_status:'submitted',applicant:{nickname:'Fixture'},
  curated_job_status:{kind:'released',delivery:'sent',line_status:'manual_review',model_telegram_status:'sent',telegram_status:'sent'},
  curated_application:{delivery:'manual_review',queue_state:'released',completion:'completed',admission_round:'R2'}
 }]})});
 try {
  const text=f.q('#jb-results').textContent;
  assert.match(text,/Telegram Model ส่งแล้ว/);
  assert.match(text,/รับทราบแล้ว · ให้ช่วยดูงานอื่นต่อ/);
  assert.doesNotMatch(text,/ต้องติดต่อต่อเอง|ต้องตรวจสอบและติดต่อเอง/);
 } finally {f.dom.window.close();}
});

test('screening is owner-only, reversible, scoped and independent of the application and R2 media',async()=>{
 const f=fixture(),bucket=f.env.PUBLIC_ACCESS_EVIDENCE,ref=f.application.application_ref,job=f.application.job_id,key='public-job-board/v2/owner-screening/'+job+'/'+ref+'.json';
 const before=f.rows.get(f.appKey),get=bucket.get;let etag='0';
 bucket.get=async k=>{const result=await get(k);return k===key&&result?{...result,etag}:result;};
 bucket.put=async(k,value,options)=>{assert.equal(k,key);if(f.rows.has(k)?options.onlyIf.etagMatches!==etag:options.onlyIf.etagDoesNotMatch!=='*')return null;f.rows.set(k,value);etag=String(Number(etag)+1);return{etag};};
 const admin={PUBLIC_JOB_BOARD_WORKER:{fetch:r=>handlePublicJobBoardV2Request(r,f.env)}},actor={id:'owner',role:'owner'};
 const post=(body,who=actor,origin='https://mmdbkk.com',target=ref)=>handleAdminBroadcastRead(new Request('https://mmdbkk.com/v1/admin/jobs/broadcast/'+job+'/candidates/'+target+'/screening',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}),admin,who);
 const body={excluded:true,expected_revision:null};
 assert.equal((await post(body,null)).status,401);assert.equal((await post(body,actor,'https://example.org')).status,403);
 assert.equal((await post({...body,remove:true})).status,400);assert.equal((await post(body,actor,'https://mmdbkk.com','APP-OTHER')).status,404);
 const saved=await (await post(body)).json();assert.equal(saved.ok,true);assert.equal(saved.owner_screening.excluded,true);
 assert.equal((await post(body)).status,409);
 for(const suffix of ['', '?page=1']){const data=await (await f.read(suffix)).json();assert.equal(data.candidates[0].owner_screening.excluded,true);assert.equal(data.candidates[0].workflow_status,'candidate_pending_owner');}
 assert.equal(f.rows.get(f.appKey),before);assert.deepEqual([...new Uint8Array(await (await f.read('/'+ref+'/media/1')).arrayBuffer())],[1,7,8]);
 const restored=await (await post({excluded:false,expected_revision:saved.owner_screening.revision})).json();assert.equal(restored.owner_screening.excluded,false);
 assert.equal((await (await f.read('?page=1')).json()).candidates[0].owner_screening.excluded,false);assert.equal(f.rows.get(f.appKey),before);
});

test('Job Board screening button hides the applicant in a collapsed tray and restores after a fresh server read',async()=>{
 const {JSDOM}=await import('jsdom'),f=fixture(),job=JSON.parse(f.rows.get('public-job-board/v2/jobs/JOB-TEST-ONE.json')),row=structuredClone(f.application),calls=[];
 const dom=new JSDOM(jobBoardCandidateReview(),{url:'https://mmdbkk.com/internal/admin/jobs/job-board?job_id='+job.id,runScripts:'dangerously',beforeParse(window){window.fetch=async(url,opts)=>{
  if(opts.method==='POST'){const body=JSON.parse(opts.body);calls.push(body);row.owner_screening={excluded:body.excluded,revision:crypto.randomUUID()};return Response.json({ok:true,job_id:job.id,application_ref:row.application_ref,owner_screening:row.owner_screening});}
  return Response.json({ok:true,job,candidates:[row],next_cursor:null});
 };}});
 const q=s=>dom.window.document.querySelector(s),tick=async check=>{for(let i=0;i<100&&!check();i++)await new Promise(r=>setImmediate(r));assert.ok(check());};
 try{await tick(()=>q('[data-jb-screening]'));q('[data-jb-screening]').click();await tick(()=>q('[data-jb-excluded]'));
  assert.equal(q('[data-jb-excluded]').open,false);assert.match(q('[data-jb-excluded]').textContent,/คัดออกแล้ว · 1 คน/);
  assert.equal(q('[data-jb-excluded] [data-jb-screening]').textContent,'กู้คืนผู้สมัคร');
  q('[data-jb-excluded]').open=true;q('[data-jb-excluded] [data-jb-screening]').click();
  await tick(()=>!q('[data-jb-excluded]')&&q('[data-jb-screening]')?.textContent==='✕ คัดออก');
  assert.deepEqual(calls.map(c=>c.excluded),[true,false]);assert.equal(calls[0].expected_revision,null);assert.match(calls[1].expected_revision,/^[a-f0-9-]{36}$/);
 }finally{dom.window.close();}
});

test('invite and resend are per applicant, require confirmation and suppress double clicks',async()=>{
 const f=await entrySettingsFixture({candidates:({job})=>Response.json({ok:true,job,candidates:[1,2,3].map(i=>({
   job_id:job.id,application_ref:'APP-TEST-'+i,submission_status:'submitted',applicant:{nickname:'Fixture '+i},
   identity:i===1?{identity_class:'VERIFIED_LINE_MODEL',verified_model_record_id:'recABCDEFGHIJKLMN'}:{},
   ...(i===3?{notification_contact:{telegram:{verified:true}},curated_job_status:{kind:'selected',event_id:'a'.repeat(32),delivery:'manual_review'}}:{})
 }))})});
 try {
  const wnd=f.dom.window,got=[];
  wnd.fetch=async(url,options)=>{got.push(JSON.parse(options.body));return Response.json({ok:true,state:'accepted'})};
  const buttons=[...f.q('#jb-results').querySelectorAll('button')];
  const invites=buttons.filter(b=>b.textContent==='ส่งคำเชิญเชื่อม Telegram ผ่าน LINE');
  assert.equal(invites.length,2);
  assert.equal(invites.filter(b=>b.disabled).length,1);
  const invite=invites.find(b=>!b.disabled), resend=buttons.find(b=>b.textContent.includes('ส่งผลคัดเลือกอีกครั้ง'));
  wnd.confirm=()=>false;invite.click();resend.click();assert.equal(got.length,0);
  wnd.confirm=()=>true;invite.click();invite.click();resend.click();resend.click();
  assert.deepEqual(got.map(b=>[b.action,b.application_ref]),[['invite_telegram','APP-TEST-1'],['resend_final','APP-TEST-3']]);
  assert.equal(got[1].event_id,'a'.repeat(32));
 } finally {f.dom.window.close()}
});


test('approved HEIF photos are included in matching without changing consent requirements',()=>{
  const row={application_ref:'APP-TEST-HEIC',job_id:'JOB-TEST-ONE',submission_status:'submitted',workflow_status:'candidate_pending_owner',
    applicant:{nickname:'Fixture',share_profile_consent:true,area:'สาทร'},
    uploads:[{slot:1,content_type:'image/heic',sha256:'a'.repeat(64)},{slot:2,content_type:'image/heif',sha256:'b'.repeat(64)},
      {slot:3,content_type:'image/jpeg',sha256:'c'.repeat(64)},{slot:4,content_type:'image/heic',sha256:'invalid'},{slot:10,content_type:'image/heif',sha256:'d'.repeat(64)}]};
  const brief={area:'สาทร',start:'2030-12-15T18:00+07:00'};
  const match=matchApplication(row,row.job_id,brief);
  assert.deepEqual(match.presentation_photo_slots,[1,2,3]);
  assert.deepEqual(match.presentation_heic_slots,[1,2]);
  row.applicant.share_profile_consent=false;
  assert.equal(matchApplication(row,row.job_id,brief),null);
});
