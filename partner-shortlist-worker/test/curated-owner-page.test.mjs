import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';
import { handleByYourRequestAdmin } from '../../admin-worker/src/by-your-request-admin.js';

const ORIGIN='https://mmdbkk.com', RECORD='recAAAAAAAAAAAAAA', CLIENT='recBBBBBBBBBBBBBB';
const MID='1'.repeat(32), PID='a'.repeat(32);
async function until(check) { for(let i=0;i<200;i++){if(check())return;await new Promise(r=>setTimeout(r,5));}assert.ok(check(),'DOM state did not settle'); }
function field(root,text){const label=[...root.querySelectorAll('label')].find(x=>x.querySelector('span')?.textContent===text);assert.ok(label,text);return label.querySelector('input,textarea,select');}
function button(root,text){const el=[...root.querySelectorAll('button')].find(x=>x.textContent===text);assert.ok(el,text);return el;}
async function ownerDom({closed=false,item=null}={}) {
 // Exercise the real server-rendered bootstrap before hydrating the owner UI.
 // The former fixture passed an empty environment and relied on the browser
 // fetching a synthetic queue; that no longer represents the first page.
 const serverReads=[],browserQueueReads=[];
 const payload={schema:'mmd_customer_request_v1',request_id:'req_0123456789abcdef',request_type:'your_request',source:'my_mmd_liff',canonical_client_id:CLIENT,created_at:'2030-12-14T00:00:00Z',status:closed?'closed':'received',model:{display_name:'หาโมเดลใหม่ตามสเปก',audience:'public',reason:'คำขอหาโมเดลใหม่ สเปก พิธีกร งบรวม 10,000 บาท วันเวลา 2030-12-15 18:00 (Asia/Bangkok) ย่าน สาทร'},identity_evidence:[],evidence_ids:[]};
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
 assert.equal(Boolean(bootstrap.items[0].sourcing),!closed);
 assert.equal(serverReads.filter(table=>table==='MMD — Console Inbox').length,1);
 const calls=[],errors=[];let generated=null;
 const console=new VirtualConsole();console.on('jsdomError',error=>errors.push(error.message));
 const dom=new JSDOM(html,{url:ORIGIN+'/internal/admin/my-mmd/your-request',runScripts:'dangerously',virtualConsole:console,beforeParse(window){
  window.confirm=()=>true;
  window.fetch=async (url,init={})=>{
   const u=new URL(url,ORIGIN),body=init.body?JSON.parse(init.body):null;
   if(u.pathname==='/v1/admin/jobs/broadcast')return Response.json({ok:true,jobs:[{id:'JOB-ONE',status:'published',public:{world:'public',listing_kind:'recruitment',title:'งานคัดสรร'}}],next_cursor:null});
   if(u.pathname==='/v1/admin/my-mmd/your-request'&&u.searchParams.has('match_record'))return Response.json({ok:true,matches:[{job_id:'JOB-ONE',application_ref:'APP-ONE',nickname:'Model A',media_slots:[1],rank:1}],next_cursor:null});
   if(u.pathname==='/v1/admin/my-mmd/your-request'){browserQueueReads.push(u.href);return Response.json(bootstrap);}
   assert.equal(u.pathname,'/v1/admin/model-selections/curated');calls.push(body||{action:'inspect'});
   if(!body)return Response.json({ok:true,item});
   if(body.action==='generate'){
    generated=body;item={presentation_id:PID,state:'active',request_active:true,expires_at:'2030-12-20T18:00:00Z',brief:body.brief,models:[{id:MID,name:'Model A'}],participants:body.participants.map((p,i)=>({id:String(i+3).repeat(32),...p,status:'pending',revision:0,response:null})),summary:{total:body.participants.length,submitted:0,pending:body.participants.length,ranking:[]}};
    return Response.json({ok:true,item,invitations:item.participants.map((p,i)=>({participant_id:p.id,label:p.label,url:ORIGIN+'/partner/models?curated=selection#p='+PID+'&u='+p.id+'&t='+String.fromCharCode(65+i).repeat(43)}))});
   }
   if(body.action==='rotate_link'){
    const p=item.participants.find(p=>p.id===body.participant_id);assert.ok(p);
    return Response.json({ok:true,item,invitations:[{participant_id:p.id,label:p.label,url:ORIGIN+'/partner/models?curated=selection#p='+PID+'&u='+p.id+'&t='+'Z'.repeat(43)}]});
   }
   if(body.action==='attach_payment'){item={...item,payment:{session_id:body.session_id,model_ids:body.payable_model_ids,reviewed_at:'2030-12-15T00:00:00Z'}};return Response.json({ok:true,item});}
   if(body.action==='revoke'){item={...item,state:'revoked'};return Response.json({ok:true,item});}
   throw Error('unexpected mutation');
  };
 }});
 await until(()=>dom.window.document.querySelector('article.card:not([data-initial-request])'));
 assert.equal(browserQueueReads.length,0,'initial hydration must reuse the server data without refetching the inbox');
 assert.deepEqual(errors,[]);
 return {dom,get document(){return dom.window.document;},calls,errors,get generated(){return generated;}};
}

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
  for(const key of ['slot','reviewed','guest'])f.document.querySelector('[data-curated-'+key+']').click();
  f.document.querySelector('[data-curated-guest-ref]').value='permission reference';
  button(panel,'สร้าง Presentation และลิงก์รายคน').click();await until(()=>panel.querySelectorAll('a[data-link]').length===3);
  assert.equal(f.generated.participants.length,3);assert.equal(f.generated.participants[1].role,'primary');assert.equal(f.generated.participants.filter(p=>p.role==='primary').length,1);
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
