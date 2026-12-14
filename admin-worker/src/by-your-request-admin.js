import { sourcingBrief, readApplicantMatches } from './applicant-matching.js';
import { applicantMatchingScript } from './applicant-matching-page.js';

const API = 'https://api.airtable.com/v0';
const PAGE = '/internal/admin/my-mmd/your-request';
const API_PATH = '/v1/admin/my-mmd/your-request';
const EVIDENCE_PATH = '/v1/admin/my-mmd/your-request/evidence';
const SOURCE = 'my_mmd_liff';
const INTENT = 'your_request';
const TABLE_DEFAULT = 'MMD — Console Inbox';
const STATES = new Set(['received', 'searching', 'needs_more_info', 'reviewing', 'closed']);
const IDENTITY_STATES = new Set(['confirmed', 'unverified', 'unknown']);

export function isByYourRequestAdminPage(path, method = 'GET') { return path === PAGE && ['GET', 'HEAD'].includes(String(method).toUpperCase()); }
export function isByYourRequestAdminApi(path, method = 'GET') { const m = String(method).toUpperCase(); return path === API_PATH && ['GET', 'POST'].includes(m) || path === EVIDENCE_PATH && m === 'POST'; }

export async function handleByYourRequestAdmin(request, env, actor) {
  if (!actor?.id) return new Response(JSON.stringify({ ok: false, error: 'UNAUTHORIZED' }), { status: 401, headers: { 'content-type': 'application/json' } });
  if (request.method === 'POST' && !sameOriginJson(request)) return json({ ok: false, error: 'CSRF_ORIGIN_REQUIRED' }, 403);
  const path = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
  if (path === PAGE) return renderPage(request);
  if (path === EVIDENCE_PATH) return proxyEvidence(request, env);
  // Exact customer-request authority for the authenticated presentation generator.
  if (request.method === 'GET' && new URL(request.url).searchParams.has('presentation_record')) {
    if (actor.role !== 'owner') return json({ok:false,error:'OWNER_REQUIRED'},403);
    const id = new URL(request.url).searchParams.get('presentation_record');
    if (!/^rec[A-Za-z0-9]{14}$/.test(id)) return json({ok:false,error:'INVALID_REQUEST'},400);
    try {
      const item = recordToItem(await airtableGet(env,id));
      if (!item || item.record_id !== id || !item.sourcing || !/^rec[A-Za-z0-9]{14}$/.test(item.canonical_client_id||'') || !/^req_[A-Za-z0-9_-]{12,80}$/.test(item.request_id||'')) return json({ok:false,error:'SOURCING_REQUEST_UNAVAILABLE'},409);
      return json({ok:true,request:{record_id:id,request_id:item.request_id,canonical_client_id:item.canonical_client_id,audience:item.audience}});
    } catch(error) { return json({ok:false,error:error.code||'REQUEST_QUEUE_UNAVAILABLE'},error.status||503); }
  }
  if (request.method === 'GET' && new URL(request.url).searchParams.has('match_record')) {
    if (!['owner', 'admin'].includes(actor.role)) return json({ ok: false, error: 'UNAUTHORIZED' }, 403);
    const id = new URL(request.url).searchParams.get('match_record');
    if (!/^rec[A-Za-z0-9]{14}$/.test(id)) return json({ ok: false, error: 'INVALID_REQUEST' }, 400);
    try {
      const item = recordToItem(await airtableGet(env, id));
      if (!item?.sourcing) return json({ ok: false, error: 'SOURCING_REQUEST_UNAVAILABLE' }, 409);
      return await readApplicantMatches(request, env, actor, item);
    } catch (error) { return json({ ok: false, error: error.code || 'REQUEST_QUEUE_UNAVAILABLE' }, error.status || 503); }
  }
  if (request.method === 'GET') return listRequests(request, env);
  if (request.method === 'POST') { const probe = await request.clone().json().catch(() => null); if (probe?.action === 'reconcile') return reconcileMutation(request, env, probe); if (probe?.action === 'inspect') { const result = await mutationLease(env, probe.record_id, '', 'inspect'); return result.ok ? json({ ok: true, lease: result.lease || null }) : json({ ok: false, error: result.error }, result.status || 503); } }
  return mutateRequest(request, env, actor);
}

