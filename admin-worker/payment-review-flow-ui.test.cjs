const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require(process.env.MMD_UI_TEST_MODULES ? path.join(process.env.MMD_UI_TEST_MODULES, 'jsdom') : 'jsdom');
const html = fs.readFileSync(path.join(__dirname, '../webflow/internal/admin/payments/payment-review-simple.html'), 'utf8');
const proof = { proof_id:'proof-a', customer_name:'คิว - SVIP -', customer_name_source:'per_rename', customer_aliases:['Que'], model_name:'J Dye', model_aliases:['EMs21'], payment_ref:'pay-a', session_id:'sess-a', job_date:'2026-10-04', start_time:'2026-10-04T09:00:00.000Z', location_name:'Test Hotel', payment_stage:'full', evidence_amount_thb:30000, received_amount_thb:30000, expected_amount_thb:30000, service_amount_thb:30000, auto_match_source:'exact_record_links', context_loaded:true, can_approve:true, context_issues:[], evidence_preview_url:'/v1/admin/payments/evidence?proof_id=proof-a' };
const confirmation={ok:true,session_id:'sess-a',payment_ref:'pay-a',payment_stage:'full',money_truth_changed:false,confirmation:{delivery_status:'pending',retry_available:true,retry_queued:true,dispatched:false,customer_line_sent:true,customer_acknowledged_at:'2026-09-21T09:00:00Z',model_acknowledged_at:null}};
const job = { ...proof, session_record_id:'rec-a', payments:[{payment_ref:'pay-a',payment_stage:'full',expected_amount_thb:30000,state:'proof_pending',proof_ids:['proof-a']}] };
const waiting = { ...job, session_record_id:'rec-b', session_id:'sess-b', customer_name:'เชน - SVIP -',customer_aliases:['shane'],model_name:'Model B',model_aliases:['MODEL02'], payments:[{payment_ref:'pay-b',payment_stage:'deposit',expected_amount_thb:7500,state:'waiting_proof',proof_ids:[]}] };
const underDeposit = { ...proof, proof_id:'proof-under', payment_ref:'pay-under', session_id:'sess-under', payment_stage:'deposit', evidence_amount_thb:2000, expected_amount_thb:3000, service_total_thb:10000, deposit_standard_percent:30, deposit_standard_minimum_thb:3000, deposit_received_percent:20, deposit_shortfall_thb:1000, deposit_review_state:'under_standard_owner_review', owner_attention_required:true, review_flags:['deposit_amount_differs_from_intent','deposit_under_standard'] };
const underDepositJob = { ...underDeposit, session_record_id:'rec-under', payments:[{payment_ref:'pay-under',payment_stage:'deposit',expected_amount_thb:3000,state:'proof_pending',proof_ids:['proof-under']}] };
const tick = () => new Promise(resolve=>setImmediate(resolve));
function setup(options={}) {
  const calls=[];
  const dom=new JSDOM(html,{url:'https://example.test/internal/admin/payments',runScripts:'dangerously',beforeParse(w){
    w.matchMedia=()=>({matches:options.mobile===true});w.HTMLElement.prototype.scrollIntoView=function(){};
    w.fetch=async(url,opts={})=>{calls.push({url,opts});
      if(opts.method==='POST'&&JSON.parse(opts.body).action==='membership_preview'){const term=options.term?await options.term(JSON.parse(opts.body)):{ok:true,membership:{ready:true,stops:false,package_code:'standard',start_day:'2026-01-02',last_day:'2027-01-01'}};return{ok:term.ok,status:term.ok?200:409,json:async()=>term};}
      if(options.fetch){const override=await options.fetch(url,opts);if(override)return override;}
      const data=url.includes('view=confirmation')?confirmation:url.includes('view=recent_jobs')?{ok:true,items:[],jobs:options.jobs||[job,waiting]}:url.includes('proof_id=')?{ok:true,items:options.exact??[proof]}:{ok:true,items:options.items??[proof]};
      return {ok:true,status:200,json:async()=>data};
    };
  }});
  const q=s=>dom.window.document.querySelector(s),qa=s=>[...dom.window.document.querySelectorAll(s)];
  const search=value=>{q('[data-pf-search]').value=value;q('[data-pf-search]').dispatchEvent(new dom.window.Event('input',{bubbles:true}));};
  const open=async()=>{q('[data-pf-select]').click();await tick();await tick();};
  const image=()=>{const img=q('[data-pf-evidence] img');Object.defineProperty(img,'naturalWidth',{value:100});img.onload();};
  return {dom,calls,q,qa,search,open,image};
}

