// Offline browser-script tests with a minimal DOM and synthetic payment responses.
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { handleMoneyControlWorkerHome } from '../src/ceo-payment-slip-inbox.mjs';

const route='/internal/ceo/payment-slip-inbox',origin='https://local-qa.invalid';
const request=(path,method='GET')=>new Request(origin+path,{method});
const response=await handleMoneyControlWorkerHome(request(route));
const html=await response.text();
const js=s=>s.split('<script>').pop().split('</script>')[0];

await test('Only CEO routes to the isolated template',()=>{
 const source=readFileSync(new URL('../src/ceo-route-worker.ts',import.meta.url),'utf8');
 assert(source.includes('from "./ceo-payment-slip-inbox.mjs"'));
 assert(source.includes('if (path === "/internal/ceo/payment-slip-inbox") return handleMoneyControlWorkerHome(request)'));
});
await test('CEO response stays private and has no direct remote payment origin',()=>{
 assert.equal(response.status,200);
 assert.match(response.headers.get('cache-control'),/no-store/);
 assert.match(response.headers.get('content-security-policy'),/connect-src 'self'/);
 assert(html.includes('id="owner-dialog"'));
 new vm.Script(js(html));
});
await test('HEAD has no body',async()=>{
 assert.equal(await (await handleMoneyControlWorkerHome(request(route,'HEAD'))).text(),'');
});
await test('Held documents have no owner actions',async()=>{
 const held=await (await handleMoneyControlWorkerHome(request(route+'?view=held-images'))).text();
 assert(held.includes('id="held-viewer"'));assert(!held.includes('owner_receive'));
});
class E{
 constructor(tag='div',value=''){this.tag=tag;this.kids=[];this.data='';this.className='';this.dataset={};this.events={};this.value=value;this.classList={add:()=>{}}}
 set textContent(t){this.kids=[];this.data=t==null?'':String(t)}
 get textContent(){return this.data+this.kids.map(c=>c.textContent??c).join('')}
 append(...args){for(const i of args){if(typeof i==='object')i.parent=this;this.kids.push(i)}}
 remove(){if(this.parent)this.parent.kids=this.parent.kids.filter(t=>t!==this)}
 replaceChildren(...a){this.textContent='';this.append(...a)}
 addEventListener(k,f){(this.events[k]??=[]).push(f)}
 click(){if(!this.disabled)for(const f of this.events.click||[])f({})}
 closest(){return this.hidden?this:null}
 querySelectorAll(s){return s.includes('q-row')?this.kids.filter(e=>e.className==='q-row'):[]}
 querySelector(s){return this.querySelectorAll(s)[0]}
 get pathname(){return new URL(this.href,origin).pathname}
 get search(){return new URL(this.href,origin).search}
 setAttribute(k,v){this[k]=v;if(k==='open')this.open=true}
 removeAttribute(k){delete this[k]}
 focus(){}
}
class MockDOM{
 constructor(page,o){const tags=new Map([...page.matchAll(/<([\w-]+)\b([^>]*?)\bid="([^"]+)"([^>]*)>/g)].map(([,t,a,k,b])=>[k,Object.assign(new E(t),{hidden:/\bhidden\b/.test(a+b),disabled:/\bdisabled\b/.test(a+b)})]));
 tags.get('owner-panel')?.append(tags.get('owner-summary'),tags.get('owner-note')); const document={body:new E(),getElementById:k=>tags.get(k),createElement:t=>new E(t),querySelector:q=>tags.get('q-list').querySelector(q)};
 const w={document,URL:class extends URL{},location:new URL(o.url),URLSearchParams,Option:E,HTMLElement:E,HTMLImageElement:E,HTMLDialogElement:E,crypto:{randomUUID:()=>"qa-only-id"},addEventListener(){},console,TextEncoder};
 w.window=w; w.eval=code=>vm.runInNewContext(code,w);this.window=w}
}
const flush=async()=>{for(let n=0;n<5;n++)await new Promise(r=>setImmediate(r))};
const row={proof_id:'QA-537',customer_name:'สมาชิกทดสอบ',customer_display_state:'matched',verified_customer_display:'สมาชิกทดสอบ',payment_ref:'TEST-MMD-046',payment_stage:'membership',channel:'line_ofc',status:'pending',evidence_amount_thb:2500,expected_amount_thb:2500,reviewable:true,can_approve:true};
const summary={snapshot:'a'.repeat(64),amount:2500,customer:'สมาชิกทดสอบ',stage:'membership',package_code:'premium',payment_ref:row.payment_ref};
const result={ok:true,proof_id:row.proof_id,decision:'approve',authority:'payments-worker',money_truth_changed:true,payment_ref:row.payment_ref,payment_stage:'membership',audit_event_id:'TEST-AUD-019',membership_write_through:{status:'materialized',action:'renewal',package_code:'premium',expire_at:'2028-12-30T16:59:59Z'}};
const errors=[];
async function open(opts={}){
 const calls=[];
 const page=html,url=origin+route+(opts.q??'?proof_id=QA-537');
 const dom=new MockDOM(page,{url});
 const w=dom.window,doc=w.document,el=id=>doc.getElementById(id);
 w.URL.createObjectURL=()=> 'blob:qa';
 w.URL.revokeObjectURL=()=>{};
 w.HTMLElement.prototype.scrollIntoView=()=>{};
 w.HTMLImageElement.prototype.decode=async()=>{if(opts.broken)throw Error('bad image')};
 w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')};
 w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')};
 w.fetch=async(url,options={})=>{
   const u=new URL(url,origin),body=options.body?JSON.parse(options.body):{};
   calls.push({path:u.pathname,action:body.action||body.decision,body,headers:options.headers,url:u});
   if(u.origin!==origin||!u.pathname.startsWith('/v1/admin/payments/'))throw Error('Unexpected URL');
   if(u.pathname.endsWith('/review-queue')){
     if(u.searchParams.get('view')==='bind_session')return Response.json({ok:true,session_id:'JOB1',payment_stage:'deposit',client_name:'ลูกค้าทดสอบ'});
     if(u.searchParams.has('view'))return Response.json({ok:true,jobs:[]});
     return Response.json({ok:true,items:opts.items??[row],scope:'session',session_id:u.searchParams.get('session_id')});
   }
   if(u.pathname.endsWith('/evidence'))return new Response('synthetic',{status:opts.noImage?404:200,headers:{'Content-Type':opts.mime||'image/png'}});
   if(u.pathname.endsWith('/review')){
    if(body.action==='owner_preview'){
     if(opts.delayed)await opts.delayed;
     return opts.previewError?Response.json({ok:false,error:opts.previewError},{status:403}):Response.json({ok:true,summary:{...summary,...opts.summary}});
    }
    if(body.action==='owner_receive'){
     if(opts.timeout)throw Error('lost response');
     return Response.json({...result,...opts.response})
    }
    if(['issue','reject'].includes(body.decision))return Response.json({ok:true,decision:body.decision});
   }
   errors.push('Unhandled '+url);throw Error('unhandled mock');
 };
 w.eval(js(page));await flush();
 const writes=()=>calls.filter(c=>c.action==='owner_receive');
 const visible=id=>{const e=el(id);return !!e&&!e.closest('[hidden]')&&!e.disabled};
 const click=async id=>{el(id).click();await flush()};
 return {w,doc,calls,el,writes,visible,click,opts}
}
for(const q of ['?proof_id=','?proof_id','?proof_id=%20','?proof_id=QA-537&proof_id=B','?proof_id=QA-537&proof_id=QA-537','?proof_id=QA-537&proof_id=','?proof_id=unknown','?proof_id=QA-537&%70roof_id=X']){
 await test('Fail closed '+q,async()=>{
 const s=await open({q});assert(s.visible('proof-missing'));assert(!s.visible('owner-approve'));assert(!s.calls.some(c=>c.action||c.path.endsWith('/evidence')));
 const link=s.doc.querySelector('.q-row');assert.equal(link.pathname,route);assert.deepEqual(new URL(link.href,origin).searchParams.getAll('proof_id'),['QA-537']);

 const picked=await open({q:link.search});assert(picked.visible('owner-approve'));assert.equal(picked.writes().length,0);
 })
}
await test('Removed proof with empty queue gives a direct return link, never an automatic selection',async()=>{
 const s=await open({items:[]});assert(s.visible('proof-missing'));assert(!s.visible('owner-approve'));assert.equal(s.writes().length,0);
 assert.match(html,/id="proof-missing".*href="\/internal\/ceo\/payment-slip-inbox"/)
});
await test('No proof shows queue only',async()=>{const s=await open({q:''});assert(!s.visible('proof-missing'));assert(!s.visible('owner-approve'));assert(s.doc.querySelector('.q-row'))});
await test('Multiple matching queue rows blocked',async()=>{const s=await open({items:[row,row]});assert(!s.visible('owner-approve'));assert(s.visible('proof-missing'))});
for(const [label,opt] of Object.entries({noEvidence:{noImage:true},broken:{broken:true},pdf:{mime:'application/pdf'},amount:{summary:{amount:100}},reference:{summary:{payment_ref:'other'}},snapshot:{summary:{snapshot:''}},wrongSession:{q:'?proof_id=QA-537&session_id=OTHER'},staff:{previewError:'owner_required'},duplicateCheck:{previewError:'owner_duplicate_review'},reconcile:{previewError:'owner_receipt_reconcile'}})){
 await test('Blocked '+label,async()=>{const s=await open(opt);assert(!s.visible('owner-approve'));await s.click('owner-confirm');assert.equal(s.writes().length,0)})
}
await test('Two steps, cancel, repeat click, exact snapshot, membership receipt',async()=>{
 const s=await open();assert(s.visible('owner-approve'));assert.equal(s.writes().length,0);
 await s.click('owner-approve');assert(s.el('owner-dialog').open);assert(s.el('owner-check').textContent.includes('QA-537'));assert.equal(s.writes().length,0);
 await s.click('owner-back');assert(!s.el('owner-dialog').open);await s.click('owner-confirm');assert.equal(s.writes().length,0);
 await s.click('owner-approve');
 s.el('owner-confirm').click();s.el('owner-confirm').click();await flush();
 assert.equal(s.writes().length,1);assert.deepEqual(s.writes()[0].body,{action:'owner_receive',proof_id:row.proof_id,snapshot:summary.snapshot,selection:null});
 assert.equal(s.writes()[0].headers['Idempotency-Key'],undefined);
 const panel=s.el('owner-panel').textContent;for(const t of ['QA-537','2,500','TEST-MMD-046','TEST-AUD-019','ต่ออายุสมาชิกแล้ว','PREMIUM','2571'])assert(panel.includes(t),t);
 assert(!s.visible('owner-approve'));assert(!s.doc.querySelector('.q-row'));
});

for (const [label,response,re,forbidden] of [
 ['manual review',{manual_membership_review_required:true},/ตรวจสิทธิ์/,/ต่ออายุสมาชิกแล้ว/],
 ['no rights',{membership_write_through:null},/ก่อนแจ้งลูกค้า/,/ต่ออายุสมาชิกแล้ว/],
 ['flag only',{membership_write_through:null,entitlement_materialized:true},/ยืนยันสิทธิ์สมาชิกแล้ว/,/ถึง 30/],
 ['audit missing',{audit_write_failed:true},/ต้องตรวจบันทึก/,/undefined/],
 ['replay',{money_truth_changed:false,money_truth_already_changed:true,idempotent:true},/รับเงินไว้แล้ว/,/undefined/],
 ['wrong authority',{authority:'unknown'},/ห้ามลงยอดซ้ำ/,/รับเงินแล้ว/],
 ['wrong proof',{proof_id:'other'},/ห้ามลงยอดซ้ำ/,/รับเงินแล้ว/],
 ['wrong ref',{payment_ref:'other'},/ห้ามลงยอดซ้ำ/,/รับเงินแล้ว/],
 ['unconfirmed',{money_truth_changed:false},/ห้ามลงยอดซ้ำ/,/รับเงินแล้ว/],
 ['snapshot changed',{ok:false,error:'owner_snapshot_changed'},/ข้อมูลเปลี่ยน/,/รับเงินแล้ว/],
 ['network loss',{},/ห้ามลงยอดซ้ำ/,/รับเงินแล้ว/]]){
 await test(label,async()=>{
  const s=await open({response,timeout:label==='network loss'});await s.click('owner-approve');await s.click('owner-confirm');await s.click('owner-confirm');
  assert.equal(s.writes().length,1);assert.match(s.el('owner-panel').textContent,re);assert.doesNotMatch(s.el('owner-panel').textContent,forbidden);

 })
}
await test('Queue refresh invalidates modal and late response',async()=>{
 const s=await open();await s.click('owner-approve');s.opts.items=[];await s.click('refresh');assert(!s.visible('owner-approve'));assert(!s.el('owner-dialog').open);await s.click('owner-confirm');assert.equal(s.writes().length,0);
 let release; const delayed=new Promise(r=>{release=r});const z=await open({delayed});z.opts.items=[];await z.click('refresh');release();await flush();assert(!z.visible('owner-approve'))
});
for(const action of ['issue','reject'])await test(action+' does not approve',async()=>{
 const s=await open();s.el('decision-reason').value='ตรวจหลักฐานอีกครั้ง';await s.click(action==='issue'?'log-issue':'reject-proof');await s.click('owner-approve');assert(!s.el('owner-dialog').open);await s.click('confirm-decision');assert(!s.visible('owner-approve'));assert.equal(s.writes().length,0);assert(s.calls.some(x=>x.action===action))
});
await test('Job payment uses current job, no membership grant',async()=>{
 const s=await open({items:[{...row,payment_stage:'deposit',session_id:'JOB1'}],summary:{stage:'deposit',session_id:'JOB1',package_code:null,remaining:4000},response:{membership_write_through:null,payment_stage:'deposit'}});
 await s.click('owner-approve');assert.match(s.el('owner-check').textContent,/JOB1/);await s.click('owner-confirm');assert.equal(s.writes().length,1);assert.doesNotMatch(s.el('owner-note').textContent,/สิทธิ์สมาชิก/)
});
await test('Selection checked again before binding and receipt',async()=>{
 const s=await open({items:[{...row,payment_ref:'',payment_stage:'deposit'}],summary:{stage:'deposit',session_id:'JOB1',package_code:null,remaining:4000},response:{membership_write_through:null,payment_stage:'deposit'}});
 const job=s.el('binding-job');job.append(new s.w.Option('JOB1','JOB1'));job.value='JOB1';s.el('binding-stage').value='deposit';
 await s.click('binding-preview');await s.click('owner-approve');assert(s.el('owner-dialog').open);
 job.value='';await s.click('owner-confirm');assert.equal(s.writes().length,0);
 await s.click('owner-back');job.value='JOB1';await s.click('binding-preview');await s.click('owner-approve');await s.click('owner-confirm');
 assert.equal(s.writes().length,1);assert.deepEqual(s.writes()[0].body.selection,{session_id:'JOB1',payment_stage:'deposit'});
});
await test('No unexpected API or client errors',async()=>{assert.deepEqual(errors,[])});
