// Attached to the existing authenticated Job Board; the same Curated Selection record is managed in this job.
import { applicantMatchingScript } from './applicant-matching-page.js';
export function jobBoardOwnerRequest() {
  return `<details id="jb-owner-request" data-jb-owner-panel class="jb-extra" hidden>
<style>
#jb-owner-request,#jb-shortlist,#jb-reserves{box-sizing:border-box;margin:14px 0;padding:12px;border:1px solid #ded4c4;border-radius:12px;color:#26201c;background:#faf6ed;overflow-wrap:anywhere}
#jb-owner-request,#jb-curated-list,#jb-reserves{scroll-margin-top:100px}
#jb-review :is(#jb-owner-request,#jb-shortlist,#jb-reserves) summary{cursor:pointer;min-height:44px;box-sizing:border-box;padding:10px 0;font-weight:650}
#jb-owner-request p,#jb-shortlist p,#jb-reserves p{margin:6px 0}
#jb-owner-request p:empty,#jb-shortlist p:empty,#jb-reserves p:empty{display:none}
#jb-owner-request fieldset{border:0;padding:0;margin:0;min-width:0}
#jb-owner-request .jb-owner-fields{display:grid;grid-template-columns:minmax(0,1fr);gap:0 12px}
#jb-owner-request label,#jb-reserves label{font-size:14px;min-width:0}
#jb-owner-request input,#jb-owner-request textarea,#jb-reserves input{box-sizing:border-box;width:100%;max-width:100%;min-height:44px;font:inherit;font-size:16px;color:#26201c;background:#fffdf7;padding:10px;border:1px solid #cfc3b3;border-radius:8px}
#jb-owner-request textarea{min-height:88px;resize:vertical}
#jb-review :is(#jb-owner-request,#jb-shortlist,#jb-reserves) button{min-height:44px;background:#fffdf7;color:#4c3b32;border-color:#cfc3b3;max-width:100%;cursor:pointer}
#jb-owner-request button:disabled,#jb-shortlist button:disabled{opacity:.65}
#jb-review :is(#jb-owner-request,#jb-shortlist,#jb-reserves) :focus-visible{outline:2px solid #8f2636;outline-offset:3px}
#jb-owner-request .jb-owner-choice,#jb-owner-request .jb-owner-confirm{display:flex;gap:10px;align-items:center}
#jb-owner-request .jb-owner-choice{padding:10px;border:1px solid #cfc3b3;border-radius:8px;background:#fffdf7;cursor:pointer}
#jb-owner-request .jb-owner-choice:has(:checked){border-color:#8f2636}
#jb-owner-request .jb-owner-choice span{min-width:0}
#jb-review #jb-owner-request input:is([type=radio],[type=checkbox]){width:22px!important;min-width:22px!important;height:22px;min-height:22px!important;flex:0 0 22px;accent-color:#8f2636;padding:0!important;margin:0}
#jb-owner-request small,#jb-reserves small{display:block;color:#655a50;margin-top:4px}
#jb-owner-request [data-selected-client],#jb-owner-request [data-bound-terms],#jb-owner-request [data-owner-summary]{white-space:pre-wrap}
#jb-owner-request [data-owner-summary]{padding:10px 12px;background:#fffdf7;border-left:3px solid #8f2636;border-radius:6px}
#jb-owner-request[hidden],#jb-owner-request [hidden],#jb-reserves[hidden],#jb-shortlist[hidden]{display:none!important}
#jb-review #jb-shortlist{background:#fffdf7;border-top:3px solid #8f2636}
#jb-shortlist-count{font-weight:700}
#jb-shortlist .jb-owner-actions,#jb-review .jb-owner-chips{display:flex;flex-wrap:wrap;gap:6px}
#jb-review .jb-owner-chips:not(:empty){margin:8px 0}
#jb-review .jb-owner-chips button{overflow-wrap:anywhere;white-space:normal;font-size:14px}
#jb-review #jb-shortlist .jb-owner-actions button{flex:1 1 220px}
#jb-review #jb-owner-request [data-owner-save]:enabled,#jb-review #jb-shortlist #jb-shortlist-next:enabled{background:#8f2636!important;color:#fff!important;-webkit-text-fill-color:#fff!important;border-color:#8f2636!important}
@media(min-width:600px){#jb-owner-request .jb-owner-fields{grid-template-columns:repeat(2,minmax(0,1fr))}#jb-owner-request .wide{grid-column:1/-1}
#jb-review .jb-owner-search{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:end}#jb-review .jb-owner-search label{margin:0}}
</style>
<summary>ลูกค้าและบรีฟงาน<span data-client-summary></span></summary>
<p data-owner-status role="status" aria-live="polite"></p>
<button data-context-retry type="button" hidden>โหลดรายละเอียดอีกครั้ง</button>
<div data-bound hidden><p data-bound-name></p><p data-bound-terms></p><button type="button" data-bound-link disabled>เปิด Presentation / ผลการเลือก</button></div>
<div data-create hidden>
<form data-client-search><fieldset data-search-controls>
<div class="jb-owner-search"><label>ค้นชื่อลูกค้า (Per Rename)<input name="client_query" maxlength="160" autocomplete="off" required></label>
<button type="submit">ค้นหาลูกค้า</button></div>
<p data-search-status role="status" aria-live="polite"></p><div data-client-results></div>
</fieldset></form>
<p data-selected-client></p>
<form data-owner-form><fieldset data-request-controls>
<p data-owner-summary></p>
<details data-terms><summary>ดูหรือแก้บรีฟสำหรับลูกค้า</summary>
<div class="jb-owner-fields">
<label class="wide">โจทย์ / สเปกที่ต้องการ<textarea name="spec" maxlength="600" required></textarea></label>
<label>วันและเวลาเริ่มงาน · เวลาไทย<input name="starts_at" type="datetime-local" step="60" required><small>Asia/Bangkok</small></label>
<label class="wide">ย่าน / พื้นที่งาน<input name="area" maxlength="120" required></label>
</div></details>
<label>งบรวมของลูกค้า (บาท)<input name="budget_thb" type="number" inputmode="numeric" min="1" max="10000000" step="1" required placeholder="กรอกยอดรวมครั้งเดียว"></label>
<label class="jb-owner-confirm"><input data-owner-confirmed type="checkbox">ตรวจชื่อลูกค้า โจทย์ งบรวม วันเวลา และพื้นที่งานครบแล้ว</label></fieldset>
<button data-owner-save type="submit" disabled>ผูกลูกค้าและบันทึกคำขอ</button>
</form></div></details>
<div id="jb-shortlist" hidden>
<div id="jb-shortlist-count" role="status"></div>
<div id="jb-shortlist-chips" class="jb-owner-chips" aria-label="นำชื่อออกจากชุดร่าง"></div>
<p id="jb-shortlist-hint"></p>
<div class="jb-owner-actions"><button id="jb-shortlist-next" type="button" disabled>เตรียม Presentation จากผู้ผ่านเข้ารอบ</button>
<button id="jb-presentation-open" type="button">Presentation / ผลการเลือก</button></div>
<p id="jb-shortlist-status" role="status"></p>
</div>
<details id="jb-reserves" hidden>
<summary>รายชื่อสำรอง · เฉพาะแท็บนี้ <span data-reserve-count></span></summary>
<small>จดชื่อคนที่ส่งไม่ทันไว้ดูเอง ลูกค้าจะไม่เห็นและไม่มีการแจ้งผล</small>
<form class="jb-owner-search"><label>ชื่อเล่นหรือชื่อที่ใช้รับงาน<input data-reserve-name autocomplete="off" maxlength="60" required placeholder="ไม่ใส่เบอร์โทรหรือบัญชีติดต่อ"></label>
<button type="submit">เพิ่มชื่อสำรอง</button></form>
<div class="jb-owner-chips" data-reserve-list aria-label="นำชื่อออกจากตัวสำรอง"></div>
<p role="status" data-reserve-status></p>
</details>
<section id="jb-curated-list" aria-label="Presentation ของงานนี้" hidden></section><script type="text/javascript">${ownerRequestScript}</script><script type="text/javascript">${applicantMatchingScript}</script>`;
}