test('one search finds Per Rename, original names, models, and jobs without slips without changing tabs', async()=>{
 const h=setup();try{await tick();await tick();assert.equal(h.qa('[data-pf-select]').length,1,'proof and job are deduplicated');
 for(const value of ['คิว','Que','J-dye','EMs21']){h.search(value);assert.equal(h.qa('[data-pf-select]').length,1,value)}
 h.search('shane');assert.equal(h.qa('[data-pf-select]').length,1);await h.open();assert.match(h.q('[data-pf-work]').textContent,/ขั้นต่อไป: รับสลิป/);assert.equal(h.q('[data-pf-approve]'),null);
 h.search('not found');assert.equal(h.qa('[data-pf-select]').length,0);assert.match(h.q('[data-pf-list]').textContent,/ไม่พบชื่อนี้/);
 }finally{h.dom.window.close()}
});

test('payment queue tells owner who paid, how much, and which exact job it belongs to',async()=>{
 const h=setup();try{await tick();await tick();
 assert.match(h.q('[data-pf-list]').textContent,/คิว/);
 assert.match(h.q('[data-pf-list]').textContent,/โอนมา 30,000 บาท/);
 assert.match(h.q('[data-pf-list]').textContent,/J Dye/);
 await h.open();
 const smart=h.q('[data-pf-smart]').textContent;
 assert.match(smart,/ลูกค้า.*คิว/);
 assert.match(smart,/โอนมา.*30,000 บาท/);
 assert.match(smart,/เคสงาน.*J Dye/);
 assert.match(smart,/จับคู่ Job \+ Payment \+ Slip แล้ว/);
 assert.match(smart,/ราคางาน \/ รายการ.*30,000 บาท/);
 }finally{h.dom.window.close()}
});

test('payment workspace exposes payment, session and proof references without hiding them',async()=>{
 const h=setup();try{await tick();await tick();assert.match(h.q('[data-pf-list]').textContent,/Payment Ref: pay-a/);await h.open();assert.match(h.q('[data-pf-work]').textContent,/Session ID: sess-a/);assert.match(h.q('[data-pf-work]').textContent,/Payment Ref: pay-a/);assert.match(h.q('[data-pf-work]').textContent,/Proof ID: proof-a/);assert.match(h.q('[data-pf-review]').textContent,/Proof ID: proof-a/);
 }finally{h.dom.window.close()}
});

test('canonical approval errors stay specific instead of blaming pairing generically',async()=>{
 const h=setup({fetch:async(_url,opts)=>{if(opts.method==='POST')return{ok:false,status:409,json:async()=>({ok:false,error:'canonical_payment_reference_mismatch'})}}});
 try{await tick();await tick();await h.open();h.image();h.q('[data-pf-match]').click();h.q('[data-pf-bank]').click();h.q('[data-pf-approve]').click();await tick();assert.match(h.q('[data-pf-message]').textContent,/Payment Reference.*ไม่ตรงกัน/);assert.doesNotMatch(h.q('[data-pf-message]').textContent,/รีเฟรชหรือตรวจการจับคู่/);
 }finally{h.dom.window.close()}
});

test('exact proof reload, image and both checks are mandatory before approval',async()=>{
 const h=setup({items:[]});try{await tick();await tick();await h.open();assert.ok(h.calls.some(x=>x.url.includes('proof_id=proof-a')));assert.equal(h.q('[data-pf-approve]').disabled,true);h.image();h.q('[data-pf-match]').click();assert.equal(h.q('[data-pf-approve]').disabled,true);h.q('[data-pf-bank]').click();assert.equal(h.q('[data-pf-approve]').disabled,false);h.q('[data-pf-evidence] img').onerror();assert.equal(h.q('[data-pf-approve]').disabled,true);assert.equal(h.calls.filter(x=>x.opts.method==='POST').length,0);
 }finally{h.dom.window.close()}
});

test('deposit below 30 percent stays reviewable but requires explicit owner acceptance',async()=>{
 let posted=null;
 const h=setup({items:[underDeposit],jobs:[underDepositJob],exact:[underDeposit],fetch:async(_url,opts)=>{
   if(opts.method==='POST'){posted=JSON.parse(opts.body);return{ok:true,status:200,json:async()=>({ok:true,money_truth_changed:true,payment_stage:'deposit',deposit_review:{standard_minimum_percent:30,standard_minimum_thb:3000,received_thb:2000,received_percent:20,shortfall_thb:1000,under_standard:true},job_link_dispatch:{dispatched:false}})}}
 }});
 try{
   await tick();await tick();assert.match(h.q('[data-pf-list]').textContent,/มัดจำ 20% · เปอร์ตรวจ/);await h.open();h.image();
   assert.match(h.q('[data-pf-review]').textContent,/ต่ำกว่า 30%/);
   assert.match(h.q('[data-pf-review]').textContent,/20%/);
   assert.match(h.q('[data-pf-review]').textContent,/ขาดจากมาตรฐาน 1,000 บาท/);
   assert.doesNotMatch(h.q('[data-pf-review]').textContent,/สลิปตรงกับลูกค้า งาน และยอดนี้/);
   h.q('[data-pf-match]').click();h.q('[data-pf-bank]').click();
   assert.equal(h.q('[data-pf-approve]').disabled,true,'owner exception is still required');
   h.q('[data-pf-deposit-exception]').click();
   assert.equal(h.q('[data-pf-approve]').disabled,false);
   h.q('[data-pf-approve]').click();await tick();
   assert.equal(posted.decision,'approve');
   assert.match(posted.admin_reason,/ต่ำกว่ามาตรฐาน 30%/);
   assert.match(h.q('[data-pf-receipt]').textContent,/Owner Review/);
 }finally{h.dom.window.close()}
});