async function reconcileMutation(request, env, body) {
  if (!clean(body.record_id, 40) || !clean(body.operation_id, 100)) return json({ ok: false, error: 'INVALID_REQUEST' }, 400);
  const record = await airtableGet(env, body.record_id).catch(() => null); const payload = parse(record?.fields?.payload_json);
  if (!record?.id || payload.schema !== 'mmd_customer_request_v1' || payload.request_id !== body.request_id || payload.last_mutation_id !== body.operation_id || !body.mutation_fingerprint || payload.mutation_fingerprint !== body.mutation_fingerprint || await fingerprintPayload(payload) !== body.mutation_fingerprint) return json({ ok: false, error: 'READBACK_NOT_VERIFIED' }, 409);
  const result = await mutationLease(env, body.record_id, body.operation_id, 'reconcile', 'reconciled', true, body.mutation_fingerprint); return result.ok ? json({ ok: true, reconciled: true }) : json({ ok: false, error: result.error }, result.status || 409);
}

async function listRequests(request, env) {
  const url = new URL(request.url); const q = clean(url.searchParams.get('q'), 160).toLowerCase(); const status = clean(url.searchParams.get('status'), 40);
  try {
  const records = await listInbox(env);
    const items = records.map(recordToItem).filter(Boolean).filter(item => !status || item.status === status).filter(item => !q || JSON.stringify(item).toLowerCase().includes(q)).slice(0, 100);
    return json({ ok: true, authority: 'mmd.admin.by_your_request.v1', items });
  } catch (error) { return json({ ok: false, error: error.code || 'REQUEST_QUEUE_UNAVAILABLE' }, error.status || 503); }
}

async function mutateRequest(request, env, actor) {
  const body = await request.json().catch(() => null); if (!body || !clean(body.record_id, 40)) return json({ ok: false, error: 'INVALID_REQUEST' }, 400);
  const operationId = crypto.randomUUID(); let mutationStatus = 'aborted'; let writeAttempted = false; let mutationFingerprint = ''; const lease = await mutationLease(env, body.record_id, operationId, 'begin'); if (!lease.ok) return json({ ok: false, error: lease.error || 'REQUEST_MUTATION_UNAVAILABLE' }, lease.status || 503);
  try {
    const record = await airtableGet(env, body.record_id); const item = recordToItem(record); if (!item) return json({ ok: false, error: 'REQUEST_NOT_FOUND' }, 404);
    const payload = parse(record.fields?.payload_json); const patch = {};
    if (body.status !== undefined) { const status = clean(body.status, 40); if (!STATES.has(status)) return json({ ok: false, error: 'INVALID_STATUS' }, 400); if (!(body.identity_note !== undefined && status === 'received' && payload.status !== 'received')) { payload.status = status; patch.status = status === 'closed' ? 'done' : 'processing'; } }
    const mutationId = operationId;
    if (body.identity_note !== undefined) {
      const note = validateIdentityNote(body.identity_note); if (!note.ok) return json({ ok: false, error: note.error }, 400);
      const next = Array.isArray(payload.identity_evidence) ? payload.identity_evidence.slice(-19) : [];
      next.push({ ...note.value, noted_at: new Date().toISOString(), noted_by: clean(actor.id, 120), mutation_id: mutationId }); payload.identity_evidence = next;
    }
    if (!Object.keys(patch).length && body.identity_note === undefined) return json({ ok: false, error: 'NO_MUTATION' }, 400);
    payload.last_mutation_id = mutationId; mutationFingerprint = await fingerprintPayload(payload); payload.mutation_fingerprint = mutationFingerprint; patch.payload_json = JSON.stringify(payload); if (patch.payload_json.length > 100000) return json({ ok: false, error: 'REQUEST_TOO_LARGE' }, 413); patch.admin_note = adminNote(payload);
    const prepared = await mutationLease(env, body.record_id, operationId, 'prepare', 'pending', false, mutationFingerprint); if (!prepared.ok) return json({ ok: false, error: prepared.error || 'REQUEST_MUTATION_LEASE_LOST' }, prepared.status || 409);
    const started = await mutationLease(env, body.record_id, operationId, 'write_started', 'writing', false, mutationFingerprint); if (!started.ok) return json({ ok: false, error: started.error || 'REQUEST_MUTATION_LEASE_LOST' }, started.status || 409);
    writeAttempted = true; mutationStatus = 'uncertain'; let updated = await airtablePatch(env, record.id, patch);
    const readback = await airtableGet(env, record.id);
    const readbackPayload = parse(readback.fields?.payload_json);
    if (readbackPayload.last_mutation_id !== mutationId) {
      // Another admin changed the same immutable JSON envelope. Merge the
      // latest envelope with this mutation and verify once more; never claim
      // success while our evidence/status is absent from Airtable.
      const merged = { ...readbackPayload, last_mutation_id: mutationId };
      if (body.status !== undefined && !(body.identity_note !== undefined && clean(body.status, 40) === 'received' && readbackPayload.status !== 'received')) merged.status = payload.status;
      if (body.identity_note !== undefined) merged.identity_evidence = [...(Array.isArray(readbackPayload.identity_evidence) ? readbackPayload.identity_evidence : []), ...(Array.isArray(payload.identity_evidence) ? payload.identity_evidence.filter(note => note.mutation_id === mutationId) : [])].slice(-20);
      updated = await airtablePatch(env, record.id, { ...patch, payload_json: JSON.stringify(merged) });
      const confirmed = await airtableGet(env, record.id);
      if (parse(confirmed.fields?.payload_json).last_mutation_id !== mutationId) return json({ ok: false, error: 'REQUEST_CONCURRENT_UPDATE' }, 409);
    }
    mutationStatus = 'committed'; return json({ ok: true, item: recordToItem(updated), identity_evidence: payload.identity_evidence || [] });
  } catch (error) { mutationStatus = writeAttempted ? 'uncertain' : 'aborted'; return json({ ok: false, error: error.code || 'REQUEST_QUEUE_UNAVAILABLE' }, error.status || 503); }
  finally { await mutationLease(env, body.record_id, operationId, 'finish', mutationStatus, false, mutationFingerprint); }
}

