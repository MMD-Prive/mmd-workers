// Attached to the existing authenticated Job Board; the same Curated Selection record is managed in this job.
import { applicantMatchingScript } from './applicant-matching-page.js';
export function jobBoardOwnerRequest() {
  return `<details id="jb-owner-request" class="jb-extra" hidden>
<style>
#jb-curated-list{scroll-margin-top:128px}#jb-owner-request{margin:18px 0;border-top:1px solid #65522f;padding-top:10px;overflow-wrap:anywhere}#jb-owner-request summary{cursor:pointer;min-height:44px;padding:10px 0;font-weight:650}#jb-owner-request p{margin:10px 0}#jb-owner-request fieldset{border:0;padding:0;margin:0;min-width:0}#jb-owner-request .jb-owner-fields{display:grid;grid-template-columns:1fr;gap:0 12px}#jb-owner-request label{font-size:14px;min-width:0}#jb-owner-request input,#jb-owner-request textarea{box-sizing:border-box;width:100%;max-width:100%;min-height:44px;font:inherit;font-size:16px;color:inherit;background:#191919;padding:10px;border:1px solid #65522f;border-radius:8px}#jb-owner-request textarea{min-height:88px;resize:vertical}#jb-owner-request button,#jb-owner-request a{min-height:44px}#jb-owner-request button:disabled{opacity:.5}#jb-owner-request :is(button,input,textarea,a,summary):focus-visible{outline:2px solid #e0bd72;outline-offset:3px}#jb-owner-request .jb-owner-choice,#jb-owner-request .jb-owner-confirm{display:flex;gap:10px;align-items:flex-start}#jb-owner-request input:is([type=radio],[type=checkbox]){width:22px;min-width:22px;height:22px;min-height:22px;accent-color:#d8b779}#jb-owner-request .jb-owner-choice{padding:10px;border:1px solid #65522f;border-radius:8px}#jb-owner-request .jb-owner-choice span{min-width:0}#jb-owner-request small{display:block;color:#d0c5b2;margin-top:4px}#jb-owner-request [data-selected-client]{white-space:pre-wrap}#jb-owner-request [data-bound-link]{display:inline-flex;align-items:center}#jb-owner-request[hidden],#jb-owner-request [hidden]{display:none!important}@media(min-width:600px){#jb-owner-request .jb-owner-fields{grid-template-columns:repeat(2,minmax(0,1fr))}#jb-owner-request .wide{grid-column:1/-1}}
</style>
<summary>ผูกลูกค้า / เตรียมลิงก์คัดสรร</summary>
<p>เลือกลูกค้าและยืนยันรายละเอียดงานก่อนเปิดหน้าคัดสรร</p>
<p data-owner-status role="status" aria-live="polite"></p>
<button data-context-retry type="button" hidden>โหลดรายละเอียดอีกครั้ง</button>
<div data-bound hidden><p data-bound-name></p><button type="button" data-bound-link disabled>เปิด Presentation / ผลการเลือก</button></div>
<div data-create hidden>
<form data-client-search><fieldset data-search-controls>
<label>ค้นชื่อลูกค้า (Per Rename)<input name="client_query" maxlength="160" autocomplete="off" required></label>
<button type="submit">ค้นหาลูกค้า</button>
<p data-search-status role="status" aria-live="polite"></p><div data-client-results></div>
</fieldset></form>
<p data-selected-client></p>
<form data-owner-form><fieldset data-request-controls><div class="jb-owner-fields">
<label class="wide">โจทย์ / สเปกที่ต้องการ<textarea name="spec" maxlength="600" required></textarea></label>
<label>งบรวมของลูกค้า (บาท)<input name="budget_thb" type="number" inputmode="numeric" min="1" max="10000000" step="1" required></label>
<label>วันและเวลาเริ่มงาน · เวลาไทย<input name="starts_at" type="datetime-local" step="60" required><small>Asia/Bangkok</small></label>
<label class="wide">ย่าน / พื้นที่งาน<input name="area" maxlength="120" required></label>
</div><label class="jb-owner-confirm"><input data-owner-confirmed type="checkbox">ตรวจชื่อลูกค้า โจทย์ งบรวม วันเวลา และพื้นที่งานครบแล้ว</label></fieldset>
<button data-owner-save type="submit" disabled>ผูกลูกค้าและบันทึกคำขอ</button>
</form></div></details><div id="jb-shortlist" hidden style="position:sticky;top:0;z-index:2;background:#191919;padding:12px;border:1px solid #65522f;border-radius:10px"><p id="jb-shortlist-count" role="status"></p><button id="jb-presentation-open" type="button">Presentation / ผลการเลือก</button> <button id="jb-shortlist-next" type="button" disabled>เตรียม Presentation จากผู้ผ่านเข้ารอบ</button><p id="jb-shortlist-status" role="status"></p></div><section id="jb-curated-list" aria-label="Presentation ของงานนี้" hidden></section><script type="text/javascript">${ownerRequestScript}</script><script type="text/javascript">${applicantMatchingScript}</script>`;
}