test('failed approval response recovers from canonical Paid state instead of asking owner to approve twice',async()=>{
 let recentReads=0;
 const paid={...job,payments:[{...job.payments[0],state:'paid',proof_ids:['proof-a']}]};
 const h=setup({fetch:async(url,opts)=>{
   if(opts.method==='POST')return{ok:false,status:502,json:async()=>({ok:false,error:'payments_worker_review_failed'})};
   if(url.includes('view=recent_jobs')&&++recentReads>=2)return{ok:true,status:200,json:async()=>({ok:true,items:[],jobs:[paid]})};
 }});
 try{await tick();await tick();await h.open();h.image();h.q('[data-pf-match]').click();h.q('[data-pf-bank]').click();h.q('[data-pf-approve]').click();await tick();await tick();assert.match(h.q('[data-pf-receipt]').textContent,/รับเงิน 30,000 บาท แล้ว/);assert.match(h.q('[data-pf-receipt]').textContent,/ตรวจซ้ำ.*Paid/);assert.equal(h.q('[data-pf-approve]'),null);assert.equal(h.q('[data-pf-uncertain]'),null);
 }finally{h.dom.window.close()}
});

test('uncertain approval survives leaving/reopening and retries only the identical request; failed delivery is separate from paid',async()=>{
 let writes=0;const h=setup({fetch:async(_url,opts)=>{if(opts.method==='POST'){if(JSON.parse(opts.body).action==='retry_confirmation')return{ok:true,status:200,json:async()=>confirmation};if(++writes===1)throw Error('network');return{ok:true,status:200,json:async()=>({ok:true,money_truth_changed:true,payment_stage:'full',job_link_dispatch:{dispatched:false,retry_queued:true}})}}}});
 try{await tick();await tick();await h.open();h.image();h.q('[data-pf-match]').click();h.q('[data-pf-bank]').click();h.q('[data-pf-approve]').click();await tick();assert.equal(writes,1);assert.equal(h.q('[data-pf-uncertain]').hidden,false);h.q('[data-pf-back]').click();await h.open();assert.equal(h.q('[data-pf-approve]').disabled,true);h.q('[data-pf-retry]').click();await tick();const posts=h.calls.filter(x=>x.opts.method==='POST');assert.equal(posts.length,2);assert.equal(posts[0].opts.body,posts[1].opts.body);assert.equal(posts[0].opts.headers['Idempotency-Key'],posts[1].opts.headers['Idempotency-Key']);assert.match(h.q('[data-pf-receipt]').textContent,/รับเงิน 30,000 บาท แล้ว/);await tick();assert.match(h.q('[data-pf-confirm]').textContent,/มีรายการรอส่งซ้ำ/);assert.equal(h.q('[data-pf-approve]'),null);h.q('[data-pf-delivery-retry]').click();await tick();assert.equal(JSON.parse(h.calls.filter(x=>x.opts.method==='POST')[2].opts.body).action,'retry_confirmation');
 }finally{h.dom.window.close()}
});

test('stale proof and mismatched canonical payment never enable a review action',async()=>{
 for(const exact of [[],[{...proof,payment_ref:'wrong-pay'}],[{...proof,session_id:'wrong-session'}]]){const h=setup({exact});try{await tick();await tick();await h.open();assert.equal(h.q('[data-pf-approve]'),null);assert.match(h.q('[data-pf-review]').textContent,/ไม่อยู่ในคิว|ไม่ตรงกัน/);}finally{h.dom.window.close()}}
});