async function mutationLease(env, recordId, operationId, action, status = 'committed', readbackVerified = false, mutation_fingerprint = '') {
  const binding = env.MEMBER_PAGES_REQUESTS; if (!binding?.fetch) return { ok: false, status: 503, error: 'REQUEST_MUTATION_UNAVAILABLE' };
  const response = await binding.fetch(new Request('https://member-pages-worker.internal/__internal/admin/my-mmd/customer-request-mutation', { method: 'POST', headers: { origin: 'https://member-pages-worker.internal', 'content-type': 'application/json', 'x-mmd-internal-call': 'true', 'x-mmd-service-binding': 'admin-worker' }, body: JSON.stringify({ action, record_id: recordId, operation_id: operationId, status, mutation_fingerprint, readback_verified: readbackVerified }) })).catch(() => null);
  const payload = await response?.json().catch(() => null); return response?.ok ? { ok: true, ...payload } : { ok: false, status: response?.status || 503, error: payload?.error?.code || payload?.error || 'REQUEST_MUTATION_UNAVAILABLE' };
}

async function proxyEvidence(request, env) {
  const body = await request.json().catch(() => null); const recordId = clean(body?.record_id, 40); const evidenceId = clean(body?.evidence_id, 100);
  if (!recordId || !/^evidence_[a-f0-9]{32}$/.test(evidenceId)) return json({ ok: false, error: 'INVALID_REQUEST' }, 400);
  const record = await airtableGet(env, recordId).catch(() => null); const item = recordToItem(record); if (!item || !item.evidence_ids.includes(evidenceId)) return json({ ok: false, error: 'EVIDENCE_NOT_FOUND' }, 404);
  const binding = env.MEMBER_PAGES_REQUESTS; if (!binding?.fetch) return json({ ok: false, error: 'REQUEST_MEDIA_UNAVAILABLE' }, 503);
  const response = await binding.fetch(new Request('https://member-pages-worker.internal/__internal/admin/my-mmd/customer-request-evidence', { method: 'POST', headers: { 'content-type': 'application/json', 'x-mmd-internal-call': 'true', 'x-mmd-service-binding': 'admin-worker' }, body: JSON.stringify({ line_user_id: item.line_user_id, evidence_id: evidenceId }) }));
  return new Response(response.body, { status: response.status, headers: response.headers });
}

