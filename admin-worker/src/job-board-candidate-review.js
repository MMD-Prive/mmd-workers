// Rendered only on the existing authenticated Job Board page. Every read uses
// the credential-bound admin API; no owner cookies or public media URLs.
import { jobBoardOwnerRequest } from './job-board-owner-request.js';
export function jobBoardCandidateReview() {
  return `<section id="jb-review" aria-label="ผู้สนใจงาน"><style>
#jb-review{max-width:1120px;margin:32px auto;padding:24px;background:#111;color:#f7f3eb;border:1px solid #65522f;border-radius:20px;font-family:inherit}#jb-review button,#jb-review input,#jb-review select{font:inherit;padding:10px;border:1px solid #65522f;border-radius:8px;background:#191919;color:inherit}#jb-review label{display:block;margin:12px 0}#jb-review input{width:min(100%,450px)}#jb-review article{border-top:1px solid #65522f;padding:20px 0}#jb-review .jb-media{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}#jb-review figure{margin:0;min-width:0}#jb-review img,#jb-review video{width:100%;max-height:320px;object-fit:contain;background:#000}#jb-review audio{width:100%;max-width:100%}#jb-review .jb-attachment{padding:12px;border:1px solid #65522f;border-radius:8px}#jb-review .jb-attachment figcaption{overflow-wrap:anywhere;margin:8px 0}#jb-review .jb-attachment small{display:block;margin:4px 0}#jb-review a{color:#e0bd72}#jb-review p{overflow-wrap:anywhere}#jb-review #jb-brief-form{padding:8px 0 0}#jb-review .jb-brief-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 12px}#jb-review .jb-brief-fields label{min-width:0;font-size:13px}#jb-review .jb-brief-fields input,#jb-review .jb-brief-fields select,#jb-review .jb-brief-fields textarea{box-sizing:border-box;width:100%;min-height:44px;font:inherit;color:#f7f3eb;background:#191919;padding:9px;border:1px solid #65522f;border-radius:8px}#jb-review .jb-brief-fields textarea{min-height:76px;resize:vertical}#jb-review .jb-brief-fields .wide{grid-column:1/-1}#jb-review .jb-brief-approval{display:flex;gap:9px;align-items:flex-start}#jb-review .jb-brief-approval input{width:22px;min-width:22px;height:22px;accent-color:#d8b779}#jb-review #jb-brief-save{min-height:44px}#jb-review #jb-brief-save:disabled{opacity:.5}@media(max-width:560px){#jb-review .jb-brief-fields{grid-template-columns:1fr}}
</style><h2>ผู้สนใจงาน</h2><p>ตรวจข้อมูลและสื่อที่ส่งเข้ามา · การเปิดดูไม่ผูก Model</p><button type="button" id="jb-jobs">โหลดรายการงาน</button><label>เลือกงาน <select id="jb-select"><option value="">เลือกงานจากรายการ</option></select></label><button type="button" id="jb-more" hidden>โหลดงานเพิ่มเติม</button><form id="jb-search"><label>หรือระบุ Job ID <input id="jb-id" required placeholder="JOB-…"></label><button>ดูผู้สนใจ</button></form><p id="jb-status" role="status"></p>
<div id="jb-close-controls" class="jb-extra" hidden><p id="jb-close-status" role="status" aria-live="polite"></p><button id="jb-close" type="button">ปิดรับสมัครงานนี้</button></div>
<details id="jb-entry-settings" class="jb-extra" hidden><summary>ช่องทางส่งงาน · <span id="jb-entry-current"></span></summary><label for="jb-entry-mode">ช่องทางส่งงานจากลิงก์ Broadcast</label><select id="jb-entry-mode" aria-describedby="jb-entry-hint"><option value="my_model">ผ่าน MY MODEL</option><option value="direct">Job Board โดยตรง (สำรอง)</option></select><p id="jb-entry-hint"></p><button id="jb-entry-save" type="button" disabled>บันทึกช่องทางส่งงาน</button><p id="jb-entry-status" role="status" aria-live="polite"></p><a id="jb-entry-link" target="_blank" rel="noopener noreferrer">เปิดลิงก์ Broadcast เดิม</a></details>
<details id="jb-brief-settings" class="jb-extra" hidden>
<summary>แก้บรีฟประกาศนี้ · <span id="jb-brief-revision"></span></summary>
<p>แก้เฉพาะข้อความและเงื่อนไขที่เปลี่ยน · ใช้ Job ID และ Broadcast Link เดิม · ผู้ส่งข้อมูลแล้วต้องตรวจรับตามบรีฟใหม่</p>
<form id="jb-brief-form"><div class="jb-brief-fields">
<label>หัวข้องาน<input name="title" maxlength="160" required></label>
<label>ค่าตอบแทน (ถึงตัว)<input name="compensation" maxlength="120"></label>
<label>วันที่<input name="date" maxlength="80"></label>
<label>เวลา<input name="time" maxlength="80"></label>
<label>ระยะเวลา<input name="duration" maxlength="80"></label>
<label>เขต<input name="area" maxlength="120"></label>
<label class="wide">ชื่อสถานที่<input name="venue_name" maxlength="160"></label>
<label>จำนวนลูกค้า<input name="customer_count" type="number" min="1" max="20"></label>
<label>จำนวนรูปที่แนะนำ<input name="media_count" type="number" min="1" max="8"></label>
<label>เพศลูกค้า<select name="customer_gender"><option value="unspecified">ไม่ระบุ</option><option value="male">ชาย</option><option value="female">หญิง</option><option value="couple">คู่</option><option value="mixed">Mixed</option></select></label>
<label class="wide">ข้อความลงประกาศ<textarea name="listing_description" maxlength="1000"></textarea></label>
<label class="wide">ลักษณะที่ต้องการ<textarea name="required_appearance_profile" maxlength="600"></textarea></label>
<label class="wide">รายละเอียดลูกค้าสำหรับผู้สมัคร (ไม่ระบุตัวตน)<textarea name="safe_customer_description" maxlength="500"></textarea></label>
<label class="wide">โน้ตหลังบ้านเท่านั้น<textarea name="owner_note" maxlength="1200"></textarea></label>
</div>
<label class="jb-brief-approval"><input type="checkbox" id="jb-brief-reviewed">ตรวจข้อความที่จะแสดงแก่ผู้สมัครและยืนยันว่าไม่มีชื่อ/เบอร์/LINE ของลูกค้า</label>
<button id="jb-brief-save" type="submit">บันทึกบรีฟลงประกาศเดิม</button>
<p id="jb-brief-status" role="status" aria-live="polite"></p>
</form></details>
${jobBoardOwnerRequest()}<div id="jb-shortlist" hidden style="position:sticky;top:0;z-index:2;background:#191919;padding:12px;border:1px solid #65522f;border-radius:10px"><p id="jb-shortlist-count" role="status"></p><button id="jb-shortlist-next" type="button" disabled>เตรียม Presentation</button><p id="jb-shortlist-status" role="status"></p></div><div id="jb-results"></div></section><script>
(()=>{
const root=document.getElementById('jb-review'),q=s=>root.querySelector(s),base='/v1/admin/jobs/broadcast';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let cursor=null,entryJob=null,entryBusy=false,briefBusy=false,closeBusy=false,loadSequence=0;
const shortlistByJob=new Map(),candidateRef=/^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/;
const shortlistFor=id=>{if(!shortlistByJob.has(id)){let rows=[];try{const value=JSON.parse(sessionStorage.getItem('mmd-owner-job-shortlist:'+id)||'[]');if(Array.isArray(value))rows=value.filter(ref=>candidateRef.test(ref)).slice(0,12)}catch{}shortlistByJob.set(id,new Set(rows))}return shortlistByJob.get(id)};
function saveShortlist(id){try{sessionStorage.setItem('mmd-owner-job-shortlist:'+id,JSON.stringify([...shortlistFor(id)]))}catch{}}
function shortlistEligible(job,a){return job?.public?.world==='public'&&['job','recruitment'].includes(job.public.listing_kind)&&a.submission_status==='submitted'&&['candidate_pending_owner','owner_approved','bound_after_owner_review','new_candidate'].includes(a.workflow_status)&&a.application_kind!=='direct_contact'&&candidateRef.test(a.application_ref||'')&&!a.application_ref.startsWith('APP-CONTACT-')&&!(job.id==='JOB-20261214-4B0C9E512589'&&a.application_ref==='APP-20261214-B45593E69F93')&&a.applicant?.share_profile_consent===true&&a.uploads?.some(u=>Number.isInteger(u.slot)&&u.slot>=1&&u.slot<=8&&['image/jpeg','image/png','image/webp'].includes(u.content_type)&&/^[a-f0-9]{64}$/.test(u.sha256||''));}
function updateShortlist(job){const set=shortlistFor(job.id);q('#jb-shortlist').hidden=false;q('#jb-shortlist-count').textContent='ผ่านเข้ารอบ '+set.size+' / 12 คน · ยังไม่ได้สร้างลิงก์';q('#jb-shortlist-next').disabled=!set.size;}
function addShortlistButton(el,job,a){if(!shortlistEligible(job,a))return;const set=shortlistFor(job.id),b=document.createElement('button');b.type='button';b.dataset.jbShortlist=a.application_ref;const refresh=()=>{const checked=set.has(a.application_ref);b.textContent=checked?'✓ ผ่านเข้ารอบแล้ว · เอาออก':'ผ่านเข้ารอบ';b.setAttribute('aria-pressed',String(checked));b.style.borderColor=checked?'#c8aa66':''};refresh();b.onclick=()=>{if(set.has(a.application_ref))set.delete(a.application_ref);else{if(set.size>=12){q('#jb-shortlist-status').textContent='เลือกได้สูงสุด 12 คนต่อ Presentation';return}set.add(a.application_ref)}saveShortlist(job.id);q('#jb-shortlist-status').textContent='';refresh();updateShortlist(job)};el.append(b);}
function openShortlist(){if(!entryJob)return;const refs=[...shortlistFor(entryJob.id)];if(!refs.length)return;const panel=q('#jb-owner-request'),link=panel.querySelector('[data-bound-link]');const href=link.getAttribute('href'),record=link.dataset.record;if(!href||!/^rec[A-Za-z0-9]{14}$/.test(record||'')){panel.open=true;q('#jb-shortlist-status').textContent='ผูกลูกค้าของงานนี้ก่อน แล้วกดเตรียม Presentation อีกครั้ง';return}const target=new URL(href,location.origin);if(target.origin!==location.origin||target.pathname!=='/internal/admin/my-mmd/your-request'||!target.searchParams.get('q'))return;target.hash=new URLSearchParams([['jb_job',entryJob.id],['jb_record',record],...refs.map(ref=>['jb_ref',ref])]).toString();location.assign(target.href);}
async function readAllCandidates(id,sequence){let cursor='',job=null,rows=[],seen=new Set(),refs=new Set();do{const d=await api('/'+encodeURIComponent(id)+'/candidates?page=1'+(cursor?'&cursor='+encodeURIComponent(cursor):''));if(sequence!==loadSequence)return null;if(d.job?.id!==id||!Array.isArray(d.candidates)||!(d.next_cursor===null||typeof d.next_cursor==='string'&&d.next_cursor))throw Error('โหลดใบสมัครไม่ครบ · กรุณาลองใหม่');job=d.job;for(const row of d.candidates){if(!candidateRef.test(row.application_ref||'')||refs.has(row.application_ref))throw Error('พบรายการไม่ครบหรือซ้ำ · กรุณาโหลดใหม่');refs.add(row.application_ref);rows.push(row)}q('#jb-status').textContent='กำลังโหลดใบสมัคร '+rows.length+' รายการ…';cursor=d.next_cursor;if(cursor&&seen.has(cursor))throw Error('โหลดใบสมัครไม่ครบ · กรุณาลองใหม่');seen.add(cursor)}while(cursor);return{job,candidates:rows};}
const briefFields=['title','date','time','duration','area','venue_name','compensation','customer_count','customer_gender','media_count','listing_description','safe_customer_description','required_appearance_profile','owner_note'];
function briefValue(job,key){if(key==='owner_note')return job.protected?.owner_note||'';if(key==='media_count')return String(Math.min(8,Number(job.public?.media_requirements?.count)||8));return String(job.public?.[key]??'')}
async function api(path){const r=await fetch(base+path,{credentials:'same-origin',cache:'no-store'});const d=await r.json();if(!r.ok||!d.ok)throw Error(r.status===401?'กรุณาเข้าสู่ระบบหลังบ้านด้วยสิทธิ์ทีมงาน':d.error||'โหลดข้อมูลไม่ได้');return d}
function showClose(job,message='') {
 const box=q('#jb-close-controls');if(!box)return;box.hidden=!job;if(!job)return;
 q('#jb-close').hidden=job.status!=='published';q('#jb-close').disabled=closeBusy;
 q('#jb-close-status').textContent=message||(job.status==='closed'?'ปิดรับสมัครแล้ว · ดูผู้สมัครและคัดเลือกต่อได้':job.status==='published'?'เปิดรับสมัครอยู่':job.status==='draft'?'ประกาศยังไม่เผยแพร่':'ประกาศนี้ไม่ได้เปิดรับสมัคร');
}
async function closeJob() {
 if(closeBusy||!entryJob||entryJob.status!=='published')return;
 const job=entryJob,sequence=loadSequence;closeBusy=true;showClose(job,'กำลังปิดรับสมัคร…');let saved=null,failure='';
 try {
   const response=await fetch(base+'/'+encodeURIComponent(job.id)+'/close',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify({expected_updated_at:job.updated_at})});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true||data.job?.id!==job.id||data.job.status!=='closed')throw Error(response.status===401?'owner_admin_session_required':data.error||'job_close_unconfirmed');
   saved=data.job;
 } catch(error) {failure=error.message;try{const data=await api('/'+encodeURIComponent(job.id));if(data.job?.id===job.id)saved=data.job}catch{}}
 finally {
   closeBusy=false;
   if(sequence!==loadSequence){
     if(q('#jb-id').value.trim()!==job.id){showClose(entryJob);return}
     // A read started before closing must not restore the published state.
     await load();if(entryJob?.id!==job.id)return;
   }else if(entryJob?.id===job.id){if(saved)showEntry(saved)}else{showClose(entryJob);return}
   showClose(entryJob,entryJob.status==='closed'?'ปิดรับสมัครแล้ว · ดูผู้สมัครและคัดเลือกต่อได้':failure==='job_close_conflict'?'งานนี้มีการแก้ไขล่าสุด · ตรวจสถานะแล้วกดปิดรับสมัครอีกครั้ง':failure==='owner_admin_session_required'?'Session หมดอายุ · เข้าสู่ระบบแล้วลองใหม่':'ยังยืนยันการปิดรับสมัครไม่ได้ · โหลดงานอีกครั้งเพื่อตรวจสอบ');
 }
}
function showBrief(job) {
 const box=q('#jb-brief-settings'),form=q('#jb-brief-form');
 if(!box || !form)return;
 box.hidden=!job;if(!job)return;
 for(const key of briefFields){const el=form.elements.namedItem(key);if(el)el.value=briefValue(job,key)}
 q('#jb-brief-revision').textContent='Revision '+(Number(job.public?.brief_revision)||1);
 q('#jb-brief-reviewed').checked=false;
 q('#jb-brief-status').textContent='';
 q('#jb-brief-save').disabled=briefBusy;
}
async function saveBrief(event) {
 event.preventDefault();
 if(briefBusy||!entryJob)return;
 const job=entryJob,sequence=loadSequence,form=q('#jb-brief-form'),fields={};
 for(const key of briefFields){const el=form.elements.namedItem(key);if(!el)continue;const value=String(el.value??'').trim();if(value!==briefValue(job,key).trim())fields[key]=['customer_count','media_count'].includes(key)?Number(value):value}
 if(!Object.keys(fields).length){q('#jb-brief-status').textContent='ไม่มีข้อมูลที่เปลี่ยน';return}
 if(!q('#jb-brief-reviewed').checked){q('#jb-brief-status').textContent='ตรวจและยืนยันข้อความก่อนบันทึก';return}
 briefBusy=true;q('#jb-brief-save').disabled=true;q('#jb-brief-status').textContent='กำลังบันทึกบรีฟ…';let saved=null,failure='';
 try {
   const res=await fetch(base+'/'+encodeURIComponent(job.id)+'/brief',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify({expected_updated_at:job.updated_at,reviewed_public_copy:true,fields})});
   const data=await res.json().catch(()=>({}));
   if(!res.ok||data.ok!==true||data.job?.id!==job.id)throw Error(data.error||'job_brief_unconfirmed');
   saved=data.job;
 } catch(e) {failure=e.message;try{const data=await api('/'+encodeURIComponent(job.id));if(data.job?.id===job.id)saved=data.job}catch{}}
 finally{
   briefBusy=false;
   if(sequence!==loadSequence||entryJob?.id!==job.id)return;
   const ok=saved&&Object.keys(fields).every(key=>String(briefValue(saved,key)).trim()===String(fields[key]).trim());
   if(ok)showEntry(saved);
   else {
     // Preserve typed local changes on a conflict or lost network response.
     // A newer authoritative revision requires a fresh explicit review.
     if(saved){entryJob=saved;q('#jb-brief-revision').textContent='Revision '+(Number(saved.public?.brief_revision)||1);}
     q('#jb-brief-reviewed').checked=false;
     q('#jb-brief-save').disabled=false;
   }
   q('#jb-brief-status').textContent=ok?'บันทึกบรีฟแล้ว · ลิงก์เดิมใช้ต่อได้':failure==='job_brief_conflict'?'มีการแก้ไขจากอีกแท็บ · ข้อความที่พิมพ์ยังอยู่ กรุณาตรวจและยืนยันใหม่':'ยังยืนยันการแก้บรีฟไม่ได้ · ข้อความยังอยู่ กรุณาตรวจอีกครั้ง';
 }
}
function entryMode(job){return job.public?.application_entry_mode||(job.public?.world==='public'&&job.public?.listing_kind==='recruitment'?'direct':'my_model')}
function entryHint(){if(!entryJob)return;const privateJob=entryJob.public?.world==='private',mode=q('#jb-entry-mode').value;
q('#jb-entry-mode').disabled=entryBusy||privateJob;q('#jb-entry-save').disabled=entryBusy||privateJob||mode===entryMode(entryJob);
q('#jb-entry-hint').textContent=privateJob?'งาน Private ใช้ MY MODEL เพื่อยืนยันตัวตน':mode==='direct'?'รับข้อมูลและรูปผ่าน Job Board เข้าคิวผู้สนใจงานนี้ · ใช้ลิงก์เดิมได้':'เปิดผ่าน MY MODEL ตามเส้นทางเดิม · ใช้ลิงก์เดิมได้'}
function showEntry(job){entryJob=job?.id?job:null;root.dispatchEvent?.(new CustomEvent('mmd-job-board-selected',{detail:{job:entryJob}}));showBrief(entryJob);showClose(entryJob);const box=q('#jb-entry-settings');if(!box)return;box.hidden=!entryJob;if(!entryJob)return;
q('#jb-entry-mode').value=entryMode(job);q('#jb-entry-current').textContent=entryMode(job)==='direct'?'ส่งตรงผ่าน Job Board':'ผ่าน MY MODEL';q('#jb-entry-status').textContent='';
const link=q('#jb-entry-link');try{const url=new URL(job.broadcast_url);if(!['mmdbkk.com','www.mmdbkk.com'].includes(url.hostname)||url.protocol!=='https:'||!/^\\/j\\/[A-F0-9]{12}$/.test(url.pathname)||url.username||url.password||url.port||url.search||url.hash)throw Error();link.href=url.href;link.hidden=false}catch{link.removeAttribute('href');link.hidden=true}entryHint()}
async function saveEntry(){if(entryBusy||!entryJob)return;const job=entryJob,mode=q('#jb-entry-mode').value,sequence=loadSequence;if(job.public?.world==='private'||mode===entryMode(job))return;
entryBusy=true;entryHint();q('#jb-entry-status').textContent='กำลังบันทึกช่องทาง…';let saved=null,failure='';
try{const r=await fetch(base+'/'+encodeURIComponent(job.id)+'/entry-mode',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify({application_entry_mode:mode,expected_updated_at:job.updated_at})});const d=await r.json();if(!r.ok||!d.ok||d.job?.id!==job.id||entryMode(d.job)!==mode)throw Error(d.error||'job_entry_mode_unconfirmed');saved=d.job}
catch(e){failure=e.message;try{const d=await api('/'+encodeURIComponent(job.id));if(d.job?.id===job.id)saved=d.job}catch{}}
finally{entryBusy=false;if(sequence!==loadSequence){if(q('#jb-id').value.trim()===job.id){await load();if(entryJob?.id===job.id&&entryMode(entryJob)===mode)q('#jb-entry-status').textContent='บันทึกแล้ว · ใช้ลิงก์ Broadcast เดิมได้'}entryHint()}else if(entryJob?.id===job.id){if(saved)showEntry(saved);entryHint();q('#jb-entry-status').textContent=saved&&entryMode(saved)===mode?'บันทึกแล้ว · ใช้ลิงก์ Broadcast เดิมได้':failure==='job_entry_mode_conflict'?'งานนี้มีการแก้ไขล่าสุด · ตรวจช่องทางที่โหลดมาแล้วเลือกอีกครั้ง':failure==='owner_admin_session_required'?'Session หมดอายุ · เข้าสู่ระบบแล้วลองใหม่':'ยังยืนยันการเปลี่ยนช่องทางไม่ได้ · โหลดงานอีกครั้งเพื่อตรวจสอบ'}else{entryHint()}}}
async function jobs(more=false){try{q('#jb-status').textContent='กำลังโหลดงาน…';const d=await api('?limit=50'+(more&&cursor?'&cursor='+encodeURIComponent(cursor):''));if(!more)q('#jb-select').innerHTML='<option value="">เลือกงานจากรายการ</option>';for(const j of d.jobs){const o=document.createElement('option');o.value=j.id;o.textContent=(j.public?.title||j.id)+' · '+(j.public?.world||'')+' · '+j.id;q('#jb-select').append(o)}cursor=d.next_cursor;q('#jb-more').hidden=!cursor;q('#jb-status').textContent='เลือกงานเพื่อดูผู้สนใจ'}catch(e){q('#jb-status').textContent=e.message}}
function contactAttachments(media,id,application){for(const u of application.uploads||[]){const slot=Number(u.slot);if(!Number.isInteger(slot)||slot<1||slot>5||u.kind!=='attachment')continue;const url=base+'/'+encodeURIComponent(id)+'/candidates/'+encodeURIComponent(application.application_ref)+'/media/'+slot;
const name=String(u.name||'ไฟล์แนบ '+slot),type=String(u.content_type||'');const tag=['image/jpeg','image/png','image/webp','image/gif'].includes(type)?'img':['video/mp4','video/quicktime','video/webm'].includes(type)?'video':['audio/mpeg','audio/mp4','audio/wav','audio/x-wav','audio/ogg','audio/webm'].includes(type)?'audio':null;
const figure=document.createElement('figure');figure.className='jb-attachment';const label=document.createElement('figcaption');label.textContent=name;
if(tag){const preview=document.createElement(tag);if(tag==='img'){preview.alt=name;preview.loading='lazy'}else{preview.controls=true;preview.preload='metadata'}preview.src=url;preview.addEventListener('error',()=>{label.textContent=name+' · เปิดตัวอย่างไม่ได้ ใช้ลิงก์ไฟล์ด้านล่าง'});figure.append(preview)}figure.append(label);
if(Number.isFinite(u.bytes)&&u.bytes>0){const size=document.createElement('small');size.textContent=u.bytes>=1048576?(u.bytes/1048576).toFixed(1)+' MB':Math.max(1,Math.ceil(u.bytes/1024))+' KB';figure.append(size)}
const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener';link.textContent=tag?'เปิดไฟล์ขนาดเต็ม':'ดาวน์โหลดไฟล์';figure.append(link);media.append(figure)}}
function telegramContact(el,application){const contact=application.notification_contact?.telegram;const note=document.createElement('p');note.className='jb-telegram-contact';if(contact?.verified===true){note.textContent='Telegram ยืนยันแล้ว · ช่องทางรับแจ้งผล';if(/^[A-Za-z0-9_]{5,32}$/.test(contact.telegram_username||'')){const link=document.createElement('a');link.href='https://t.me/'+encodeURIComponent(contact.telegram_username);link.target='_blank';link.rel='noopener noreferrer';link.textContent=' @'+contact.telegram_username;note.append(link)}}else{note.textContent='ยังไม่ได้ยืนยัน Telegram · ติดต่อจาก LINE หรือเบอร์ที่ฝากไว้'}el.append(note)}
function curatedStatus(el,application){const info=application.curated_application;if(!info)return;const box=document.createElement('div');box.className='jb-attachment';const label=document.createElement('strong');label.textContent=info.queue_state==='selected'?'อยู่ในตัวเลือกสุดท้าย · ไม่ส่งข้อความคืนคิว':'คืนคิวงานนี้แล้ว · Curated Application'+(info.admission_round==='R2'?' · R2':'');const note=document.createElement('p');const delivery={sent:'แจ้ง LINE แล้ว',pending:'กำลังส่งแจ้งเตือน',contact_unverified:'รอติดต่อเอง: ยังไม่มี LINE ที่ยืนยันสำหรับส่งอัตโนมัติ',selected_in_final:'อยู่ในตัวเลือกสุดท้าย',manual_review:'ต้องติดต่อต่อเอง: การส่งอัตโนมัติยังไม่สำเร็จ'};note.textContent=(info.model_id?'Model ID: '+info.model_id:'กำลังเตรียม Model ID')+' · '+(delivery[info.delivery]||'กำลังตรวจสถานะแจ้งเตือน');const progress=document.createElement('p');progress.textContent=info.completion==='completed'?'เติมข้อมูลแล้ว · ให้ช่วยดูงานอื่นต่อ':info.completion==='declined'?'ยังไม่ต้องการให้ช่วยดูงานเพิ่ม':'ข้อมูลและรูปเดิมผ่านคัดแล้ว · รอเติมข้อมูลเพิ่มเติม';box.append(label,note,progress);if(info.extras){const extra=document.createElement('p');extra.style.whiteSpace='pre-wrap';extra.textContent=[info.extras.occupation&&'อาชีพ: '+info.extras.occupation,info.extras.work_scope&&'งานที่สะดวก: '+info.extras.work_scope,info.extras.available_at&&'เวลาที่สะดวก: '+info.extras.available_at,info.extras.note&&'เพิ่มเติม: '+info.extras.note].filter(Boolean).join(' · ');box.append(extra)}if(info.queue_state==='selected'){el.append(box);return}try{const url=new URL(info.continuation_url);if(url.origin==='https://sigil.mmdbkk.com'&&url.pathname.startsWith('/public/api/jobs/curated/')&&/^jbc_[a-f0-9]{32}$/.test(url.pathname.slice('/public/api/jobs/curated/'.length))&&url.hash.startsWith('#t=')){const link=document.createElement('a');link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';link.textContent='เปิดใบสมัครต่อ';const copy=document.createElement('button');copy.type='button';copy.textContent='คัดลอกลิงก์ส่งต่อ';copy.onclick=async()=>{try{await navigator.clipboard.writeText(url.href);copy.textContent='คัดลอกแล้ว'}catch{copy.textContent='เปิดใบสมัครแล้วคัดลอกลิงก์'}};box.append(link,copy)}}catch{}el.append(box)}
async function load(){const id=q('#jb-id').value.trim(),sequence=++loadSequence;showEntry(null);q('#jb-shortlist').hidden=true;q('#jb-shortlist-status').textContent='';const box=q('#jb-results');box.replaceChildren();if(!id){q('#jb-status').textContent='เลือกงานเพื่อดูผู้สนใจ';return}q('#jb-status').textContent='กำลังโหลดผู้สนใจ…';try{const d=await readAllCandidates(id,sequence);if(!d||sequence!==loadSequence)return;showEntry(d.job);const submitted=d.candidates.filter(a=>a.submission_status==='submitted'),applications=submitted.filter(a=>a.application_kind!=='direct_contact'&&!a.application_ref.startsWith('APP-CONTACT-')),drafts=d.candidates.filter(a=>a.submission_status==='draft').length;const valid=new Set(applications.filter(a=>shortlistEligible(d.job,a)).map(a=>a.application_ref));for(const ref of shortlistFor(id))if(!valid.has(ref))shortlistFor(id).delete(ref);saveShortlist(id);if(d.job.public?.world==='public'&&['job','recruitment'].includes(d.job.public?.listing_kind))updateShortlist(d.job);q('#jb-status').textContent='งาน '+(d.job.public?.title||id)+' · '+id+' · ใบสมัครส่งสำเร็จ '+applications.length+' · ติดต่อส่วนตัว '+(submitted.length-applications.length)+' · ร่างยังไม่ส่ง '+drafts+' · ตรวจครบทุกหน้า';for(const a of submitted){const el=document.createElement('article');const linked=a.identity?.verified_model_record_id;el.innerHTML='<h3>'+esc(a.applicant?.nickname||'ไม่ระบุชื่อ')+'</h3><p>LINE: '+esc(a.applicant?.line_id||'—')+' · เบอร์: '+esc(a.applicant?.phone||'—')+'</p><p>งานต้นทาง: '+esc(d.job.public?.title||id)+' · '+esc(id)+'</p><p>รายการ: '+esc(a.application_ref)+'</p><p>'+(linked?'ผูก Model แล้ว: '+esc(linked):'ยังไม่ผูก Model')+' · '+esc(a.workflow_status)+' · '+esc(a.identity?.identity_class)+'</p><div class="jb-media"></div>';const profile=a.applicant||{};
if(a.application_kind==='direct_contact'){const label=document.createElement('strong');label.textContent='ขอติดต่อส่วนตัว · ไม่ใช่ใบสมัคร';const message=document.createElement('p');message.textContent=profile.direct_contact_message||'—';message.style.whiteSpace='pre-wrap';const note=document.createElement('p');note.textContent='สำหรับติดต่อกลับเท่านั้น · ห้ามใช้เพื่อเสนอโปรไฟล์แก่ลูกค้า';const notification=document.createElement('p');const states={sent:'ส่ง Telegram แล้ว',pending:'รอส่ง Telegram',not_configured:'Telegram ยังไม่ได้ตั้งค่า',not_sent:'แจ้งเตือนไม่สำเร็จ',unconfirmed:'ยังยืนยันการส่ง Telegram ไม่ได้'};notification.textContent='Telegram: '+(states[a.owner_notification?.state]||'ไม่ทราบสถานะ');const media=el.querySelector('.jb-media');contactAttachments(media,id,a);el.append(label,message,note,media,notification);box.append(el);continue;}
const facts=[profile.age&&'อายุ '+profile.age+' ปี',profile.height_cm&&'สูง '+profile.height_cm+' ซม.',profile.weight_kg&&'หนัก '+profile.weight_kg+' กก.',profile.area&&'ย่าน '+profile.area,profile.available_at&&'พร้อม '+profile.available_at.replace('T',' ').replace('+07:00',' เวลาไทย'),profile.work_scope&&'ขอบเขตงาน '+profile.work_scope,profile.referral&&'ผู้แนะนำ '+profile.referral,profile.share_profile_consent===true?'ยินยอมให้เสนอโปรไฟล์แล้ว':'ตรวจความยินยอมก่อนเสนอโปรไฟล์'].filter(Boolean);
const readiness=document.createElement('p');readiness.textContent=facts.join(' · ');el.append(readiness);
if(typeof profile.customer_message==='string'&&profile.customer_message.trim()){const message=document.createElement('section');message.className='jb-customer-message';const label=document.createElement('strong');label.textContent='ข้อความถึงลูกค้า';const text=document.createElement('p');text.textContent=profile.customer_message;text.style.whiteSpace='pre-wrap';message.append(label,text);el.append(message)}
telegramContact(el,a);curatedStatus(el,a);addShortlistButton(el,d.job,a);
const media=el.querySelector('.jb-media');for(const u of a.uploads||[]){const slot=Number(u.slot);if(!Number.isInteger(slot)||slot<1||slot>10)continue;const url=base+'/'+encodeURIComponent(id)+'/candidates/'+encodeURIComponent(a.application_ref)+'/media/'+slot;const caption=u.kind==='clip'?'คลิป':u.kind==='compcard'?'คอมการ์ด':'รูป '+slot;const figure=document.createElement('figure'),label=document.createElement('figcaption');label.textContent=caption;const node=document.createElement(u.kind==='clip'?'video':'img');if(u.kind==='clip'){node.controls=true;node.preload='metadata'}else{node.alt=caption;node.loading='lazy'}node.src=url;node.addEventListener('error',()=>{label.textContent=caption+' · เปิดไฟล์ไม่ได้ กรุณาลองใหม่หรือเข้าสู่ระบบอีกครั้ง'});const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener';link.textContent='เปิด'+caption+'ขนาดเต็ม';figure.append(node,label,link);media.append(figure)}box.append(el)}if(!submitted.length)box.textContent='ยังไม่มีผู้ส่งข้อมูลสำหรับงานนี้'}catch(e){if(sequence===loadSequence)q('#jb-status').textContent=e.message}}
if(q('#jb-brief-form'))q('#jb-brief-form').onsubmit=saveBrief;
if(q('#jb-close'))q('#jb-close').onclick=closeJob;
if(q('#jb-entry-mode'))q('#jb-entry-mode').onchange=entryHint;if(q('#jb-entry-save'))q('#jb-entry-save').onclick=saveEntry;
q('#jb-shortlist-next').onclick=openShortlist;
q('#jb-jobs').onclick=()=>jobs();q('#jb-more').onclick=()=>jobs(true);q('#jb-select').onchange=()=>{q('#jb-id').value=q('#jb-select').value;load()};q('#jb-search').onsubmit=e=>{e.preventDefault();load()};
const deepLinkJob=new URLSearchParams(location.search).get('job_id');if(deepLinkJob&&/^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/.test(deepLinkJob)){q('#jb-id').value=deepLinkJob;load();}
})();</script>`;
}