test('multiple proofs require an explicit choice, and a late proof response cannot replace a newly selected job',async()=>{
 let resolveProof;const multi={...job,payments:[{...job.payments[0],proof_ids:['proof-a','proof-b']}]};const h=setup({jobs:[multi,waiting],fetch:async url=>{if(url.includes('proof_id='))return new Promise(resolve=>{resolveProof=resolve})}});
 try{await tick();await tick();await h.open();assert.equal(h.qa('[data-pf-proof]').length,2);assert.equal(h.q('[data-pf-approve]'),null);h.q('[data-pf-proof]').click();await tick();h.search('shane');h.q('[data-pf-select]').click();resolveProof({ok:true,status:200,json:async()=>({ok:true,items:[proof]})});await tick();assert.match(h.q('[data-pf-work]').textContent,/เชน/);assert.equal(h.q('[data-pf-approve]'),null);const before=h.calls.length;h.q('[data-pf-refresh]').click();await tick();assert.ok(h.calls.length>before,'old opening flag must not block refresh');
 }finally{h.dom.window.close()}
});

test('auth and partial data failures never masquerade as a complete empty queue',async()=>{
 const h=setup({fetch:async()=>({ok:false,status:401,json:async()=>({ok:false})})});try{await tick();await tick();assert.match(h.q('[data-pf-list]').textContent,/เข้าสู่ระบบแอดมิน/);assert.equal(h.q('[data-pf-approve]'),null);}finally{h.dom.window.close()}
 const p=setup({fetch:async url=>{if(url.includes('view=recent_jobs'))throw Error('offline')}});try{await tick();await tick();assert.equal(p.q('[data-pf-notice]').hidden,false);assert.match(p.q('[data-pf-notice]').textContent,/ผลค้นหาอาจไม่ครบ/);assert.equal(p.qa('[data-pf-select]').length,1);}finally{p.dom.window.close()}
});

test('issue/reject remain audit-only and do not show a paid receipt',async()=>{
 const h=setup({fetch:async(_url,opts)=>{if(opts.method==='POST')return{ok:true,status:200,json:async()=>({ok:true,money_truth_changed:false})}}});try{await tick();await tick();await h.open();h.q('[data-pf-note]').value='ขอหลักฐานที่ชัดเจน';h.q('[data-pf-decision="issue"]').click();await tick();assert.match(h.q('[data-pf-message]').textContent,/ยังไม่ยืนยันเงินเข้า/);assert.equal(h.q('[data-pf-receipt]').hidden,true);}finally{h.dom.window.close()}
});


test('mobile selection opens one task and back returns to the same search',async()=>{
 const h=setup({mobile:true});try{await tick();await tick();h.search('Que');await h.open();assert.equal(h.q('#mmd-payment-review').classList.contains('pf-has-selection'),true);h.q('[data-pf-back]').click();assert.equal(h.q('#mmd-payment-review').classList.contains('pf-has-selection'),false);assert.equal(h.q('[data-pf-search]').value,'Que');assert.equal(h.qa('[data-pf-select]').length,1);}finally{h.dom.window.close()}
});


test('reopened paid job loads persisted delivery and acknowledgement independently; refresh is read-only',async()=>{
 const paid={...job,payments:[{...job.payments[0],state:'paid',proof_ids:[]}]};const h=setup({items:[],jobs:[paid]});try{await tick();await tick();h.q('[data-pf-filter="paid"]').click();await h.open();assert.match(h.q('[data-pf-confirm]').textContent,/ส่งลิงก์แล้ว/);assert.match(h.q('[data-pf-confirm]').textContent,/ยืนยันงานแล้ว/);assert.match(h.q('[data-pf-confirm]').textContent,/รอกดยืนยันงาน/);assert.doesNotMatch(h.q('[data-pf-confirm]').textContent,/ทั้งสองฝ่ายยืนยันงานแล้ว/);assert.equal(h.q('[data-pf-approve]'),null);h.q('[data-pf-confirm-refresh]').click();await tick();assert.equal(h.calls.filter(x=>x.opts.method==='POST').length,0);
 }finally{h.dom.window.close()}
});

test('late confirmation result cannot appear on another job; failed status fetch cannot claim delivery',async()=>{
 let finish;const paid={...job,payments:[{...job.payments[0],state:'paid',proof_ids:[]}]};const h=setup({items:[],jobs:[paid,waiting],fetch:async url=>{if(url.includes('view=confirmation'))return new Promise(r=>{finish=r})}});try{await tick();await tick();h.search('Que');await h.open();h.search('shane');h.q('[data-pf-select]').click();finish({ok:true,status:200,json:async()=>confirmation});await tick();assert.match(h.q('[data-pf-work]').textContent,/เชน/);assert.equal(h.q('[data-pf-confirm]').hidden,true);
 }finally{h.dom.window.close()}
 for(const mode of ['missing','error','mismatch']){const k=setup({items:[],jobs:[paid],fetch:async url=>{if(url.includes('view=confirmation')){if(mode==='error')throw Error();return{ok:true,status:200,json:async()=>mode==='missing'?{...confirmation,confirmation:{delivery_status:'not_recorded'}}:{...confirmation,payment_ref:'another'}}}}});try{await tick();await tick();k.search('Que');await k.open();assert.equal(k.q('[data-pf-delivery-retry]'),null);assert.match(k.q('[data-pf-confirm]').textContent,mode==='missing'?/ไม่มีประวัติส่งอัตโนมัติ/:/ยังตรวจสถานะคอนเฟิร์มไม่ได้/);}finally{k.dom.window.close()}}
});