function validateIdentityNote(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'IDENTITY_NOTE_INVALID' };
  const name = clean(input.name, 160); const source = clean(input.source, 500); const date = clean(input.conversation_date, 80); const state = clean(input.verification_state, 20);
  if (!source || !date || !IDENTITY_STATES.has(state) || Number.isNaN(Date.parse(date))) return { ok: false, error: 'IDENTITY_NOTE_PROVENANCE_REQUIRED' };
  return { ok: true, value: { name: name || null, source, conversation_date: new Date(date).toISOString(), verification_state: state, quote: clean(input.quote, 1000) || null } };
}

function recordToItem(record) { const payload = parse(record?.fields?.payload_json); if (!record?.id || payload.schema !== 'mmd_customer_request_v1' || payload.source === 'mms' || payload.request_type !== INTENT) return null; return { sourcing: payload.archival ? null : sourcingBrief(payload), record_id: record.id, request_id: clean(payload.request_id, 100), line_user_id: clean(payload.line_user_id, 80), canonical_client_id: clean(payload.canonical_client_id, 80) || null, created_at: clean(payload.created_at, 80) || null, status: STATES.has(payload.status) ? payload.status : 'reviewing', model_name: clean(payload.model?.display_name, 160) || null, model_social: clean(payload.model?.social, 600) || null, reason: clean(payload.model?.reason, 1800) || null, audience: clean(payload.model?.audience, 20) || null, evidence_ids: Array.isArray(payload.evidence_ids) ? payload.evidence_ids.filter(x => /^evidence_[a-f0-9]{32}$/.test(x)).slice(0, 3) : [], identity_evidence: Array.isArray(payload.identity_evidence) ? payload.identity_evidence.slice(-20) : [], source: clean(payload.source, 80) || SOURCE, missing_original: payload.missing_original === true }; }
async function listInbox(env) { const out = []; let offset = ''; for (let page = 0; page < 1000; page++) { const params = new URLSearchParams({ pageSize: '100', filterByFormula: `AND(OR({source}='${SOURCE}',{source}='my_mmd_liff',{source}='line',{source}='import'),OR({intent}='${INTENT}',{intent}='note_only'))` }); if (offset) params.set('offset', offset); const data = await airtable(env, '', `?${params}`); out.push(...(data.records || [])); offset = data.offset || ''; if (!offset) break; } if (offset) throw Object.assign(new Error('pagination_incomplete'), { code: 'REQUEST_QUEUE_UNAVAILABLE', status: 503 }); return out; }
async function airtableGet(env, id) { return airtable(env, `/${encodeURIComponent(id)}`); }
async function airtablePatch(env, id, fields) { return airtable(env, `/${encodeURIComponent(id)}`, '?', { method: 'PATCH', body: JSON.stringify({ fields, typecast: false }) }); }
async function airtable(env, suffix = '', query = '', init = {}) { const key = clean(env.AIRTABLE_API_KEY, 2000); const base = clean(env.AIRTABLE_BASE_ID, 100); const table = clean(env.AIRTABLE_TABLE_CONSOLE_INBOX, 180) || TABLE_DEFAULT; if (!key || !base) throw Object.assign(new Error('airtable_not_configured'), { code: 'REQUEST_QUEUE_UNAVAILABLE', status: 503 }); const fetcher = env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch.bind(env.AIRTABLE_HTTP) : fetch; const response = await fetcher(`${API}/${encodeURIComponent(base)}/${encodeURIComponent(table)}${suffix}${query}`, { ...init, headers: { authorization: `Bearer ${key}`, accept: 'application/json', 'content-type': 'application/json', ...(init.headers || {}) } }).catch(() => null); if (!response) throw Object.assign(new Error('airtable_unreachable'), { code: 'REQUEST_QUEUE_UNAVAILABLE', status: 503 }); const data = await response.json().catch(() => null); if (!response.ok) throw Object.assign(new Error('airtable_failed'), { code: response.status >= 500 ? 'REQUEST_QUEUE_UNAVAILABLE' : 'REQUEST_FAILED', status: response.status >= 500 ? 503 : response.status }); return data || {}; }
function renderPage(request) {
  const html = `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>By Your Request · Admin</title><style>body{font:15px system-ui;margin:0;background:#111;color:#eee}main{max-width:1100px;margin:auto;padding:24px}input,select,textarea,button{font:inherit;padding:8px;border-radius:7px;border:1px solid #555;background:#222;color:#eee}input,textarea{width:100%;box-sizing:border-box}.card{border:1px solid #444;border-radius:10px;padding:14px;margin:12px 0}.muted{color:#aaa}.note{display:grid;grid-template-columns:1fr 2fr 1fr 1fr;gap:6px;margin-top:10px}.evidence{margin-top:8px}@media(max-width:700px){.note{grid-template-columns:1fr}}</style><main><p class="muted">MY MMD · Internal only</p><h1>By Your Request</h1><p>ค้นคำขอรูป / IG / TikTok และเก็บหลักฐาน identity แบบมีที่มา</p><p id="error"></p><input id="q" placeholder="ค้นชื่อโมเดล, request id, canonical client"><button id="load">ค้นหา</button><div id="list">กำลังโหลด…</div><script>(async()=>{const $=id=>document.getElementById(id),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));async function load(){try{const u=new URL('/v1/admin/my-mmd/your-request',location.origin);if($('q').value)u.searchParams.set('q',$('q').value);const r=await fetch(u,{credentials:'include'}),d=await r.json();if(!r.ok||d.ok!==true)throw Error(d.error||'โหลดรายการไม่สำเร็จ');$('error').textContent='';$('list').innerHTML=(d.items||[]).map(x=>'<article class="card"><b>'+esc(x.model_name||'未ระบุ')+'</b><div class="muted">'+esc(x.request_id)+' · '+esc(x.created_at||'')+' · '+esc(x.status)+' · '+esc(x.canonical_client_id||'identity unknown')+'</div><p>'+(x.sourcing?'สเปก '+esc(x.sourcing.spec)+'<br>งบรวม '+esc(x.sourcing.budget.toLocaleString('th-TH'))+' บาท · '+esc(x.sourcing.start.slice(0,16).replace('T',' '))+' น. (ไทย)<br>ย่าน / หมายเหตุ '+esc(x.sourcing.area):esc(x.reason||''))+'</p>'+(x.sourcing?'<section data-matching data-record="'+esc(x.record_id)+'" data-audience="'+esc(x.audience)+'"><label style="display:flex;align-items:center;gap:8px;margin:8px 0"><input style="width:auto" type="checkbox" data-include-closed> รวมโปรไฟล์เก่าที่เคยยินยอมให้คัดสรรและเสนอแก่ลูกค้า</label><button type="button" data-start>จับคู่ผู้สมัคร</button><div data-panel></div></section>':'')+'<p>Source: '+esc(x.source)+' · '+(x.missing_original?'missing_original':'no original media recorded')+'</p><p>Social: '+esc(x.model_social||'—')+' · identity notes: '+x.identity_evidence.length+'</p><div class="evidence">'+x.evidence_ids.map(id=>'<button data-evidence="'+esc(x.record_id)+'" data-id="'+esc(id)+'">เปิดหลักฐาน</button>').join(' ')+'</div><select data-status="'+esc(x.record_id)+'"><option>received</option><option>searching</option><option>needs_more_info</option><option>reviewing</option><option>closed</option></select><div class="note"><input data-name="'+esc(x.record_id)+'" placeholder="ชื่อจากบทสนทนา"><input data-source="'+esc(x.record_id)+'" placeholder="LINE row/message หรือ exact source"><input data-date="'+esc(x.record_id)+'" type="datetime-local"><select data-state="'+esc(x.record_id)+'"><option>unknown</option><option>unverified</option><option>confirmed</option></select></div><textarea data-quote="'+esc(x.record_id)+'" placeholder="ข้อความอ้างอิง"></textarea><button data-save="'+esc(x.record_id)+'">บันทึก</button></article>').join('')||'<p>ไม่พบรายการ</p>';document.querySelectorAll('[data-save]').forEach(b=>b.onclick=async()=>{const id=b.dataset.save,source=document.querySelector('[data-source="'+id+'"]').value,date=document.querySelector('[data-date="'+id+'"]').value;const note=source&&date?{name:document.querySelector('[data-name="'+id+'"]').value,source,conversation_date:new Date(date).toISOString(),verification_state:document.querySelector('[data-state="'+id+'"]').value,quote:document.querySelector('[data-quote="'+id+'"]').value}:undefined;const r=await fetch('/v1/admin/my-mmd/your-request',{method:'POST',headers:{'content-type':'application/json'},credentials:'include',body:JSON.stringify({record_id:id,status:document.querySelector('[data-status="'+id+'"]').value,identity_note:note})});if(!r.ok)alert('บันทึกไม่สำเร็จ');else load()});document.querySelectorAll('[data-evidence]').forEach(b=>b.onclick=async()=>{const r=await fetch('/v1/admin/my-mmd/your-request/evidence',{method:'POST',headers:{'content-type':'application/json'},credentials:'include',body:JSON.stringify({record_id:b.dataset.evidence,evidence_id:b.dataset.id})});if(!r.ok)alert('เปิดหลักฐานไม่สำเร็จ');else window.open(URL.createObjectURL(await r.blob()),'_blank')})}catch(e){$('list').textContent='';$('error').textContent=e.message||'โหลดรายการไม่สำเร็จ'}}$('load').onclick=load;load()})();
${applicantMatchingScript}</script></main></html>`;
  return new Response(request.method === 'HEAD' ? null : html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store, private', 'x-mmd-admin-surface': 'by-your-request' } });
}

function renderLegacyPage(request) {
  const html = `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>By Your Request · Admin</title><style>body{font:15px/1.5 system-ui;margin:0;background:#111;color:#eee}main{max-width:1100px;margin:auto;padding:24px}input,select,textarea,button{font:inherit;padding:9px;border-radius:8px;border:1px solid #555;background:#222;color:#eee}input,textarea{width:100%;box-sizing:border-box}button{cursor:pointer}.filters,.note{display:grid;grid-template-columns:2fr 1fr auto;gap:8px;margin:16px 0}.card{border:1px solid #444;border-radius:12px;padding:14px;margin:12px 0}.muted{color:#aaa}.note{grid-template-columns:1fr 2fr 1fr}.note textarea{min-height:38px}@media(max-width:700px){.filters,.note{grid-template-columns:1fr}}</style><main><p class="muted">MY MMD · Internal only</p><h1>By Your Request</h1><p>คำขอรูป / IG / TikTok · ตรวจหลักฐานและบันทึก identity evidence โดยไม่ยืนยันตัวตนอัตโนมัติ</p><div class="filters"><input id="q" placeholder="ค้นชื่อโมเดล, request id, canonical client"><select id="status"><option value="">ทุกสถานะ</option>${[...STATES].map(s=>`<option>${s}</option>`).join('')}</select><button id="load">ค้นหา</button></div><div id="list">กำลังโหลด…</div><script>(async()=>{const $=id=>document.getElementById(id),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));async function load(){const u=new URL('/v1/admin/my-mmd/your-request',location.origin);if($('q').value)u.searchParams.set('q',$('q').value);if($('status').value)u.searchParams.set('status',$('status').value);const d=await (await fetch(u,{credentials:'include'})).json();$('list').innerHTML=(d.items||[]).map(x=>'<article class="card"><b>'+esc(x.model_name||'未ระบุ')+'</b><div class="muted">'+esc(x.created_at||'')+' · '+esc(x.status)+' · '+esc(x.canonical_client_id||'identity unknown')+'</div><p>'+esc(x.reason||'')+'</p><p>Source: '+esc(x.source)+' · '+(x.missing_original?'missing_original':'media available')+'</p><label>สถานะ <select data-status="'+esc(x.record_id)+'">'+${JSON.stringify([...STATES])}.map(s=>'<option '+(s===x.status?'selected':'')+'>'+s+'</option>').join('')+'</select></label><div class="note"><input data-name="'+esc(x.record_id)+'" placeholder="ชื่อที่ยืนยันจากบทสนทนา"><input data-source="'+esc(x.record_id)+'" placeholder="แหล่งอ้างอิงแบบตรง เช่น LINE row/message"><input data-date="'+esc(x.record_id)+'" type="datetime-local"><select data-state="'+esc(x.record_id)+'"><option value="unknown">unknown</option><option value="unverified">unverified</option><option value="confirmed">confirmed</option></select><textarea data-quote="'+esc(x.record_id)+'" placeholder="ข้อความอ้างอิง"></textarea></div><button data-save="'+esc(x.record_id)+'">บันทึก</button></article>').join('')||'<p>ไม่พบรายการ</p>';document.querySelectorAll('[data-save]').forEach(b=>b.onclick=async()=>{const id=b.dataset.save;const source=document.querySelector('[data-source="'+id+'"]').value;const date=document.querySelector('[data-date="'+id+'"]').value;const note=source&&date?{name:document.querySelector('[data-name="'+id+'"]').value,source,conversation_date:new Date(date).toISOString(),verification_state:document.querySelector('[data-state="'+id+'"]').value,quote:document.querySelector('[data-quote="'+id+'"]').value}:undefined;const r=await fetch('/v1/admin/my-mmd/your-request',{method:'POST',headers:{'content-type':'application/json'},credentials:'include',body:JSON.stringify({record_id:id,status:document.querySelector('[data-status="'+id+'"]').value,identity_note:note})});if(!r.ok)alert('บันทึกไม่สำเร็จ');else load()})} $('load').onclick=load;load()})()</script></main></html>`;
  return new Response(request.method === 'HEAD' ? null : html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store, private', 'x-mmd-admin-surface': 'by-your-request' } });
}
function adminNote(payload) { return `Your Request · ${clean(payload.model?.display_name, 160) || 'unknown'} · ${clean(payload.status, 40) || 'reviewing'}`; }
async function fingerprintPayload(payload) { const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stableStringify(payload, new Set(['last_mutation_id', 'mutation_fingerprint'])))); return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join(''); }
function stableStringify(value, omit = new Set()) { if (Array.isArray(value)) return `[${value.map(item => stableStringify(item, omit)).join(',')}]`; if (value && typeof value === 'object') return `{${Object.keys(value).filter(key => !omit.has(key)).sort().map(key => `${JSON.stringify(key)}:${stableStringify(value[key], omit)}`).join(',')}}`; return JSON.stringify(value); }
function parse(value) { try { const x = JSON.parse(String(value || '')); return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; } catch { return {}; } }
function clean(value, max = 240) { return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : ''; }
function json(data, status = 200) { return Response.json(data, { status, headers: { 'cache-control': 'no-store, private' } }); }
function sameOriginJson(request) { const url = new URL(request.url); return request.headers.get('origin') === url.origin && /^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || ''); }

// Service-binding-only check used by invited previews; no customer data leaves this response.
export async function checkCuratedRequestActive(request,env) {
  if(request.method!=="POST"||new URL(request.url).hostname!=="curated-selection-admin.internal"||request.headers.get("x-mmd-service-caller")!=="partner-shortlist-worker")return json({ok:false,error:"SERVICE_AUTH_REQUIRED"},403);
  const body=await request.json().catch(()=>null);
  if(!/^rec[A-Za-z0-9]{14}$/.test(body?.record_id||"")||!/^rec[A-Za-z0-9]{14}$/.test(body?.canonical_client_id||"")||!/^req_[A-Za-z0-9_-]{12,80}$/.test(body?.request_id||""))return json({ok:false,error:"INVALID_REQUEST"},400);
  try{
    const item=recordToItem(await airtableGet(env,body.record_id));
    if(!item?.sourcing||item.record_id!==body.record_id||item.canonical_client_id!==body.canonical_client_id||item.request_id!==body.request_id||item.audience!=="public")return json({ok:false,error:"REQUEST_UNAVAILABLE"},409);
    return json({ok:true});
  }catch(error){return json({ok:false,error:"REQUEST_AUTHORITY_UNAVAILABLE"},error.status===404?404:503);}
}