// Keep browser source as text so bundler name-preservation helpers cannot enter it.
const ownerRequestScript = String.raw`(() => {
  const root = document.getElementById('jb-review'), panel = document.getElementById('jb-owner-request');
  if (!root || !panel) return;
  const q = selector => panel.querySelector(selector), endpoint = '/v1/admin/my-mmd/your-request';
  const states = new Map(), fields = ['spec', 'budget_thb', 'starts_at', 'area'];
  let current = null,shortlistJob=null;
  const shortQ=selector=>root.querySelector(selector);
const shortlistByJob=new Map(),candidateRef=/^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/;
const shortlistFor=id=>{if(!shortlistByJob.has(id)){let rows=[];try{const value=JSON.parse(sessionStorage.getItem('mmd-owner-job-shortlist:'+id)||'[]');if(Array.isArray(value))rows=value.filter(ref=>candidateRef.test(ref)).slice(0,12)}catch{}shortlistByJob.set(id,new Set(rows))}return shortlistByJob.get(id)};
function saveShortlist(id){try{sessionStorage.setItem('mmd-owner-job-shortlist:'+id,JSON.stringify([...shortlistFor(id)]))}catch{}}
function shortlistEligible(job,a){return a.owner_screening?.excluded!==true&&job?.public?.world==='public'&&['job','recruitment'].includes(job.public.listing_kind)&&a.submission_status==='submitted'&&['candidate_pending_owner','owner_approved','bound_after_owner_review','new_candidate'].includes(a.workflow_status)&&a.application_kind!=='direct_contact'&&candidateRef.test(a.application_ref||'')&&!a.application_ref.startsWith('APP-CONTACT-')&&!(job.id==='JOB-20261214-4B0C9E512589'&&a.application_ref==='APP-20261214-B45593E69F93')&&a.applicant?.share_profile_consent===true&&a.uploads?.some(u=>Number.isInteger(u.slot)&&u.slot>=1&&u.slot<=8&&['image/jpeg','image/png','image/webp'].includes(u.content_type)&&/^[a-f0-9]{64}$/.test(u.sha256||''));}
function updateShortlist(job){const set=shortlistFor(job.id);shortQ('#jb-shortlist').hidden=false;shortQ('#jb-shortlist-count').textContent='ผ่านเข้ารอบ '+set.size+' / 12 คน · เปิดชุดเดิมหรือเตรียมจากคนที่เลือกได้';shortQ('#jb-shortlist-next').disabled=!set.size;}
function addShortlistButton(el,job,a){if(!shortlistEligible(job,a))return;const set=shortlistFor(job.id),b=document.createElement('button');b.type='button';b.dataset.jbShortlist=a.application_ref;const refresh=()=>{const checked=set.has(a.application_ref);b.textContent=checked?'✓ ผ่านเข้ารอบแล้ว · เอาออก':'ผ่านเข้ารอบ';b.setAttribute('aria-pressed',String(checked));b.style.borderColor=checked?'#c8aa66':''};refresh();b.onclick=()=>{if(set.has(a.application_ref))set.delete(a.application_ref);else{if(set.size>=12){shortQ('#jb-shortlist-status').textContent='เลือกได้สูงสุด 12 คนต่อ Presentation';return}set.add(a.application_ref)}saveShortlist(job.id);shortQ('#jb-shortlist-status').textContent='';refresh();updateShortlist(job)};el.append(b);}
function openShortlist(){return openPresentation(true)}
async function openPresentation(useShortlist){
    const state=current, job=shortlistJob;
    if(!state||!job||state.id!==job.id)return;
    const refs=useShortlist?[...shortlistFor(job.id)]:[];
    if(useShortlist&&!refs.length)return;
    panel.open=true;
    if(!state.loaded&&!state.contextBusy)await context(state);
    if(!active(state)||shortlistJob?.id!==state.id)return;
    if(!state.loaded||state.contextBusy||!state.binding||!bindingUrl(state.binding,state.id)){
      shortQ('#jb-shortlist-status').textContent=state.contextBusy?'กำลังตรวจลูกค้าของงานนี้ · ลองเปิด Presentation อีกครั้งเมื่อโหลดเสร็จ':'ผูกลูกค้าของงานนี้ก่อน แล้วกดเปิด Presentation อีกครั้ง';
      return;
    }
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
      section.dataset.matching='';section.dataset.jbRefs=JSON.stringify(refs);section.dataset.curatedSource=JSON.stringify(state.binding.curated_source||{});
      trigger.dataset.start='';output.dataset.panel='';
    }else{section.dataset.curatedManage='';trigger.dataset.presentationManage='';output.dataset.curatedPanel=''}
    trigger.type='button';trigger.hidden=true;section.append(trigger,output);
    host.replaceChildren(section);host.hidden=false;shortQ('#jb-shortlist-status').textContent='';
    trigger.click();host.scrollIntoView?.({block:'start',behavior:'smooth'});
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
  function complete(state) {
    const value = state.values, budget = Number(value.budget_thb);
    return !!state.selected && !!value.spec.trim() && value.spec.trim().length <= 600 &&
      Number.isSafeInteger(budget) && budget > 0 && budget <= 10000000 && !!localStart(value.starts_at) &&
      !!value.area.trim() && value.area.trim().length <= 120;
  }
  function controls(state) {
    if (!active(state)) return;
    const locked = state.busy || state.contextBusy || !!state.pending;
    q('[data-search-controls]').disabled = locked || state.searchBusy;
    q('[data-request-controls]').disabled = locked;
    q('[data-owner-confirmed]').checked = state.confirmed;
    q('[data-owner-save]').disabled = state.busy || state.contextBusy || (!state.pending && (!state.confirmed || !complete(state)));
    q('[data-owner-save]').textContent = state.busy ? 'กำลังบันทึก…' : state.pending ? 'ตรวจผลและบันทึกอีกครั้ง' : 'ผูกลูกค้าและบันทึกคำขอ';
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
    if (state.binding) {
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
      if (!state.initialized) {
        state.values = { spec: typeof data.defaults?.spec === 'string' ? data.defaults.spec : '', area: typeof data.defaults?.area === 'string' ? data.defaults.area : '', budget_thb: '', starts_at: '' };
        state.initialized = true;
      }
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
      state = { id: job.id, seenUpdatedAt: job.updated_at, loaded: false, initialized: false, eligible: false, contextBusy: false,
        values: { spec: '', budget_thb: '', starts_at: '', area: '' }, query: '', results: [], selected: null,
        confirmed: false, busy: false, pending: null, searchBusy: false, searchSequence: 0, searchStatus: '', status: '', refresh: false, binding: null };
      states.set(job.id, state);
    } else if (state.seenUpdatedAt !== job.updated_at && !state.pending && !state.busy) {
      state.loaded = false; state.confirmed = false; state.seenUpdatedAt = job.updated_at;
    }
    current = state; render(state);
    if (panel.open && !state.loaded) context(state);
  }
  panel.addEventListener('toggle', () => { if (panel.open && current && !current.loaded) context(current); });
  root.addEventListener('mmd-job-board-selected', event => {show(event.detail?.job);if(!event.detail?.job||shortlistJob?.id!==event.detail.job.id){shortlistJob=null;shortQ('#jb-shortlist').hidden=true;shortQ('#jb-shortlist-status').textContent='';}});
  root.addEventListener('mmd-job-board-candidates-ready',event=>{const {job,cards}=event.detail||{};if(!current||current.id!==job?.id||!Array.isArray(cards))return;shortlistJob=job;const approved=cards.filter(card=>shortlistEligible(job,card.application));const valid=new Set(approved.map(card=>card.application.application_ref));const chosen=shortlistFor(job.id);for(const ref of chosen)if(!valid.has(ref))chosen.delete(ref);saveShortlist(job.id);for(const card of approved)addShortlistButton(card.element,job,card.application);updateShortlist(job);});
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
        const messages = { OWNER_JOB_CLIENT_CONFLICT: 'งานนี้ผูกกับลูกค้าอีกคนแล้ว · โหลดรายละเอียดเพื่อตรวจสอบ',
          OWNER_JOB_REQUEST_CONFLICT: 'งานนี้มีคำขอที่รายละเอียดต่างกัน · โหลดรายละเอียดเพื่อตรวจสอบ',
          OWNER_JOB_CHANGED: 'รายละเอียดงานมีการเปลี่ยน · โหลดอีกครั้งแล้วตรวจยืนยัน',
          OWNER_JOB_CLIENT_UNVERIFIED: 'ยังยืนยันชื่อลูกค้าที่เลือกไม่ได้ · ค้นหาและเลือกลูกค้าอีกครั้ง' };
        state.status = messages[error.message] || 'ยังบันทึกไม่ได้ · ตรวจลูกค้าและรายละเอียดงานอีกครั้ง';
      } else { state.refresh = true; state.status = 'ยังยืนยันการบันทึกไม่ได้ · ข้อมูลเดิมยังอยู่ กดตรวจผลและบันทึกอีกครั้ง'; }
    } finally { state.busy = false; render(state); }
  };
})();`;