const readyFixture={schema:'job_readiness_v1',details:{job_date:'2026-10-04',start_time:'16:00',end_time:'17:30',location_name:'Previous Hotel'},missing_fields:[],checks:[{key:'details',status:'complete'},{key:'changes',status:'pending'},{key:'customer',status:'complete'},{key:'model',status:'complete'}],checklist_complete:false,next_action:'review_changes',change_requests:{source_status:'complete',open_count:1,items:[{request_id:'r1',request_type:'location_change',status:'pending_review',requested_at:'2026-09-22T10:00:00Z',current_value:{location_name:'Previous Hotel'},requested_value:{location_name:'New Hotel <img src=x onerror=alert(1)>'},remark:'Need a different place'}]},lifecycle:{state:'en_route',updated_at:'2026-10-04T08:00:00Z'}};

test('both acknowledgements with a pending change show next action, before/after and actual model status',async()=>{
 const paid={...job,payments:[{...job.payments[0],state:'paid',proof_ids:[]}]};const h=setup({items:[],jobs:[paid],fetch:async url=>url.includes('view=confirmation')?{ok:true,status:200,json:async()=>({...confirmation,confirmation:{...confirmation.confirmation,model_acknowledged_at:'2026-09-22T01:00:00Z'},readiness:readyFixture})}:null});try{await tick();await tick();h.search('Que');await h.open();const box=h.q('[data-pf-readiness]');assert.match(box.textContent,/ขั้นต่อไป: ตรวจคำขอจากลูกค้า/);assert.match(box.textContent,/Previous Hotel/);assert.match(box.textContent,/New Hotel/);assert.match(box.textContent,/กำลังเดินทาง/);assert.equal(box.querySelector('img'),null,'customer input must stay text');assert.doesNotMatch(h.q('[data-pf-confirm]').textContent,/ทั้งสองฝ่ายกดยืนยันแล้ว/);assert.equal(h.calls.filter(x=>x.opts.method==='POST').length,0);assert.equal(h.q('[data-pf-approve]'),null);
 }finally{h.dom.window.close()}
});

test('unknown readiness and change-source outage cannot show a complete checklist or zero pending requests',async()=>{
 for(const readiness of [undefined,{...readyFixture,next_action:'reload_changes',checklist_complete:false,change_requests:{source_status:'unavailable',open_count:null,items:[]}}]){const paid={...job,payments:[{...job.payments[0],state:'paid',proof_ids:[]}]};const h=setup({items:[],jobs:[paid],fetch:async url=>url.includes('view=confirmation')?{ok:true,status:200,json:async()=>({...confirmation,readiness})}:null});try{await tick();await tick();h.search('Que');await h.open();assert.match(h.q('[data-pf-readiness]').textContent,/ยังตรวจ|ยังอ่าน/);assert.doesNotMatch(h.q('[data-pf-readiness]').textContent,/ค้าง 0|ไม่มีคำขอที่รอตรวจ/);assert.match(h.q('[data-pf-confirm]').textContent,/Telegram ทีมงาน/);}finally{h.dom.window.close()}}
});