// Keep browser source as text so bundler name-preservation helpers cannot enter it.
const ownerRequestScript = String.raw`(() => {
  const root = document.getElementById('jb-review'), panel = document.getElementById('jb-owner-request');
  if (!root || !panel) return;
  const q = selector => panel.querySelector(selector), endpoint = '/v1/admin/my-mmd/your-request';
  const states = new Map(), fields = ['spec', 'budget_thb', 'starts_at', 'area'];
  let current = null,shortlistJob=null,resume=null,volumeJob=null,volumeExisting=new Set();
  const shortQ=selector=>root.querySelector(selector);
const shortlistByJob=new Map(),candidateRef=/^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/;
const shortlistFor=id=>{if(!shortlistByJob.has(id)){let rows=[];try{const value=JSON.parse(sessionStorage.getItem('mmd-owner-job-shortlist:'+id)||'[]');if(Array.isArray(value))rows=value.filter(ref=>candidateRef.test(ref)).slice(0,12)}catch{}shortlistByJob.set(id,new Set(rows))}return shortlistByJob.get(id)};
function saveShortlist(id){
  try { sessionStorage.setItem('mmd-owner-job-shortlist:'+id,JSON.stringify([...shortlistFor(id)])); return true; }
  catch { return false; }
}
function shortlistEligible(job,a){return a.owner_screening?.excluded!==true&&job?.public?.world==='public'&&['job','recruitment'].includes(job.public.listing_kind)&&a.submission_status==='submitted'&&['candidate_pending_owner','owner_approved','bound_after_owner_review','new_candidate'].includes(a.workflow_status)&&a.application_kind!=='direct_contact'&&candidateRef.test(a.application_ref||'')&&!a.application_ref.startsWith('APP-CONTACT-')&&!(job.id==='JOB-20261214-4B0C9E512589'&&a.application_ref==='APP-20261214-B45593E69F93')&&a.applicant?.share_profile_consent===true&&a.uploads?.some(u=>Number.isInteger(u.slot)&&u.slot>=1&&u.slot<=8&&['image/jpeg','image/png','image/webp','image/heic','image/heif'].includes(u.content_type)&&/^[a-f0-9]{64}$/.test(u.sha256||''));}
  function removableName(container,name,action,remove) {
    const button=document.createElement('button');
    button.type='button';button.textContent=name+' ×';button.setAttribute('aria-label',action+' '+name);
    button.onclick=remove;container.append(button);
  }
  // Only display names in this tab, never applicant references or candidate payloads.
  const reserve=shortQ('#jb-reserves'), noteName=reserve.querySelector('[data-reserve-name]');
  const reserveKey=id=>'mmd-owner-job-reserves:'+id;
  const validName=name=>typeof name==='string' && name.length<=60 && /^[\p{L}\p{M}][\p{L}\p{M} '\u2019-]*$/u.test(name);
  function reserveNames(id) {
    try {
      const saved=JSON.parse(sessionStorage.getItem(reserveKey(id))||'[]');
      if(Array.isArray(saved))return saved.filter(validName);
    } catch {}
    return [];
  }
  function showReserves(id,names=reserveNames(id)) {
    if(!current||current.id!==id)return;
    const list=reserve.querySelector('[data-reserve-list]');
    list.replaceChildren();reserve.hidden=false;
    reserve.querySelector('[data-reserve-count]').textContent=names.length?'('+names.length+')':'';
    for(const name of names)removableName(list,name,'ลบชื่อสำรอง',()=>saveReserves(id,names.filter(n=>n!==name)));
  }
  function saveReserves(id,names) {
    if(!current||current.id!==id)return;
    const status=reserve.querySelector('[data-reserve-status]');
    try {
      sessionStorage.setItem(reserveKey(id),JSON.stringify(names));
      status.textContent='';noteName.value='';showReserves(id,names);
    } catch { status.textContent='บันทึกไม่ได้ กรุณาตรวจการตั้งค่าที่เก็บข้อมูลของเบราว์เซอร์'; }
  }
  reserve.querySelector('form').onsubmit=event=>{
    event.preventDefault();
    if(!current||shortlistJob?.id!==current.id)return;
    const name=noteName.value.trim().normalize('NFC').replace(/\s+/g,' '), names=reserveNames(current.id);
    const status=reserve.querySelector('[data-reserve-status]');
    if(!validName(name)){status.textContent='ใส่เฉพาะชื่อที่ใช้รับงาน ไม่ใส่เบอร์ ลิงก์ หรือบัญชีติดต่อ';return;}
    if(names.some(n=>n.toLowerCase()===name.toLowerCase())){status.textContent='มีชื่อนี้ในรายชื่อสำรองแล้ว';return;}
    saveReserves(current.id,[...names,name]);
  };
  const candidateButtons=new Map();
  function updateShortlist(job) {
    const set=shortlistFor(job.id),chips=shortQ('#jb-shortlist-chips');
    shortQ('#jb-shortlist').hidden=false;
    shortQ('#jb-shortlist-count').textContent=(volumeJob===job.id?'Revise 2 · เพิ่มใหม่ ':'ชุดร่าง · ผ่านเข้ารอบ ')+set.size+' / 12 คน';
    shortQ('#jb-shortlist-next').disabled=!set.size;
    shortQ('#jb-shortlist-next').textContent=volumeJob===job.id?'ตรวจรูป / เตรียม Presentation Vol. 2':'เตรียม Presentation จากผู้ผ่านเข้ารอบ';
    shortQ('#jb-shortlist-hint').textContent=(saveShortlist(job.id)?'จำรายชื่อเฉพาะแท็บนี้':'บันทึกรายชื่อไม่ได้ อย่าเพิ่งรีเฟรช')+' · การแก้ชุดร่างไม่เปลี่ยนลิงก์ของลูกค้า';
    chips.replaceChildren();
    for(const ref of set){
      const person=candidateButtons.get(ref);
      if(person)removableName(chips,person.name,'นำออกจากชุดร่าง',()=>person.button.click());
    }
    root.dispatchEvent?.(new CustomEvent('mmd-job-board-shortlist-changed'));
  }
  function addShortlistButton(el,job,a) {
    const set=shortlistFor(job.id),b=document.createElement('button'),ref=a.application_ref;
    b.type='button';b.dataset.jbShortlist=ref;
    const refresh=()=>{
      const checked=set.has(ref);
      b.textContent=checked?'✓ ผ่านเข้ารอบแล้ว · เอาออก':'ผ่านเข้ารอบ';
      b.setAttribute('aria-pressed',String(checked));
      b.style.borderColor=checked?'#c8aa66':'';
    };
    refresh();
    b.onclick=()=>{
      if(job.id!==current?.id||candidateButtons.get(ref)?.button!==b)return;
      if(set.has(ref))set.delete(ref);
      else {
        if(volumeJob===job.id&&volumeExisting.has(ref)){shortQ('#jb-shortlist-status').textContent='อยู่ใน Presentation เดิมแล้ว';return;}
        if(set.size>=12){shortQ('#jb-shortlist-status').textContent='เลือกได้สูงสุด 12 คนต่อ Presentation';return;}
        set.add(ref);
      }
      shortQ('#jb-shortlist-status').textContent=shortQ('#jb-curated-list').hidden?'':'รายชื่อในชุดร่างเปลี่ยนแล้ว กดเตรียม Presentation อีกครั้งเพื่อตรวจชุดใหม่';
      refresh();updateShortlist(job);
    };
    candidateButtons.set(ref,{name:a.applicant?.nickname||ref,button:b});
    el.append(b);
  }
function openShortlist(){return openPresentation(true)}
async function openPresentation(useShortlist){
    const state=current, job=shortlistJob;
    if(!state||!job||state.id!==job.id)return;
    resume=null;
    if(useShortlist&&!shortlistFor(job.id).size)return;
    panel.open=true;
    if(!state.loaded&&!state.contextBusy)await context(state);
    if(!active(state)||shortlistJob?.id!==state.id)return;
    if(!state.loaded||state.contextBusy||!state.binding||!bindingUrl(state.binding,state.id)){
      if(useShortlist&&state.loaded&&state.eligible&&!state.binding){resume=state;controls(state);}
      shortQ('#jb-shortlist-status').textContent=state.contextBusy?'กำลังตรวจลูกค้าของงานนี้ · ลองเปิด Presentation อีกครั้งเมื่อโหลดเสร็จ':resume?'ผูกลูกค้าแล้วระบบจะเปิดชุดร่างให้ตรวจต่อ':'ตรวจการผูกลูกค้าของงานนี้ก่อนเปิด Presentation';
      root.dispatchEvent?.(new CustomEvent('mmd-job-board-flow',{detail:{stage:'settings'}}));
      panel.scrollIntoView?.({block:'start',behavior:'smooth'});
      return;
    }
    const refs=useShortlist?[...shortlistFor(job.id)]:[];
    if(useShortlist&&!refs.length)return;
    const host=shortQ('#jb-curated-list');
    const section=document.createElement('section'), trigger=document.createElement('button'), output=document.createElement('div');
    section.dataset.record=state.binding.record_id;section.dataset.audience='public';section.dataset.sourceJob=job.id;
    // The saved brief describes this job's customer group, never an individual
    // participant. Keep this read-only label out of the shared brief and links.
    const group = job.public?.customer_gender;
    const label = typeof group === 'string' && new Map([
      ['male','ชาย'],['female','หญิง'],['couple','คู่'],['mixed','หลายเพศ']
    ]).get(group);
    if (job.public?.world === 'public' && label) {
      const info = document.createElement('p');
      info.dataset.jbCustomerGroup = '';
      info.textContent = 'เพศลูกค้าตามบรีฟงาน · ' + label;
      section.append(info);
    }
    if(useShortlist){
      section.dataset.matching='';section.dataset.jbRefs=JSON.stringify(refs);if(volumeJob===job.id)section.dataset.jbIntent='volume';section.dataset.curatedSource=JSON.stringify(savedTerms(state));
      trigger.dataset.start='';output.dataset.panel='';
    }else{section.dataset.curatedManage='';trigger.dataset.presentationManage='';output.dataset.curatedPanel=''}
    trigger.type='button';trigger.hidden=true;section.append(trigger,output);
    host.replaceChildren(section);host.hidden=false;shortQ('#jb-shortlist-status').textContent='';
    root.dispatchEvent?.(new CustomEvent('mmd-job-board-flow',{detail:{stage:'presentation'}}));trigger.click();host.scrollIntoView?.({block:'start',behavior:'smooth'});
  }

  const active = state => current?.id === state.id;
  const field = key => q('[data-owner-form]').elements.namedItem(key);
  const validRecord = value => /^rec[A-Za-z0-9]{14}$/.test(value || '');
  const validClient = row => validRecord(row?.client_id) && row.per_rename_authoritative === true &&
    row.identity_status === 'canonical_client_linked' && row.manual_public_only === false &&
    typeof row.per_rename === 'string' && !!row.per_rename.trim() && /^U[a-f0-9]{32}$/i.test(row.line_user_id || '');
  function bindingUrl(binding, id) {
    if (!validRecord(binding?.record_id) || !validRecord(binding.canonical_client_id) || binding.source_job_id !== id ||
        !/^req_[A-Za-z0-9_-]{12,80}$/.test(binding.request_id || '') || typeof binding.per_rename !== 'string') return null;
    try {
      if (typeof binding.url !== 'string' || !binding.url.startsWith('/internal/admin/my-mmd/your-request?')) return null;
      const url = new URL(binding.url, location.origin);
      if (url.origin !== location.origin || url.pathname !== '/internal/admin/my-mmd/your-request' || url.hash ||
          [...url.searchParams.keys()].length !== 1 || url.searchParams.get('q') !== binding.request_id) return null;
      return url.pathname + url.search;
    } catch { return null; }
  }
  function localStart(value) {
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value || '')) return null;
    const iso = value + '+07:00', ms = Date.parse(iso);
    return Number.isFinite(ms) && new Date(ms + 7 * 3600000).toISOString().slice(0, 16) === value ? iso : null;
  }
  // Dates without a year and ranges are intentionally left for the owner.
  function startFromJob(job) {
    const ascii=s=>String(s||'').trim().replace(/[๐-๙]/g,d=>String('๐๑๒๓๔๕๖๗๘๙'.indexOf(d)));
    const time=/^([01]?\d|2[0-3])[:.]([0-5]\d)(?:\s*น\.?)?$/.exec(ascii(job.time));
    if(!time)return '';
    const raw=ascii(job.date);
    let date=raw,weekday;
    if(!/^\d{4}-\d\d-\d\d$/.test(raw)){
      const m=/^(?:วัน)?(?:(อาทิตย์|จันทร์|อังคาร|พุธ|พฤหัสบดี|ศุกร์|เสาร์)\s*)?(\d{1,2})\s+([ก-๙.]+)\s+(\d{2}|\d{4})$/.exec(raw);
      if(!m)return '';
      weekday=m[1];
      const months=['มค','มกราคม','กพ','กุมภาพันธ์','มีค','มีนาคม','เมย','เมษายน','พค','พฤษภาคม','มิย','มิถุนายน',
        'กค','กรกฎาคม','สค','สิงหาคม','กย','กันยายน','ตค','ตุลาคม','พย','พฤศจิกายน','ธค','ธันวาคม'];
      const month=1+Math.floor(months.indexOf(m[3].replace(/\./g,''))/2);
      const y=Number(m[4]), year=m[4].length===2?(y>=50?y+1957:y+2000):y>=2500?y-543:y;
      if(!month||year<2000||year>2199)return '';
      date=year+'-'+String(month).padStart(2,'0')+'-'+m[2].padStart(2,'0');
    }
    const value=date+'T'+time[1].padStart(2,'0')+':'+time[2];
    if(!localStart(value))return '';
    if(weekday&&['อาทิตย์','จันทร์','อังคาร','พุธ','พฤหัสบดี','ศุกร์','เสาร์'][new Date(date+'T00:00:00Z').getUTCDay()]!==weekday)return '';
    return value;
  }
  const validBudget=value=>Number.isSafeInteger(value)&&value>0&&value<=10000000;
  function quote(source,total) {
    const count=source?.model_count, rate=source?.rate_thb;
    return Number.isInteger(count)&&count>=1&&count<=5&&validBudget(rate)&&validBudget(total)&&count*rate===total
      ? {model_count:count,rate_thb:rate} : null;
  }
  function savedTerms(state) {
    const source=state.binding?.curated_source||{};
    const {spec,budget,start,area}=source;
    return {spec,budget,start,area,...(quote(source,budget)||quote(state.quote,budget))};
  }
  function fromBrief(state,data) {
    const defaults=data.defaults||{}, job=state.seenUpdatedAt===data.job.updated_at?state.public:{};
    const text=(field,limit)=>typeof field==='string'&&field.trim().length<=limit?field.trim():'';
    const explicit=text(defaults.starts_at,30).replace(/\+07:00$/,'');
    // The applicant's payout and customer headcount cannot determine the selling price.
    state.quote=quote(defaults,defaults.budget_thb);
    state.values={
      spec:text(defaults.spec,600)||text(job.required_appearance_profile,600)||text(data.job.title,160)||text(job.title,160),
      area:text(defaults.area,120)||text(job.area,120),
      budget_thb:validBudget(defaults.budget_thb)?String(defaults.budget_thb):'',
      starts_at:localStart(explicit)?explicit:startFromJob(job)
    };
    state.termsOpen=!state.values.spec||!state.values.area||!state.values.starts_at;
    state.initialized=true;
  }
  function termsSummary(values,price) {
    const amount=Number(values.budget_thb), start=values.starts_at;
    const when=localStart(start)?new Date(localStart(start)).toLocaleString('th-TH',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Bangkok'} )+' น.':'ระบุวันและเวลา';
    const total=validBudget(amount)?(quote(price,amount)?price.rate_thb.toLocaleString('th-TH')+' × '+price.model_count+' คน = ':'งบรวม ')+amount.toLocaleString('th-TH')+' บาท':'';
    return [values.spec||'ระบุสเปก',when+' · '+(values.area||'ระบุพื้นที่'),total].filter(Boolean).join('\n');
  }
  function complete(state) {
    const value = state.values, budget = Number(value.budget_thb);
    return !!state.selected && !!value.spec.trim() && value.spec.trim().length <= 600 &&
      validBudget(budget) && !!localStart(value.starts_at) &&
      !!value.area.trim() && value.area.trim().length <= 120;
  }
  function controls(state) {
    if (!active(state)) return;
    const locked = state.busy || state.contextBusy || !!state.pending;
    q('[data-owner-summary]').textContent=termsSummary(state.values,state.quote);
    q('[data-terms] summary').textContent=state.values.spec.trim()&&state.values.area.trim()&&localStart(state.values.starts_at)
      ? 'แก้ไขบรีฟสำหรับลูกค้า' : 'เติมรายละเอียดที่ยังขาด';
    q('[data-search-controls]').disabled = locked || state.searchBusy;
    q('[data-request-controls]').disabled = locked;
    q('[data-owner-confirmed]').checked = state.confirmed;
    q('[data-owner-save]').disabled = state.busy || state.contextBusy || (!state.pending && (!state.confirmed || !complete(state)));
    q('[data-owner-save]').textContent = state.busy ? 'กำลังบันทึก…' : state.pending ? 'ตรวจผลและบันทึกอีกครั้ง' : resume===state && shortlistFor(state.id).size ? 'ผูกลูกค้าและตรวจชุดร่าง' : 'ผูกลูกค้าและบันทึกคำขอ';
    q('[data-context-retry]').disabled = state.busy || state.contextBusy;
    q('[data-owner-status]').textContent = state.status;
    q('[data-search-status]').textContent = state.searchStatus;
    q('[data-selected-client]').textContent = state.selected ? 'ลูกค้าที่เลือก: ' + state.selected.per_rename + '\nClient: ' + (state.selected.canonical_name || state.selected.client_id) : '';
  }
  function render(state) {
    if (!active(state)) return;
    q('[data-create]').hidden = !state.loaded || !state.eligible || !!state.binding;
    q('[data-bound]').hidden = !state.binding;
    q('[data-context-retry]').hidden = !state.refresh;
    const link = q('[data-bound-link]'); link.disabled=true; delete link.dataset.record;
    q('[data-client-summary]').textContent=state.binding?' · '+state.binding.per_rename:'';
    q('[data-terms]').open=!!state.termsOpen;
    if (state.binding) {
      const terms=savedTerms(state);
      q('[data-bound-terms]').textContent=terms.spec?termsSummary({spec:terms.spec,budget_thb:terms.budget,area:terms.area,starts_at:terms.start?.slice(0,16)},terms):'';
      q('[data-bound-name]').textContent = 'ผูกไว้กับ ' + state.binding.per_rename;
      link.disabled=!bindingUrl(state.binding,state.id); link.dataset.record=state.binding.record_id;
    }
    q('[name=client_query]').value = state.query;
    for (const key of fields) field(key).value = state.values[key];
    const results = q('[data-client-results]'); results.replaceChildren();
    for (const [index, row] of state.results.entries()) {
      const label = document.createElement('label'); label.className = 'jb-owner-choice';
      const radio = document.createElement('input'); radio.type = 'radio'; radio.name = 'jb-owner-client'; radio.value = String(index);
      radio.checked = state.selected === row;
      const description = document.createElement('span'), name = document.createElement('strong'), client = document.createElement('small');
      name.textContent = row.per_rename; client.textContent = 'Client: ' + (row.canonical_name || row.client_id) + ' · ' + row.client_id;
      description.append(name, client); label.append(radio, description); results.append(label);
      radio.onchange = () => { if (!active(state) || state.pending || state.busy) return; state.selected = row; state.confirmed = false; controls(state); };
    }
    controls(state);
  }
  async function context(state) {
    if (state.contextBusy || state.busy) return;
    state.contextBusy = true; state.status = 'กำลังตรวจรายละเอียดงาน…'; state.refresh = false; render(state);
    try {
      const response = await fetch(endpoint + '?owner_job=' + encodeURIComponent(state.id), { credentials: 'same-origin', cache: 'no-store', redirect: 'error' });
      const data = await response.json();
      if (!response.ok || data.ok !== true || data.job?.id !== state.id || !data.job.updated_at ||
          (data.binding && !bindingUrl(data.binding, state.id))) throw Error('context_unavailable');
      state.loaded = true; state.eligible = data.job.eligible === true; state.expectedUpdatedAt = data.job.updated_at;
      state.binding = data.binding || null;
      if (state.binding) { state.pending = null; state.status = 'ผูกลูกค้าแล้ว · จัดการ Presentation ของงานนี้ได้ที่นี่'; }
      else state.status = state.pending ? 'ข้อมูลเดิมยังอยู่ · กดตรวจผลและบันทึกอีกครั้ง' : state.eligible ? '' : 'งานนี้ยังไม่พร้อมเตรียมคัดสรร';
      if (!state.initialized && !state.binding && !state.pending) fromBrief(state,data);
    } catch {
      state.refresh = true; state.status = 'ยังตรวจรายละเอียดงานไม่ได้ · ลองโหลดอีกครั้ง';
    } finally { state.contextBusy = false; render(state); }
  }
  function show(job) {
    const supported = job?.id && job.public?.world === 'public' && ['job', 'recruitment'].includes(job.public.listing_kind);
    panel.hidden = !supported;
    if(current?.id!==job?.id||!supported){const host=shortQ('#jb-curated-list');host.hidden=true;host.replaceChildren();}
    current = null;
    if (!supported) return;
    let state = states.get(job.id);
    if (!state) {
      state = { id: job.id, public: job.public, seenUpdatedAt: job.updated_at, loaded: false, initialized: false, eligible: false, contextBusy: false,
        values: { spec: '', budget_thb: '', starts_at: '', area: '' }, query: '', results: [], selected: null,
        confirmed: false, busy: false, pending: null, searchBusy: false, searchSequence: 0, searchStatus: '', status: '', refresh: false, binding: null };
      states.set(job.id, state);
    } else if (state.seenUpdatedAt !== job.updated_at && !state.pending && !state.busy) {
      state.loaded = false; state.confirmed = false; state.seenUpdatedAt = job.updated_at;
      state.public=job.public;state.initialized=false;state.quote=null;
    }
    current = state; render(state);
    if (panel.open && !state.loaded) context(state);
  }
  q('[data-terms]').ontoggle=event=>{if(current)current.termsOpen=event.target.open;};
  panel.addEventListener('toggle', () => { if (panel.open && current && !current.loaded) context(current); });
  root.addEventListener('mmd-job-board-selected', event => {
    const job=event.detail?.job;
    if(!job||shortlistJob?.id!==job.id){
      shortlistJob=null;resume=null;volumeJob=null;volumeExisting=new Set();candidateButtons.clear();
      shortQ('#jb-shortlist').hidden=true;shortQ('#jb-shortlist-status').textContent='';
      shortQ('#jb-shortlist-chips').replaceChildren();
      reserve.hidden=true;reserve.open=false;noteName.value='';
      reserve.querySelector('[data-reserve-list]').replaceChildren();
      reserve.querySelector('[data-reserve-status]').textContent='';
    }
    show(job);
  });
  root.addEventListener('mmd-job-board-candidates-ready',event=>{
    const {job,cards}=event.detail||{};
    if(!current||current.id!==job?.id||!Array.isArray(cards))return;
    shortlistJob=job;
    const approved=cards.filter(card=>shortlistEligible(job,card.application));
    const valid=new Set(approved.map(card=>card.application.application_ref)),chosen=shortlistFor(job.id);
    for(const ref of chosen)if(!valid.has(ref))chosen.delete(ref);
    candidateButtons.clear();
    for(const card of approved)addShortlistButton(card.element,job,card.application);
    updateShortlist(job);showReserves(job.id);
  });
  function syncVolumeDraft(refs){
    volumeExisting=new Set(refs||[]);
    const set=shortlistFor(shortlistJob.id);
    // Keep published models out of the local draft, including after an append.
    for(const ref of [...set])if(volumeExisting.has(ref))candidateButtons.get(ref)?.button.click();
    updateShortlist(shortlistJob);
  }
  root.addEventListener('mmd-job-board-presentation-state',event=>{
    if(!volumeJob||event.detail?.job!==volumeJob||shortlistJob?.id!==volumeJob)return;
    if(!event.detail.context)volumeJob=null;
    syncVolumeDraft(event.detail.refs);
  });
  root.addEventListener('mmd-job-board-volume-review',event=>{
    if(event.detail?.job!==shortlistJob?.id)return;
    volumeJob=shortlistJob.id;
    syncVolumeDraft(event.detail.refs);
  });
  shortQ('#jb-shortlist-next').onclick=openShortlist;
  shortQ('#jb-presentation-open').onclick=()=>openPresentation(false);
  q('[data-bound-link]').onclick=()=>openPresentation(false);
  q('[data-context-retry]').onclick = () => current && context(current);
  q('[name=client_query]').oninput = event => {
    if (!current || current.pending || current.busy) return;
    current.query = event.target.value; current.selected = null; current.results = []; current.confirmed = false;
    current.searchSequence++; current.searchStatus = ''; q('[data-client-results]').replaceChildren(); controls(current);
  };
  q('[data-client-search]').onsubmit = async event => {
    event.preventDefault(); const state = current;
    if (!state || state.busy || state.pending || state.searchBusy) return;
    const query = q('[name=client_query]').value.trim();
    if (!query) { state.searchStatus = 'ใส่ชื่อ Per Rename ก่อนค้นหา'; controls(state); return; }
    state.query = query; state.selected = null; state.confirmed = false; state.results = []; state.searchBusy = true;
    const sequence = ++state.searchSequence;
    state.searchStatus = 'กำลังค้นหาลูกค้า…'; render(state);
    try {
      const response = await fetch('/v1/admin/clients/lineage-lookup', { method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
        headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ query, canonical_only: true, allow_manual_fallback: false }) });
      const data = await response.json();
      if (!response.ok || data.ok !== true || !Array.isArray(data.records) || data.manual_fallback === true || data.per_rename_alias_ambiguous === true) throw Error('search_unavailable');
      if (sequence !== state.searchSequence) return;
      state.results = data.records.filter(validClient);
      state.searchStatus = state.results.length ? 'เลือกชื่อลูกค้าที่ตรงกับงานนี้' : 'ยังไม่พบชื่อ Per Rename ที่ยืนยันกับ Client · ลองระบุชื่อให้ครบ';
    } catch { if (sequence === state.searchSequence) state.searchStatus = 'ยังยืนยันชื่อลูกค้าไม่ได้ · ลองค้นหาอีกครั้ง'; }
    finally { state.searchBusy = false; render(state); }
  };
  for (const key of fields) field(key).oninput = event => {
    if (!current || current.pending || current.busy) return;
    current.values[key] = event.target.value; current.confirmed = false; controls(current);
  };
  q('[data-owner-confirmed]').onchange = event => { if (current && !current.pending && !current.busy) { current.confirmed = event.target.checked; controls(current); } };
  q('[data-owner-form]').onsubmit = async event => {
    event.preventDefault(); const state = current;
    if (!state || state.busy || state.contextBusy || !state.loaded || !state.eligible || state.binding) return;
    if (!state.pending) {
      if (!state.confirmed || !complete(state)) { state.status = 'เลือกลูกค้าและกรอกรายละเอียดให้ครบ แล้วตรวจยืนยันก่อนบันทึก'; controls(state); return; }
      state.pending = JSON.stringify({ action: 'create_owner_job_request', job_id: state.id, expected_job_updated_at: state.expectedUpdatedAt,
        canonical_client_id: state.selected.client_id, per_rename: state.selected.per_rename, line_user_id: state.selected.line_user_id, confirmed: true,
        brief: { spec: state.values.spec.trim(), budget_thb: Number(state.values.budget_thb), starts_at: localStart(state.values.starts_at), area: state.values.area.trim() } });
    }
    state.busy = true; state.status = 'กำลังบันทึกคำขอ…'; controls(state);
    try {
      const response = await fetch(endpoint, { method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
        headers: { 'content-type': 'application/json', accept: 'application/json' }, body: state.pending });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.ok !== true) {
        const error = new Error(data.error || 'unconfirmed'); error.certain = response.status >= 400 && response.status < 500; throw error;
      }
      const sent = JSON.parse(state.pending);
      if (!bindingUrl(data.binding, state.id) || data.binding.canonical_client_id !== sent.canonical_client_id) throw Error('unconfirmed');
      state.binding = data.binding; state.pending = null; state.refresh = false; state.status = 'ผูกลูกค้าแล้ว · จัดการ Presentation ของงานนี้ได้ที่นี่';
    } catch (error) {
      if (error.certain) {
        state.pending = null; state.confirmed = false; state.refresh = true;
        if(error.message==='OWNER_JOB_CHANGED'){state.initialized=false;state.quote=null;}
        const messages = { OWNER_JOB_CLIENT_CONFLICT: 'งานนี้ผูกกับลูกค้าอีกคนแล้ว · โหลดรายละเอียดเพื่อตรวจสอบ',
          OWNER_JOB_REQUEST_CONFLICT: 'งานนี้มีคำขอที่รายละเอียดต่างกัน · โหลดรายละเอียดเพื่อตรวจสอบ',
          OWNER_JOB_CHANGED: 'รายละเอียดงานมีการเปลี่ยน · โหลดอีกครั้งแล้วตรวจยืนยัน',
          OWNER_JOB_CLIENT_UNVERIFIED: 'ยังยืนยันชื่อลูกค้าที่เลือกไม่ได้ · ค้นหาและเลือกลูกค้าอีกครั้ง' };
        state.status = messages[error.message] || 'ยังบันทึกไม่ได้ · ตรวจลูกค้าและรายละเอียดงานอีกครั้ง';
      } else { state.refresh = true; state.status = 'ยังยืนยันการบันทึกไม่ได้ · ข้อมูลเดิมยังอยู่ กดตรวจผลและบันทึกอีกครั้ง'; }
    } finally { state.busy = false; render(state); }
    if(state.binding&&resume===state&&current===state&&shortlistJob?.id===state.id)await openShortlist();
  };
})();`;