test('change review requires note and checkbox; response loss retries the frozen command and cannot refresh away an active write',async()=>{
 const paid={...job,payments:[{...job.payments[0],state:'paid',proof_ids:[]}]};let finish,attempt=0;
 const preview={ok:true,session_id:'sess-a',request_id:'r1',expected_version:'a'.repeat(64),request_type:'location_change',can_apply:true,can_review:true,current:{location_name:'Old'},after:{location_name:'New'},remark:'Customer note'};
 const h=setup({items:[],jobs:[paid],fetch:async(url,opts)=>{
  if(opts.method==='POST'){attempt++;if(attempt===1)return new Promise(resolve=>finish=resolve);throw Error('network')}
  if(url.includes('view=change_request'))return{ok:true,status:200,json:async()=>preview};
  if(url.includes('view=confirmation'))return{ok:true,status:200,json:async()=>({...confirmation,readiness:readyFixture})};
 }});
 try{await tick();await tick();h.search('Que');await h.open();h.q('[data-pf-change-open]').click();await tick();await tick();
 const btn=h.q('[data-pf-change-decision="approve"]');assert.equal(btn.disabled,true);
 h.q('[data-pf-change-note]').value='Confirmed with both parties';h.q('[data-pf-change-note]').dispatchEvent(new h.dom.window.Event('input',{bubbles:true}));assert.equal(btn.disabled,true);h.q('[data-pf-change-check]').click();assert.equal(btn.disabled,false);
 btn.click();await tick();assert.equal(btn.disabled,true);const before=h.calls.length;h.q('[data-pf-confirm-refresh]').click();assert.equal(h.calls.length,before);
 finish({ok:false,status:503,json:async()=>({ok:false,error:'unavailable'})});await tick();await tick();assert.equal(h.q('[data-pf-change-note]').readOnly,true);assert.equal(h.q('[data-pf-change-decision="reject"]').hidden,true);
 btn.click();await tick();const posts=h.calls.filter(x=>x.opts.method==='POST');assert.equal(posts.length,2);assert.equal(posts[0].opts.body,posts[1].opts.body);assert.equal(JSON.parse(posts[0].opts.body).expected_version,preview.expected_version);
 }finally{h.dom.window.close()}
});

const unlinked={proof_id:'proof-line',customer_name:'',payer_name:'ผู้โอน',payment_ref:'',session_id:'',payment_stage:'',channel:'line_ofc',evidence_amount_thb:5000,expected_amount_thb:null,evidence_preview_url:'/v1/admin/payments/evidence?proof_id=proof-line',evidence_type:'image',context_loaded:true,can_approve:false,operator_context_supported:true,context_issues:['customer_or_job_not_linked','canonical_payment_context_missing']};
const pick=(h,selector,value,type='change')=>{const el=h.q(selector);if(el.type==='radio')el.checked=true;else el.value=value;el.dispatchEvent(new h.dom.window.Event(type,{bubbles:true}));};
const openUnlinked=async(h)=>{await tick();await tick();h.search('ผู้โอน');await h.open();h.image();};

test('unlinked slip: รับยอดงาน needs stage and job before approval and sends the chosen job to the Worker',async()=>{
 const posts=[];const h=setup({items:[unlinked],exact:[unlinked],fetch:async(_url,opts)=>{if(opts.method==='POST'){posts.push(JSON.parse(opts.body));return{ok:true,status:200,json:async()=>({ok:true,money_truth_changed:true,payment_stage:'deposit'})}}}});
 try{await openUnlinked(h);assert.match(h.q('[data-pf-own]').textContent,/รับยอดงาน.*รับยอดเม็ม/);assert.doesNotMatch(h.q('[data-pf-review]').textContent,/ต้องตรวจข้อมูลก่อนยืนยัน/);
 h.q('[data-pf-match]').click();h.q('[data-pf-bank]').click();assert.equal(h.q('[data-pf-approve]').disabled,true,'no kind chosen');assert.equal(h.q('[data-pf-match]').disabled,true);
 pick(h,'[data-pf-own-kind][value="service"]');assert.equal(h.q('[data-pf-own-service]').hidden,false);assert.equal(h.q('[data-pf-own-member]').hidden,true);assert.equal(h.q('[data-pf-approve]').disabled,true,'stage and job missing');
 pick(h,'[data-pf-own-stage]','deposit');assert.equal(h.q('[data-pf-approve]').disabled,true,'job missing');
 assert.ok([...h.q('[data-pf-own-job]').options].some(o=>o.value==='sess-b'));pick(h,'[data-pf-own-job]','sess-b');
 h.q('[data-pf-match]').click();h.q('[data-pf-bank]').click();assert.equal(h.q('[data-pf-approve]').disabled,false);
 h.q('[data-pf-approve]').click();await tick();await tick();
 assert.equal(posts.length,1);assert.deepEqual({proof_id:posts[0].proof_id,decision:posts[0].decision,payment_stage:posts[0].payment_stage,session_id:posts[0].session_id,member_email:posts[0].member_email},{proof_id:'proof-line',decision:'approve',payment_stage:'deposit',session_id:'sess-b',member_email:undefined});
 }finally{h.dom.window.close()}
});

test('unlinked slip: รับยอดเม็ม needs a member email and package and never sends a job',async()=>{
 const posts=[];const h=setup({items:[unlinked],exact:[unlinked],fetch:async(_url,opts)=>{if(opts.method==='POST'){posts.push(JSON.parse(opts.body));return{ok:false,status:409,json:async()=>({ok:false,error:'operator_context_member_not_found'})}}}});
 try{await openUnlinked(h);pick(h,'[data-pf-own-kind][value="membership"]');assert.equal(h.q('[data-pf-own-member]').hidden,false);assert.equal(h.q('[data-pf-own-service]').hidden,true);
 pick(h,'[data-pf-own-email]','not-an-email','input');pick(h,'[data-pf-own-package]','mmd_member');assert.equal(h.q('[data-pf-match]').disabled,true,'invalid email');
 pick(h,'[data-pf-own-email]','Member@Example.com','input');h.q('[data-pf-own-email]').dispatchEvent(new h.dom.window.Event('change',{bubbles:true}));await tick();await tick();h.q('[data-pf-match]').click();h.q('[data-pf-bank]').click();assert.equal(h.q('[data-pf-approve]').disabled,false);
 h.q('[data-pf-approve]').click();await tick();await tick();
 assert.equal(posts.length,1);assert.equal(posts[0].payment_stage,'membership');assert.equal(posts[0].member_email,'member@example.com');assert.equal(posts[0].package_code,'mmd_member');assert.equal(posts[0].session_id,undefined);
 assert.match(h.q('[data-pf-message]').textContent,/ไม่พบสมาชิก/);assert.equal(h.q('[data-pf-receipt]').hidden,true,'Worker rejection never shows a paid receipt');
 }finally{h.dom.window.close()}
});

test('owner choice is offered only for unlinked slips: other problems stay blocked and issue/reject carry no choice',async()=>{
 const blocked={...unlinked,context_issues:['customer_or_job_not_linked','amount_not_extracted']};
 const b=setup({items:[blocked],exact:[blocked]});try{await openUnlinked(b);assert.equal(b.q('[data-pf-own]'),null);assert.match(b.q('[data-pf-review] .pf-notice').textContent,/ยังไม่ทราบยอด/);assert.equal(b.q('[data-pf-match]').disabled,true);}finally{b.dom.window.close()}
 const linked=setup();try{await tick();await tick();await linked.open();assert.equal(linked.q('[data-pf-own]'),null);}finally{linked.dom.window.close()}
 const posts=[];const h=setup({items:[unlinked],exact:[unlinked],fetch:async(_url,opts)=>{if(opts.method==='POST'){posts.push(JSON.parse(opts.body));return{ok:true,status:200,json:async()=>({ok:true,audit_event_id:'audit-1'})}}}});
 try{await openUnlinked(h);pick(h,'[data-pf-own-kind][value="service"]');pick(h,'[data-pf-own-stage]','full');pick(h,'[data-pf-own-job]','sess-b');h.q('[data-pf-note]').value='ขอสลิปที่ชัดกว่านี้';h.q('[data-pf-decision="issue"]').click();await tick();await tick();
 assert.equal(posts.length,1);assert.equal(posts[0].decision,'issue');assert.equal(posts[0].payment_stage,undefined);assert.equal(posts[0].session_id,undefined);
 }finally{h.dom.window.close()}
});

test('membership slip without a transfer time can be completed on the page', async()=>{
 const member={...proof,payment_stage:'membership',session_id:'',paid_at:null,evidence_amount_thb:1199,expected_amount_thb:1199};let saved=null;
 const h=setup({jobs:[],items:[member],exact:[member],fetch:async(_url,opts)=>{if(opts.method==='POST'){saved=JSON.parse(opts.body);return{ok:true,status:200,json:async()=>({ok:true})}}}});
 try{await tick();await tick();await h.open();h.image();assert.match(h.q('[data-pf-time]').textContent,/ใส่วันเวลาโอนก่อน/);
 h.q('[data-pf-time-save]').click();await tick();assert.equal(saved,null,'a time is required');
 h.q('[data-pf-time-value]').value='2026-01-02T03:04';h.q('[data-pf-time-save]').click();await tick();await tick();
 assert.deepEqual([saved.action,saved.paid_at,saved.amount_thb,saved.evidence_checked],['correct_evidence','2026-01-01T20:04:00.000Z',1199,true]);assert.equal(saved.decision,undefined,'saving a time never approves money');
 }finally{h.dom.window.close()}
});

test('a returning LINE customer is approved only after a person confirms it is the same one', async()=>{
 const member={...proof,payment_stage:'membership',session_id:'',paid_at:'2026-01-02T03:04:00Z'},sent=[];
 const h=setup({jobs:[],items:[member],exact:[member],fetch:async(_url,opts)=>{if(opts.method==='POST'){sent.push(JSON.parse(opts.body));return{ok:false,status:409,json:async()=>({ok:false,error:'line_binding_known_customer_review_required'})}}}});
 try{await tick();await tick();await h.open();assert.equal(h.q('[data-pf-time]'),null);h.image();h.q('[data-pf-match]').click();h.q('[data-pf-bank]').click();h.q('[data-pf-approve]').click();await tick();await tick();
 assert.equal(sent[0].known_customer_checked,undefined);h.q('[data-pf-checked]').click();await tick();await tick();assert.equal(sent[1].known_customer_checked,true);
 }finally{h.dom.window.close()}
});

test('a slip already sent with another bill is approved only after a person checks the bank', async()=>{
 const sent=[],h=setup({jobs:[],items:[proof],exact:[proof],fetch:async(_url,opts)=>{if(opts.method==='POST'){sent.push(JSON.parse(opts.body));return{ok:false,status:409,json:async()=>({ok:false,error:'slip_used_for_another_payment_review_required'})}}}});
 try{await tick();await tick();await h.open();h.image();h.q('[data-pf-match]').click();h.q('[data-pf-bank]').click();h.q('[data-pf-approve]').click();await tick();await tick();
 assert.equal(sent[0].repeated_slip_checked,undefined);assert.match(h.q('[data-pf-message]').textContent,/บิลอื่น/);h.q('[data-pf-checked]').click();await tick();await tick();assert.equal(sent[1].repeated_slip_checked,true);
 }finally{h.dom.window.close()}
});

test('the page shows the deposit standard of the job, not a fixed 30 percent',async()=>{
 const low={...underDeposit,evidence_amount_thb:1000,deposit_standard_percent:20,deposit_standard_minimum_thb:2000,deposit_received_percent:10,deposit_shortfall_thb:1000};
 const h=setup({items:[low],jobs:[underDepositJob],exact:[low]});
 try{await tick();await tick();await h.open();h.image();const seen=h.q('[data-pf-review]').textContent;assert.match(seen,/ต่ำกว่า 20%/);assert.doesNotMatch(seen,/30%/);
 }finally{h.dom.window.close()}
});

test('a membership shows the level and last day before approval, and a corrected day is what gets sent', async()=>{
 const member={...proof,payment_stage:'membership',session_id:'',paid_at:'2026-01-02T03:04:00Z'},sent=[];
 const h=setup({jobs:[],items:[member],exact:[member],fetch:async(_url,opts)=>{if(opts.method==='POST'){sent.push(JSON.parse(opts.body));return{ok:true,status:200,json:async()=>({ok:true,money_truth_changed:true})}}}});
 try{await tick();await tick();await h.open();await tick();h.image();assert.match(h.q('[data-pf-term]').textContent,/Standard/);const input=h.q('[data-pf-term-day]');assert.equal(input.value,'2027-01-01');
 h.q('[data-pf-match]').click();h.q('[data-pf-bank]').click();const type=v=>{input.value=v;input.dispatchEvent(new h.dom.window.Event('input',{bubbles:true}))};
 type('');assert.equal(h.q('[data-pf-approve]').disabled,true,'no day, no approval');type('2027-03-05');assert.match(h.q('[data-pf-term-note]').textContent,/แก้จากที่ระบบคิดให้/);
 h.q('[data-pf-approve]').click();await tick();await tick();assert.deepEqual([sent[0].decision,sent[0].membership_last_day,sent[0].membership_package_code],['approve','2027-03-05','standard']);
 }finally{h.dom.window.close()}
});

test('a membership the system cannot grant needs a tick to take the money only; a refused one cannot be approved', async()=>{
 const member={...proof,payment_stage:'membership',session_id:'',paid_at:'2026-01-02T03:04:00Z'};
 for(const stops of [false,true]){const sent=[];
 const h=setup({jobs:[],items:[member],exact:[member],term:()=>({ok:true,membership:{ready:false,stops,reason:'renewal_history_not_found',package_code:'premium'}}),fetch:async(_url,opts)=>{if(opts.method==='POST'){sent.push(JSON.parse(opts.body));return{ok:true,status:200,json:async()=>({ok:true,money_truth_changed:true})}}}});
 try{await tick();await tick();await h.open();await tick();h.image();h.q('[data-pf-match]').click();h.q('[data-pf-bank]').click();assert.equal(h.q('[data-pf-approve]').disabled,true);assert.match(h.q('[data-pf-term]').textContent,/ไม่พบประวัติ/);
 if(stops){assert.equal(h.q('[data-pf-term-none]'),null);continue}
 h.q('[data-pf-term-none]').click();h.q('[data-pf-approve]').click();await tick();await tick();assert.equal(sent[0].membership_no_rights_checked,true);assert.equal(sent[0].membership_last_day,undefined);
 }finally{h.dom.window.close()}}
});

test('a service payment never asks for a membership day', async()=>{
 const h=setup();try{await tick();await tick();await h.open();await tick();assert.equal(h.q('[data-pf-term]').hidden,true);assert.ok(!h.calls.some(c=>c.opts.method==='POST'));}finally{h.dom.window.close()}
});
