import { sourcingBrief, readApplicantMatches } from './applicant-matching.js';
import { applicantMatchingScript } from './applicant-matching-page.js';
import { readRequestCustomerNames } from './per-rename-client-search.js';
import { parsePerRenameDateSuffix } from './per-rename-date-suffix.js';
import { PROMOTIONS_PATH, handleMembershipPromotionsAdmin } from './membership-promotions-admin.js';
import { LINE_NOTICE_PATH, handleLineNoticeAdmin } from './membership-line-notice-admin.js';
import { MEMBERSHIP_CORRECTION_PATH, handleMembershipCorrection } from './owner-membership-correction.js';
import { handleOwnerJobRequest, ownerJobRequestScope } from './job-board-owner-request-create.js';

const API = 'https://api.airtable.com/v0';
const PAGE = '/internal/admin/my-mmd/your-request';
const API_PATH = '/v1/admin/my-mmd/your-request';
const EVIDENCE_PATH = '/v1/admin/my-mmd/your-request/evidence';
const SOURCE = 'my_mmd_liff';
const INTENT = 'your_request';
const TABLE_DEFAULT = 'MMD — Console Inbox';
const STATES = new Set(['received', 'searching', 'needs_more_info', 'reviewing', 'closed']);
const IDENTITY_STATES = new Set(['confirmed', 'unverified', 'unknown']);

export function isByYourRequestAdminPage(path, method = 'GET') { return (path === PAGE || path === PROMOTIONS_PATH || path === LINE_NOTICE_PATH || path === MEMBERSHIP_CORRECTION_PATH) && ['GET', 'HEAD'].includes(String(method).toUpperCase()); }
export function isByYourRequestAdminApi(path, method = 'GET') { const m = String(method).toUpperCase(); return (path === PROMOTIONS_PATH || path === LINE_NOTICE_PATH || path === MEMBERSHIP_CORRECTION_PATH) && m === 'POST' || path === API_PATH && ['GET', 'POST'].includes(m) || path === EVIDENCE_PATH && m === 'POST'; }

export async function handleByYourRequestAdmin(request, env, actor) {
  // Shares this handler's login gate. The main router cannot import a new module: older
  // release scripts still build that one file on top of an earlier source tree.
  if (new URL(request.url).pathname.replace(/\/+$/, '') === PROMOTIONS_PATH) return handleMembershipPromotionsAdmin(request, env, actor);
  if (new URL(request.url).pathname.replace(/\/+$/, '') === LINE_NOTICE_PATH) return handleLineNoticeAdmin(request, env, actor);
  if (new URL(request.url).pathname.replace(/\/+$/, '') === MEMBERSHIP_CORRECTION_PATH) return handleMembershipCorrection(request, env, actor);
  if (!actor?.id) return new Response(JSON.stringify({ ok: false, error: 'UNAUTHORIZED' }), { status: 401, headers: { 'content-type': 'application/json' } });
  if (request.method === 'POST' && !sameOriginJson(request)) return json({ ok: false, error: 'CSRF_ORIGIN_REQUIRED' }, 403);
  const path = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
  const selector = new URL(request.url).searchParams;
  if ((path === PAGE || path === API_PATH) && (selector.has('qa_followups') || selector.has('qa_photo'))) {
    return handleYourRequestQaAdmin(request, env, actor, path, selector);
  }
  if (path === PAGE) return renderPage(request, env, actor);
  if (path === EVIDENCE_PATH) return proxyEvidence(request, env);
  if (request.method === 'GET' && new URL(request.url).searchParams.has('owner_job')) {
    return handleOwnerJobRequest(request, env, actor, { inbox: (suffix = '', query = '', init = {}) => airtable(env, suffix, query, init) });
  }
  // Exact customer-request authority for the authenticated presentation generator.
  if (request.method === 'GET' && new URL(request.url).searchParams.has('presentation_record')) {
    if (actor.role !== 'owner') return json({ok:false,error:'OWNER_REQUIRED'},403);
    const id = new URL(request.url).searchParams.get('presentation_record');
    if (!/^rec[A-Za-z0-9]{14}$/.test(id)) return json({ok:false,error:'INVALID_REQUEST'},400);
    try {
      const item = recordToItem(await airtableGet(env,id));
      if (!item || item.record_id !== id || !/^rec[A-Za-z0-9]{14}$/.test(item.canonical_client_id||'') || !/^req_[A-Za-z0-9_-]{12,80}$/.test(item.request_id||'')) return json({ok:false,error:'SOURCING_REQUEST_UNAVAILABLE'},409);
      // Owners can inspect or revoke a closed request's presentation without
      // re-opening it. Creation and participant access still require active scope.
      return json({ok:true,request:{record_id:id,request_id:item.request_id,canonical_client_id:item.canonical_client_id,audience:item.audience,active:!!item.sourcing,source_job_id:item.source_job_id}});
    } catch(error) { return json({ok:false,error:error.code||'REQUEST_QUEUE_UNAVAILABLE'},error.status||503); }
  }
  if (request.method === 'GET' && new URL(request.url).searchParams.has('match_record')) {
    if (!['owner', 'admin'].includes(actor.role)) return json({ ok: false, error: 'UNAUTHORIZED' }, 403);
    const id = new URL(request.url).searchParams.get('match_record');
    if (!/^rec[A-Za-z0-9]{14}$/.test(id)) return json({ ok: false, error: 'INVALID_REQUEST' }, 400);
    try {
      const item = recordToItem(await airtableGet(env, id));
      if (!item?.sourcing) return json({ ok: false, error: 'SOURCING_REQUEST_UNAVAILABLE' }, 409);
      if (item.source_job_id && new URL(request.url).searchParams.get('job') !== item.source_job_id) return json({ ok: false, error: 'SOURCING_JOB_MISMATCH' }, 409);
      return await readApplicantMatches(request, env, actor, item);
    } catch (error) { return json({ ok: false, error: error.code || 'REQUEST_QUEUE_UNAVAILABLE' }, error.status || 503); }
  }
  if (request.method === 'GET') return listRequests(request, env);
  if (request.method === 'POST') { const probe = await request.clone().json().catch(() => null); if (probe?.action === 'create_owner_job_request') return handleOwnerJobRequest(request, env, actor, { inbox: (suffix = '', query = '', init = {}) => airtable(env, suffix, query, init) }); if (probe?.action === 'reconcile') return reconcileMutation(request, env, probe); if (probe?.action === 'inspect') { const result = await mutationLease(env, probe.record_id, '', 'inspect'); return result.ok ? json({ ok: true, lease: result.lease || null }) : json({ ok: false, error: result.error }, result.status || 503); } }
  return mutateRequest(request, env, actor);
}

// Owner-only QA mode on the existing By Your Request route. Reads only the
// private isolated Worker RPC; no customer Inbox rows or production mutations.
async function handleYourRequestQaAdmin(request, env, actor, path, query) {
  if (actor.role !== 'owner') return json({ok:false,error:'OWNER_REQUIRED'},403);
  if (![...query.keys()].every(k=>['qa_followups','qa_photo'].includes(k)) || [...query.keys()].length!==1 ||
      !['GET','HEAD'].includes(request.method)) return json({ok:false,error:'INVALID_QA_VIEW'},400);
  const service = env.KENJI_PAYMENT_QA_EVIDENCE;
  const headers = {'cache-control':'private, no-store','x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin','referrer-policy':'no-referrer'};
  if (path===API_PATH && ['A','C'].includes(query.get('qa_photo')) && request.method==='GET') {
    if(typeof service?.readYourRequestPhoto!=='function')return json({ok:false,error:'QA_READER_UNAVAILABLE'},503);
    try {
      const media=await service.readYourRequestPhoto(query.get('qa_photo'));
      if(!media||!['image/png','image/jpeg','image/webp'].includes(media.mime)||!(media.bytes instanceof ArrayBuffer)||!media.bytes.byteLength||media.bytes.byteLength>3*1024*1024)return json({ok:false,error:'QA_PHOTO_NOT_FOUND'},404);
      return new Response(media.bytes,{headers:{...headers,'content-type':media.mime}});
    }catch{return json({ok:false,error:'QA_READER_UNAVAILABLE'},503);}
  }
  if(path!==PAGE||query.get('qa_followups')!=='1')return json({ok:false,error:'INVALID_QA_VIEW'},400);
  if(request.method==='HEAD')return new Response(null,{headers});
  let evidence;
  try{evidence=await service?.readYourRequests();}catch{}
  const valid=evidence?.ok===true&&evidence.qa_only===true&&evidence.send_locked===true&&Array.isArray(evidence.items)&&evidence.items.length===2&&
    new Set(evidence.items.map(x=>x.slot)).size===2&&evidence.items.every(x=>['A','C'].includes(x.slot)&&x.mode==='line_liff_qa');
  const cards=valid?evidence.items.map(x=>'<article class="card"><h2>LINE QA-'+htmlText(x.slot)+'</h2><p class="muted">คำขอเดิม: '+htmlText(x.request_id)+'</p><p>'+htmlText(x.original_reason)+'</p><p>ผู้รับ: '+(x.recipient_verified?'ยืนยันบัญชี LINE ตอนเปิดคำขอแล้ว':'ยังไม่ได้เปิดคำขอ')+'</p><p>คำตอบ: '+(x.answer_recorded?'บันทึกและอ่านกลับแล้ว':'ยังไม่ส่งคำตอบ')+'</p>'+(x.answer_recorded?'<blockquote>'+htmlText(x.answer)+'</blockquote>':'')+(x.answer_recorded&&x.photo_verified?'<figure><a href="'+API_PATH+'?qa_photo='+x.slot+'" target="_blank" rel="noopener"><img src="'+API_PATH+'?qa_photo='+x.slot+'" alt="รูปที่ส่งจริงจากบัญชี QA-'+x.slot+'" loading="lazy"></a><figcaption>รูปที่ตรวจอ่านกลับแล้ว · QA-'+x.slot+'</figcaption></figure>':'<p class="muted">ยังไม่มีรูปที่ตรวจอ่านกลับได้</p>')+'</article>').join(''):'<p role="alert">ยังอ่านหลักฐาน QA ไม่ได้ · ห้ามสรุปว่าผ่าน</p>';
  return new Response('<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>By Your Request · Kenji QA</title><style>body{background:#11100f;color:#f7f2eb;font:15px/1.65 system-ui;margin:0}main{max-width:780px;margin:auto;padding:22px}a{color:#dfc39b}.card{border:1px solid #403a32;border-radius:12px;background:#1b1917;padding:18px;margin:14px 0}h1{font-size:26px}h2{font-size:20px}.muted,figcaption{color:#bcb4a8}figure{margin:14px 0}img{display:block;max-width:100%;max-height:460px;object-fit:contain;border-radius:10px}blockquote{margin:8px 0;white-space:pre-wrap;overflow-wrap:anywhere}</style><main><p><a href="'+PAGE+'">กลับ By Your Request</a></p><h1>By Your Request · Kenji QA</h1><p>LINE LIFF QA · 2 บัญชี · ไม่ใช่ LINE OA webhook · SEND_LOCKED</p><p><a href="'+PAGE+'?qa_followups=1">อ่านหลักฐานล่าสุด</a></p>'+cards+'</main></html>',{status:valid?200:503,headers:{...headers,'content-type':'text/html; charset=utf-8','x-mmd-admin-surface':'by-your-request-qa','content-security-policy':"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"}});
}

async function reconcileMutation(request, env, body) {
  if (!clean(body.record_id, 40) || !clean(body.operation_id, 100)) return json({ ok: false, error: 'INVALID_REQUEST' }, 400);
  const record = await airtableGet(env, body.record_id).catch(() => null); const payload = parse(record?.fields?.payload_json);
  if (!record?.id || payload.schema !== 'mmd_customer_request_v1' || payload.request_id !== body.request_id || payload.last_mutation_id !== body.operation_id || !body.mutation_fingerprint || payload.mutation_fingerprint !== body.mutation_fingerprint || await fingerprintPayload(payload) !== body.mutation_fingerprint) return json({ ok: false, error: 'READBACK_NOT_VERIFIED' }, 409);
  const result = await mutationLease(env, body.record_id, body.operation_id, 'reconcile', 'reconciled', true, body.mutation_fingerprint); return result.ok ? json({ ok: true, reconciled: true }) : json({ ok: false, error: result.error }, result.status || 409);
}

async function listRequests(request, env) {
  const url = new URL(request.url); const q = clean(url.searchParams.get('q'), 160).toLowerCase(); const status = clean(url.searchParams.get('status'), 40);
  const nameState = clean(url.searchParams.get('name_state'), 40);
  if (nameState && !['verified_per_rename','line_export_pending','canonical_only','evidence_only','unknown'].includes(nameState)) return json({ok:false,error:'INVALID_NAME_STATE'},400);
  try {
  const records = await listInbox(env);
    const candidates = records.map(recordToItem).filter(Boolean)
      .filter(item => !status || item.status === status)
      .sort((a,b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0) || a.record_id.localeCompare(b.record_id));
    const page = Math.max(1, Math.min(10000, Number.parseInt(url.searchParams.get('page'), 10) || 1));
    const limit = Math.max(1, Math.min(100, Number.parseInt(url.searchParams.get('limit'), 10) || 100));
    // Search or name-status filtering must cover all pages; ordinary browsing
    // reads only the visible identities. No filename is ever sent to a resolver.
    const needsAll = Boolean(q || nameState);
    const visible = needsAll ? candidates : candidates.slice((page - 1) * limit, page * limit);
    const names = await readRequestCustomerNames(env, visible);
    const projected = visible.map((item,i) => ({ ...item, customer_identity: names[i], display_identity: requestDisplayIdentity(item, names[i]) }));
    const matched = projected.filter(item => (!q || JSON.stringify(item).toLowerCase().includes(q)) && (!nameState || item.display_identity.state === nameState));
    const total = needsAll ? matched.length : candidates.length;
    const items = needsAll ? matched.slice((page - 1) * limit, page * limit) : matched;
    return json({ ok: true, authority: 'mmd.admin.by_your_request.v1', items, total, page, limit, has_more: page * limit < total });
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

function recordToItem(record) { const payload = parse(record?.fields?.payload_json), ownerScope = ownerJobRequestScope(payload); if (!record?.id || payload.schema !== 'mmd_customer_request_v1' || payload.source === 'mms' || payload.request_type !== INTENT || ownerScope === false) return null; return { sourcing: payload.archival ? null : sourcingBrief(payload), source_job_id: ownerScope?.job_id || null, record_id: record.id, request_id: clean(payload.request_id, 100), line_user_id: clean(payload.line_user_id, 80), canonical_client_id: clean(payload.canonical_client_id, 80) || null, created_at: clean(payload.created_at, 80) || null, status: STATES.has(payload.status) ? payload.status : 'reviewing', model_name: clean(payload.model?.display_name, 160) || null, model_social: clean(payload.model?.social, 600) || null, reason: clean(payload.model?.reason, 1800) || null, audience: clean(payload.model?.audience, 20) || null, evidence_ids: Array.isArray(payload.evidence_ids) ? payload.evidence_ids.filter(x => /^evidence_[a-f0-9]{32}$/.test(x)).slice(0, 3) : [], identity_evidence: Array.isArray(payload.identity_evidence) ? payload.identity_evidence.slice(-20) : [], source: clean(payload.source, 80) || SOURCE, original_channel: clean(payload.original_channel, 80) || null, archival: payload.archival === true, historical_provenance: requestProvenance(payload), historical_media: historicalMedia(payload), missing_original: payload.missing_original === true }; }
// Display labels and identity resolution are separate. A filename, note, or
// exact text match cannot change an unresolved request into a linked Client.
// Omit date suffixes from Per Rename labels; retain the raw identity and source.
function requestDisplayIdentity(item, identity) {
  const exportName = item.historical_provenance?.export_name_hint || null;
  const exportDisplayName = exportName ? parsePerRenameDateSuffix(exportName).base_name : null;
  if (identity?.state === 'per_rename' && identity.source === 'line_ofc_per_rename_linked_client' && identity.per_rename) {
    return { name: parsePerRenameDateSuffix(identity.per_rename).base_name, state: 'verified_per_rename', source: identity.source, export_name: exportName, export_display_name: exportDisplayName };
  }
  if (exportName) return { name: exportDisplayName, state: 'line_export_pending', source: 'historical_provenance.source_ref', export_name: exportName, export_display_name: exportDisplayName };
  if (identity?.state === 'canonical_only' && identity.client_name) return { name: identity.client_name, state: 'canonical_only', source: 'clients', export_name: null };
  const confirmedNames = [...new Set((item.identity_evidence || []).filter(n => n?.verification_state === 'confirmed' && n.name).map(n => clean(n.name,160)).filter(Boolean))];
  if (confirmedNames.length === 1) return { name: confirmedNames[0], state: 'evidence_only', source: 'identity_evidence', export_name: null };
  return { name: null, state: 'unknown', source: null, export_name: null };
}
function historicalMedia(payload) {
  const links = [];
  let missingImages = 0;
  // Historical references are not verified media. Never resolve a social
  // profile, scrape an external URL or infer a photo from its text.
  if (payload.archival === true && Array.isArray(payload.evidence)) {
    for (const entry of payload.evidence.slice(0,30)) {
      if (!entry || typeof entry !== 'object') continue;
      if (entry.type === 'image' && entry.retrieval_status === 'missing_from_export') missingImages++;
      if (entry.type !== 'external_url') continue;
      try {
        const url = new URL(clean(entry.url,1000));
        if (url.protocol !== 'https:' || url.username || url.password) continue;
        if (links.some(link=>link.url===url.href)) continue;
        links.push({url:url.href,host:url.hostname,source_row:Number.isSafeInteger(entry.source_row)&&entry.source_row>0?entry.source_row:null});
      } catch {}
    }
  }
  return { links, missing_images: missingImages };
}
function requestProvenance(payload) {
  const raw = payload.historical_provenance;
  if (!raw || typeof raw !== 'object') return null;
  const source_ref = clean(raw.source_ref, 500) || null;
  // Export labels are historical context only; never use them as a binding.
  const exported = source_ref?.match(/(?:^|[\\/])\d+_\d{8}_\d{8}_(.+?)\.csv(?:\s|$)/i);
  return {
    source_ref,
    conversation_date: clean(raw.conversation_date, 80) || null,
    query: clean(raw.query, 1800) || null,
    export_name_hint: clean(exported?.[1], 160) || null,
  };
}

async function listInbox(env) {
  const out = []; let offset = '';
  // Restrict at Airtable, BEFORE paging. The broad note_only queue also
  // contains thousands of unrelated LINE messages. Keep recordToItem as the
  // exact schema/type authority even when these text predicates match.
  const formula = `AND(OR({source}='${SOURCE}',{source}='line',{source}='import',{source}='admin_console'),OR({intent}='${INTENT}',{intent}='note_only'),FIND("mmd_customer_request_v1",{payload_json}&"")>0,FIND("your_request",{payload_json}&"")>0)`;
  for (let page = 0; page < 1000; page++) {
    const params = new URLSearchParams({ pageSize: '100', filterByFormula: formula });
    params.append('fields[]','payload_json');
    if (offset) params.set('offset', offset);
    const data = await airtable(env, '', `?${params}`);
    if (!Array.isArray(data.records)) throw Object.assign(new Error('invalid_inbox_response'), { code: 'REQUEST_QUEUE_UNAVAILABLE', status: 503 });
    out.push(...data.records);
    const next = data.offset || '';
    if (next && next === offset) throw Object.assign(new Error('pagination_stalled'), { code: 'REQUEST_QUEUE_UNAVAILABLE', status: 503 });
    offset = next;
    if (!offset) break;
  }
  if (offset) throw Object.assign(new Error('pagination_incomplete'), { code: 'REQUEST_QUEUE_UNAVAILABLE', status: 503 });
  return out;
}
async function airtableGet(env, id) { return airtable(env, `/${encodeURIComponent(id)}`); }
async function airtablePatch(env, id, fields) { return airtable(env, `/${encodeURIComponent(id)}`, '?', { method: 'PATCH', body: JSON.stringify({ fields, typecast: false }) }); }
async function airtable(env, suffix = '', query = '', init = {}) { const key = clean(env.AIRTABLE_API_KEY, 2000); const base = clean(env.AIRTABLE_BASE_ID, 100); const table = clean(env.AIRTABLE_TABLE_CONSOLE_INBOX, 180) || TABLE_DEFAULT; if (!key || !base) throw Object.assign(new Error('airtable_not_configured'), { code: 'REQUEST_QUEUE_UNAVAILABLE', status: 503 }); const fetcher = env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch.bind(env.AIRTABLE_HTTP) : fetch; const response = await fetcher(`${API}/${encodeURIComponent(base)}/${encodeURIComponent(table)}${suffix}${query}`, { ...init, headers: { authorization: `Bearer ${key}`, accept: 'application/json', 'content-type': 'application/json', ...(init.headers || {}) } }).catch(() => null); if (!response) throw Object.assign(new Error('airtable_unreachable'), { code: 'REQUEST_QUEUE_UNAVAILABLE', status: 503 }); const data = await response.json().catch(() => null); if (!response.ok) throw Object.assign(new Error('airtable_failed'), { code: response.status === 429 ? 'REQUEST_QUEUE_RATE_LIMIT' : response.status >= 500 ? 'REQUEST_QUEUE_UNAVAILABLE' : 'REQUEST_FAILED', status: response.status === 429 || response.status >= 500 ? 503 : response.status }); return data || {}; }
function htmlText(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
function safeBootstrap(value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, ch => '\\u'+ch.charCodeAt(0).toString(16).padStart(4,'0'));
}
function initialMediaSummary(item) {
  const history = item.historical_media || {};
  const ids = item.evidence_ids || [];
  const links = history.links || [];
  const text = ids.length ? 'มีภาพที่ผูกกับคำขอ '+ids.length+' รายการ · โหลดเมื่อเปิดหน้า' :
    history.missing_images || item.missing_original ? 'มีข้อมูลอ้างอิง แต่ไม่มีไฟล์รูปต้นฉบับ' :
    links.length ? 'มีลิงก์อ้างอิง · ไม่ใช่ไฟล์ภาพที่ยืนยันแล้ว' : 'ยังไม่มีภาพที่ผูกกับคำขอ';
  return '<section class="media-summary"><h3>ภาพอ้างอิง / หลักฐาน</h3><p class="muted">'+htmlText(text)+'</p>'+
    links.map(link=>'<p><a href="'+htmlText(link.url)+'" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">เปิดต้นทาง '+htmlText(link.host)+'</a> · ลิงก์จากประวัติ</p>').join('')+'</section>';
}
function initialRequestCards(data) {
  if (!data?.ok || !Array.isArray(data.items)) return '<p class="alert">ไม่สามารถโหลดคำขอจาก Airtable ได้ กรุณากดค้นหาอีกครั้ง</p>';
  if (!data.items.length) return '<p class="empty">ไม่พบคำขอ</p>';
  return data.items.map(item => {
    const display = item.display_identity || {};
    const prov = item.historical_provenance || {};
    const name = display.name || 'ยังไม่ทราบชื่อลูกค้า';
    const tone = display.state === 'verified_per_rename' ? 'verified' : display.state === 'line_export_pending' ? 'pending' : 'neutral';
    const badge = display.state === 'verified_per_rename' ? 'Per Rename ที่ยืนยันแล้ว' : display.state === 'line_export_pending' ? 'ชื่อจากไฟล์ LINE · รอยืนยัน' : display.state === 'canonical_only' ? 'ชื่อใน Clients · ยังไม่พบ Per Rename' : display.state === 'evidence_only' ? 'ชื่อจากบันทึก · ยังไม่เชื่อม Per Rename' : 'ยังไม่ทราบชื่อ';
    const quote = prov.query || item.reason || 'ยังไม่มีข้อความต้นฉบับ';
    const when = new Date(prov.conversation_date || item.created_at || '');
    const date = Number.isNaN(when.getTime()) ? 'ไม่ทราบวันเวลา' : new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Bangkok'}).format(when)+' น.';
    const origin = item.source === 'owner_job_board' ? 'เปอร์สร้างคำขอจาก Job Board' : item.archival ? 'LINE OA · ประวัติการสนทนา' : 'MY MMD · คำขอลูกค้า';
    return '<article class="card" data-initial-request><div class="eyebrow">ลูกค้า · CUSTOMER</div><h2>'+htmlText(name)+'</h2><span class="name-state '+tone+'">'+htmlText(badge)+'</span><p class="request-date">'+htmlText(date+' · '+origin)+'</p><div class="overview"><div class="eyebrow">คำขอของลูกค้า</div><h3>'+htmlText(item.model_name||'สอบถามโมเดล')+'</h3><p class="quote">'+htmlText(quote)+'</p></div>'+initialMediaSummary(item)+(prov.source_ref?'<p class="muted">อ้างอิงต้นทาง: '+htmlText(prov.source_ref)+'</p>':'')+'</article>';
  }).join('');
}
async function renderPage(request, env, actor) {
  const headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store, private', 'x-mmd-admin-surface': 'by-your-request' };
  if (request.method === 'HEAD') return new Response(null, { headers });
  // Already behind the credential-bound admin gate. Read once and render the
  // original messages in HTML; client JS progressively adds the full controls.
  const initialUrl = new URL(API_PATH, request.url);
  initialUrl.searchParams.set('limit','50');
  const requestedQuery = clean(new URL(request.url).searchParams.get('q'), 160);
  if (requestedQuery) initialUrl.searchParams.set('q', requestedQuery);
  const initial = await (await listRequests(new Request(initialUrl), env)).json();
  const initialCount = initial.ok ? 'พบ '+initial.total.toLocaleString('th-TH')+' คำขอ · เรียงจากล่าสุด' : 'โหลดคำขอไม่สำเร็จ';
  const html = `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>By Your Request · Admin</title><style>:root{color-scheme:dark;--bg:#11100f;--panel:#1b1917;--line:#403a32;--gold:#dfc39b;--muted:#bcb4a8;--text:#f7f2eb}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.65 system-ui,-apple-system,sans-serif}main{max-width:980px;margin:auto;padding:26px 22px 60px}a{color:var(--gold)}h1{font-size:clamp(29px,5vw,42px);font-weight:550;letter-spacing:-.035em;line-height:1.2;margin:4px 0 8px}h2,h3,p{margin:0 0 9px}h2{font-size:23px;line-height:1.25;overflow-wrap:anywhere}h3{font-size:15px;color:var(--gold);font-weight:650}.eyebrow{font-size:11px;letter-spacing:.14em;color:var(--gold);text-transform:uppercase}.muted,small{color:var(--muted)}.filters{display:grid;grid-template-columns:minmax(0,1fr) 170px 200px auto;gap:8px;margin:22px 0 10px}input,select,textarea,button{font:inherit;color:var(--text);padding:11px;border:1px solid #63594c;border-radius:9px;background:#24211e;min-width:0}input,textarea,select{width:100%}button{cursor:pointer;font-weight:600}button:disabled{opacity:.55;cursor:default}button.primary{background:var(--gold);color:#211a12;border-color:var(--gold)}button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,summary:focus-visible,textarea:focus-visible{outline:2px solid var(--gold);outline-offset:3px}.card{border:1px solid var(--line);border-radius:16px;background:var(--panel);padding:22px;margin:16px 0;overflow-wrap:anywhere}.cardhead{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding-bottom:15px;border-bottom:1px solid var(--line)}.state{border:1px solid #766b57;border-radius:20px;padding:4px 10px;color:var(--gold);font-size:12px;white-space:nowrap}.name-state{display:inline-block;border:1px solid #83715a;border-radius:7px;padding:4px 9px;font-size:12px;font-weight:650;line-height:1.5;margin:3px 0 6px;color:var(--gold)}.name-state.pending{border-color:#a77f43;color:#f2ca8d;background:#382b19}.name-state.verified{border-color:#688b74;color:#b9e5c7;background:#23382a}.name-state.neutral{border-color:#625b54;color:var(--muted)}.request-date{color:var(--muted);font-size:12px;margin:8px 0 0}.overview{padding:17px 0 12px;border-bottom:1px solid var(--line)}.overview h3{color:var(--text);font-size:20px;margin-top:4px}.overview .quote{margin-bottom:0}.story{padding:18px 0 2px}.step{border-left:1px solid #7f6c50;padding:0 0 18px 16px;margin-left:4px;position:relative}.step:before{content:'';position:absolute;background:var(--gold);width:7px;height:7px;border-radius:50%;left:-4px;top:8px}.step:last-child{padding-bottom:4px}.quote{white-space:pre-wrap;font-size:16px;color:var(--text);padding:10px 13px;border-radius:8px;background:#25211d}.facts{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin:9px 0}.fact{background:#25211d;padding:10px 12px;border-radius:8px}.fact small{display:block}.evidence{display:flex;flex-wrap:wrap;gap:8px}.evidence button{font-size:13px}.preview{margin-top:8px;max-width:100%}.preview img{max-width:100%;max-height:420px;border-radius:8px;object-fit:contain}.media-summary{margin:12px 0 4px}.media-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(128px,1fr));gap:10px;margin:12px 0}.media-tile{margin:0;padding:8px;border:1px solid var(--line);border-radius:10px;background:#211f1c;min-width:0}.media-tile img{width:100%;height:auto;aspect-ratio:4/5;object-fit:contain;display:block;border-radius:7px;background:#171613}.media-tile button{width:100%;font-size:13px}.media-tile figcaption{margin-top:5px;font-size:12px;color:var(--muted)}.reference-link{padding:8px 10px;margin:7px 0;background:#25211d;border-radius:7px}.kenji-draft{margin:16px 0;border:1px solid var(--line);border-radius:10px;padding:13px;background:#211f1c}.kenji-draft summary{margin-bottom:8px}.kenji-choices{display:grid;gap:6px;margin:10px 0}.kenji-choice{display:flex;align-items:flex-start;gap:8px;font-size:14px}.kenji-choice input{width:auto;margin:6px 0 0}.kenji-draft textarea{min-height:105px;resize:vertical;margin:8px 0}.kenji-draft button{margin:3px 0}.note{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin:12px 0}.note label,.statusfield{display:block;font-size:13px;color:var(--muted)}.note input,.note textarea,.note select,.statusfield select{display:block;margin-top:4px}.wide{grid-column:1/-1}details{margin-top:14px;border-top:1px solid var(--line);padding-top:12px}summary{cursor:pointer;color:var(--gold);font-weight:600}.actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:12px}.statusfield{flex:1;min-width:150px}.alert{color:#f1c5a9;white-space:pre-wrap}.paging{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:20px}.empty{padding:30px 0;color:var(--muted)}[data-matching]{padding:12px 0;border-top:1px solid var(--line)}[data-include-closed]{width:auto} @media(max-width:700px){main{padding:20px 15px 40px}.filters{grid-template-columns:1fr 1fr}.filters input,.filters button{grid-column:1/-1}.card{padding:16px}.cardhead{flex-direction:column;gap:6px}.facts,.note{grid-template-columns:1fr}.actions{align-items:stretch}.actions button{width:100%}}</style><main><div class="eyebrow">MY MMD · Internal only</div><h1>By Your Request</h1>${actor?.role==='owner'?'<p><a href="'+PAGE+'?qa_followups=1">Kenji · ตรวจคำตอบและรูป QA</a></p>':''}<p class="muted">อ่านคำขอของลูกค้า ตั้งแต่ที่มา สิ่งที่ต้องการ หลักฐาน และการตรวจสอบ</p><form id="filters" class="filters"><input id="q" aria-label="ค้นคำขอ" placeholder="ค้นชื่อ Per Rename, ชื่อลูกค้า, โมเดล หรือข้อความ"><select id="status" aria-label="สถานะคำขอ"></select><select id="name-state" aria-label="สถานะชื่อลูกค้า"></select><button id="load" class="primary" type="submit">ค้นหา</button></form><p id="count" class="muted" role="status">${htmlText(initialCount)}</p><p id="error" class="alert" role="alert"></p><div id="list">${initialRequestCards(initial)}</div><nav class="paging" aria-label="หน้ารายการ"><button id="prev" type="button" disabled>ก่อนหน้า</button><small id="page"></small><button id="next" type="button" disabled>ถัดไป</button></nav><script id="request-initial-data" type="application/json">${safeBootstrap(initial)}</script><script>(()=>{const __name=(target,value)=>{Object.defineProperty(target,"name",{value,configurable:true});return target;};(${requestPageClient.toString().replace(/\b__name\d+(?=\s*\()/g, '__name')})();})();\n${applicantMatchingScript}</script></main></html>`;
  return new Response(html, { headers });
}

function requestPageClient() {
  const $ = id => document.getElementById(id);
  const states = {received:'รับคำขอแล้ว',searching:'กำลังค้นหา',needs_more_info:'รอข้อมูลเพิ่มเติม',reviewing:'กำลังตรวจสอบ',closed:'ปิดคำขอ'};
  const nameLabels = {verified_per_rename:'Per Rename ที่ยืนยันแล้ว',line_export_pending:'ชื่อจากไฟล์ LINE · รอยืนยัน',canonical_only:'ชื่อใน Clients · ยังไม่พบ Per Rename',evidence_only:'ชื่อจากบันทึก · ยังไม่เชื่อม Per Rename',unknown:'ยังไม่ทราบชื่อ'};
  const identityLabels = {per_rename:'เชื่อม Clients แล้ว',canonical_only:'ชื่อใน Clients · ยังไม่พบ Per Rename',not_found:'ยังไม่พบชื่อที่ยืนยันได้',unknown:'ยังไม่มีข้อมูลยืนยันตัวตน',conflict:'ข้อมูลตัวตนขัดแย้ง · ต้องตรวจสอบ',unavailable:'ระบบอ่านชื่อลูกค้าไม่พร้อม'};
  const sourceLabels = {my_mmd_liff:'MY MMD · LINE LIFF',owner_job_board:'เปอร์สร้างคำขอจาก Job Board',line_history_import:'LINE OA · ประวัติการสนทนา',line:'LINE',import:'นำเข้าประวัติ',line_oa:'LINE OA'};
  const noteStates = {confirmed:'ยืนยันแล้ว',unverified:'ยังไม่ยืนยัน',unknown:'ไม่ทราบ'};
  const limit = 50;
  let page = 1, loadToken = 0;
  const objectURLs = new Set();
  const mediaPending = [];
  let mediaActive = 0, mediaGeneration = 0, mediaObserver;
  const mediaCallbacks = new Map();
  const node = (tag, text, className) => {
    const el = document.createElement(tag);
    if (text !== undefined && text !== null) el.textContent = text;
    if (className) el.className = className;
    return el;
  };
  const time = value => {
    const date = new Date(value || '');
    return Number.isNaN(date.getTime()) ? 'ไม่ทราบวันเวลา' : new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Bangkok'}).format(date)+' น.';
  };
  const select = (options, value, all) => {
    const el = node('select');
    if (all) {const opt = node('option',all);opt.value='';el.append(opt);}
    for (const [key,label] of Object.entries(options)) {const opt=node('option',label);opt.value=key;el.append(opt);}
    el.value=value;
    return el;
  };
  const input = (placeholder,type='text') => {const el=node('input');el.placeholder=placeholder;el.type=type;return el;};
  const label = (text, control, cls) => {const el=node('label',text,cls);el.append(control);return el;};
  const step = (title, ...children) => {const el=node('section',null,'step');el.append(node('h3',title),...children);return el;};
  const fact = (title,value) => {const el=node('div',null,'fact');el.append(node('small',title),node('div',value||'ไม่ระบุ'));return el;};
  const revokeAll = () => {
    mediaGeneration++;
    mediaObserver?.disconnect();
    mediaCallbacks.clear();
    mediaPending.length=0;
    for(const url of objectURLs)URL.revokeObjectURL(url);
    objectURLs.clear();
  };
  // At most two protected reads at once, only for visible images or explicit
  // clicks; avoid issuing 150 Airtable reads when opening a 50-request list.
  const drainMedia = () => {
    while(mediaActive<2 && mediaPending.length){
      const job=mediaPending.shift();
      if(!job.tile.isConnected||job.generation!==mediaGeneration)continue;
      mediaActive++;
      Promise.resolve(job.run()).finally(()=>{mediaActive--;drainMedia();});
    }
  };
  function evidenceTile(item,id,index) {
    const tile=node('figure',null,'media-tile');
    const button=node('button','โหลดรูป '+(index+1));
    button.type='button';
    const caption=node('figcaption','ภาพที่ผูกกับคำขอ '+(index+1));
    const imageArea=node('div');
    tile.append(imageArea,button,caption);
    const generation=mediaGeneration;
    let queued=false;
    const enqueue=()=>{
      if(queued||generation!==mediaGeneration)return;
      queued=true;button.disabled=true;caption.textContent='กำลังโหลดภาพ…';
      mediaObserver?.unobserve(tile);mediaCallbacks.delete(tile);
      mediaPending.push({tile,generation,run:async()=>{
        try{
          const response=await fetch('/v1/admin/my-mmd/your-request/evidence',{method:'POST',headers:{'content-type':'application/json'},credentials:'same-origin',cache:'no-store',body:JSON.stringify({record_id:item.record_id,evidence_id:id})});
          if(!response.ok||response.redirected)throw Error('เปิดรูปไม่ได้');
          const blob=await response.blob();
          if(!/^image\/(jpeg|png|webp|gif|avif|bmp)$/i.test(blob.type))throw Error('ไฟล์นี้ไม่ใช่รูปที่รองรับ');
          if(!tile.isConnected||generation!==mediaGeneration)return;
          const objectURL=URL.createObjectURL(blob);objectURLs.add(objectURL);
          const image=node('img');image.src=objectURL;image.alt='ภาพอ้างอิงคำขอ '+(index+1);image.decoding='async';
          const open=node('a');open.href=objectURL;open.target='_blank';open.rel='noopener noreferrer';open.append(image);
          image.onerror=()=>{if(generation!==mediaGeneration)return;URL.revokeObjectURL(objectURL);objectURLs.delete(objectURL);imageArea.replaceChildren();button.hidden=false;button.disabled=false;caption.textContent='ภาพเปิดไม่ได้ · กดลองใหม่';};
          imageArea.replaceChildren(open);button.hidden=true;caption.textContent='ภาพจากคำขอ · แตะเพื่อดูเต็ม';
        }catch(e){if(generation===mediaGeneration&&tile.isConnected){caption.textContent='ยังเปิดภาพไม่ได้ · กดลองใหม่';button.disabled=false;}}
        finally{queued=false;}
      }});
      drainMedia();
    };
    button.onclick=enqueue;
    mediaCallbacks.set(tile,enqueue);
    return tile;
  }
  function watchMedia(){
    if(typeof IntersectionObserver!=='function')return; // explicit button remains
    mediaObserver=new IntersectionObserver(entries=>{
      for(const entry of entries)if(entry.isIntersecting)mediaCallbacks.get(entry.target)?.();
    },{rootMargin:'100px'});
    for(const tile of mediaCallbacks.keys())mediaObserver.observe(tile);
  }
  function safeReference(value){
    try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url:null;}catch{return null;}
  }
  function referenceLink(entry){
    const url=safeReference(entry.url);if(!url)return null;
    const div=node('div',null,'reference-link');
    const a=node('a','เปิดต้นทาง · '+url.hostname);
    a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';a.referrerPolicy='no-referrer';
    div.append(a,node('small',entry.source_row?' LINE row '+entry.source_row+' · ยังไม่ยืนยันภาพ':' · ลิงก์อ้างอิง ยังไม่ยืนยันภาพ'));
    return div;
  }
  function kenjiFollowup(item){
    const section=node('details',null,'kenji-draft');section.setAttribute('data-kenji-draft','');
    section.append(node('summary','Kenji · ขอรายละเอียดเพิ่มเติม'));
    section.append(node('p','เลือกเฉพาะข้อมูลที่ยังขาดจากคำขอนี้ เพื่อไม่ถามลูกค้าซ้ำ','muted'));
    const linked=item.display_identity?.state==='verified_per_rename'&&/^rec[A-Za-z0-9]{14}$/.test(item.canonical_client_id||'')&&/^U[0-9a-f]{32}$/i.test(item.line_user_id||'');
    section.append(node('p',linked?'พบตัวตนที่เชื่อมแล้ว · ยังต้องตรวจข้อความก่อนส่ง':'ยังไม่ยืนยันผู้รับสำหรับคำขอนี้ · ห้ามส่งอัตโนมัติ','muted'));
    const choices=node('div',null,'kenji-choices');
    const options=[
      ['photo','รูปหรือ IG/TikTok ของคนที่สนใจ','ขอรูปที่เห็นชัด หรือ IG/TikTok ของคนที่สนใจเพิ่มเติมได้ไหมครับ',!(item.evidence_ids||[]).length&&!safeReference(item.model_social)&&!(item.historical_media?.links||[]).length],
      ['scope','รูปแบบงาน / สิ่งที่ต้องการ','อยากให้ช่วยดูงานลักษณะไหน หรือมีรายละเอียดที่ต้องการเป็นพิเศษไหมครับ',false],
      ['date','วันและเวลา','สะดวกวันไหน ช่วงเวลาไหนครับ',false],
      ['place','สถานที่ / ย่าน','สถานที่หรือย่านที่สะดวกเป็นที่ไหนครับ',false],
      ['budget','งบประมาณรวม','มีงบประมาณรวมที่อยากให้ผมช่วยคัดสรรภายในเท่าไรครับ',false],
      ['count','จำนวนคน / สเปกเพิ่มเติม','ต้องการกี่คน และมีสเปกเพิ่มเติมที่อยากให้ผมช่วยดูไหมครับ',false]
    ];
    const selected=[];
    for(const [key,title,question,checked] of options){
      const control=input('','checkbox');control.checked=checked;control.dataset.followupTopic=key;
      const lbl=node('label',null,'kenji-choice');lbl.append(control,node('span',title));choices.append(lbl);
      selected.push({control,question});
    }
    section.append(choices);
    const draft=node('textarea');draft.rows=5;draft.setAttribute('aria-label','ร่างข้อความ Kenji');draft.setAttribute('data-kenji-text','');
    const copy=node('button','คัดลอกร่างข้อความ');copy.type='button';copy.setAttribute('data-kenji-copy','');
    const status=node('p','ร่างเท่านั้น · ยังไม่ได้ส่ง LINE หรือเปลี่ยนสถานะคำขอ','muted');status.setAttribute('role','status');
    function refresh(){
      const questions=selected.filter(x=>x.control.checked).map(x=>x.question);
      const intro=item.archival?'ผมขอสอบถามเพิ่มเติมครับ ยังสนใจให้ผมช่วยดูคำขอเดิมอยู่ไหมครับ':'ผมขอรายละเอียดเพิ่มเล็กน้อย เพื่อช่วยดูให้ตรงกับที่คุณต้องการครับ';
      draft.value=questions.length?[intro,...questions,'หากรายละเอียดเดิมเปลี่ยนไป แจ้งผมได้เลยครับ'].join('\n\n'):'';
      copy.disabled=!draft.value.trim();
    }
    for(const x of selected)x.control.onchange=refresh;
    draft.oninput=()=>{copy.disabled=!draft.value.trim();};
    copy.onclick=async()=>{
      try{await navigator.clipboard.writeText(draft.value);status.textContent='คัดลอกร่างแล้ว · ยังไม่ได้ส่ง';}
      catch{draft.focus();draft.select();status.textContent='เลือกข้อความแล้ว · คัดลอกได้จากช่องร่าง';}
    };
    section.append(draft,copy,status);refresh();
    return section;
  }
  function render(item) {
    const card=node('article',null,'card');
    const identity=item.customer_identity||{};
    const provenance=item.historical_provenance||{};
    const notes=Array.isArray(item.identity_evidence)?item.identity_evidence:[];
    const display=item.display_identity||{name:null,state:'unknown'};
    const title=display.name||'ยังไม่ทราบชื่อลูกค้า';
    const head=node('div',null,'cardhead'), titleBox=node('div');
    titleBox.append(node('div','ลูกค้า · CUSTOMER','eyebrow'),node('h2',title));
    const tone=display.state==='verified_per_rename'?'verified':display.state==='line_export_pending'?'pending':'neutral';
    const identityBadge=node('span',nameLabels[display.state]||nameLabels.unknown,'name-state '+tone);
    titleBox.append(identityBadge);
    if(display.state==='line_export_pending') titleBox.append(node('p','ชื่อจากหลักฐานต้นทาง · ยังไม่ยืนยันตัวตน และไม่ได้ผูกบัญชีด้วยชื่อนี้','muted'));
    if(identity.state==='conflict'||identity.state==='unavailable') titleBox.append(node('p',identityLabels[identity.state],'alert'));
    else if(display.state!=='line_export_pending')titleBox.append(node('p',identityLabels[identity.state]||identityLabels.unknown,'muted'));
    if(display.export_display_name&&title!==display.export_display_name) titleBox.append(node('p','ชื่อเดิมในไฟล์ LINE: '+display.export_display_name,'muted'));
    const origin=sourceLabels[item.source]||sourceLabels[item.original_channel]||item.source||'ไม่ระบุช่องทาง';
    titleBox.append(node('p',time(provenance.conversation_date||item.created_at)+' · '+origin,'request-date'));
    head.append(titleBox,node('span',states[item.status]||item.status,'state'));
    card.append(head);
    const overview=node('div',null,'overview');
    overview.append(node('div','คำขอของลูกค้า','eyebrow'),node('h3',item.model_name||'สอบถาม / ยังไม่ระบุชื่อโมเดล'));
    const originalQuote=provenance.query||item.reason;
    if(originalQuote&&!item.sourcing)overview.append(node('p',originalQuote,'quote'));
    if(item.sourcing) {
      const facts=node('div',null,'facts');
      facts.append(fact('สเปก',item.sourcing.spec),fact('งบรวม',item.sourcing.budget.toLocaleString('th-TH')+' บาท'),fact('วันเวลา (ไทย)',time(item.sourcing.start)),fact('ย่าน / หมายเหตุ',item.sourcing.area));
      overview.append(facts);
      if(originalQuote){const original=node('details'), summary=node('summary','อ่านข้อความคำขอต้นฉบับ');original.append(summary,node('p',originalQuote,'quote'));overview.append(original);}
    }else if(!originalQuote)overview.append(node('p','ยังไม่มีข้อความต้นฉบับ','muted'));
    card.append(overview);
    const story=node('div',null,'story');
    const originText=node('div');
    originText.append(node('p',time(provenance.conversation_date||item.created_at)+' · '+origin));
    if(provenance.source_ref)originText.append(node('small','อ้างอิงต้นทาง: '+provenance.source_ref));
    story.append(step('01 · ที่มาของคำขอ',originText));
    const ask=node('div');
    const worldLabels={public:'Curated Models',private:'SĪGIL',unknown:'ยังไม่ระบุ'};
    ask.append(node('p','ประเภทคำขอ: '+(item.sourcing?'หาโมเดลตามสเปก':item.archival?'คำขอจากประวัติ LINE':'คำขอสอบถามโมเดล')));
    if(item.audience)ask.append(node('p','กลุ่มบริการ: '+(worldLabels[item.audience]||'ยังไม่ระบุ'),'muted'));
    if(item.model_social) {
      const p=node('p','Social: ');
      try {const url=new URL(item.model_social);if(url.protocol!=='https:')throw Error();const a=node('a',item.model_social);a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';p.append(a);}catch{p.append(document.createTextNode(item.model_social));}
      ask.append(p);
    }
    story.append(step('02 · ข้อมูลประกอบคำขอ',ask));
    const media=node('div');
    const ids=Array.isArray(item.evidence_ids)?item.evidence_ids:[];
    const history=item.historical_media||{};
    const links=Array.isArray(history.links)?history.links:[];
    if(ids.length){
      media.append(node('p','ภาพที่ผูกกับคำขอ '+ids.length+' รายการ · โหลดเมื่อเลื่อนถึง','muted'));
      const gallery=node('div',null,'media-grid');
      for(const [i,id] of ids.entries())gallery.append(evidenceTile(item,id,i));
      media.append(gallery);
    }
    if(history.missing_images||item.missing_original)media.append(node('p','ภาพจากประวัติ LINE: ไม่มีไฟล์ต้นฉบับในข้อมูลที่นำเข้า','alert'));
    if(links.length){
      media.append(node('p','ลิงก์ต้นทางจากบทสนทนา · ไม่ใช่ภาพที่ยืนยันแล้ว','muted'));
      for(const entry of links){const link=referenceLink(entry);if(link)media.append(link);}
    }
    if(!ids.length&&!links.length&&!history.missing_images&&!item.missing_original)media.append(node('p','ยังไม่มีไฟล์ภาพที่ผูกกับคำขอ','muted'));
    story.append(step('03 · รูป / หลักฐาน',media));
    const follow=node('div');
    if(!notes.length)follow.append(node('p','ยังไม่มีบันทึกตรวจสอบตัวตนหรือที่มาเพิ่มเติม','muted'));
    for(const note of [...notes].sort((a,b)=>(Date.parse(a.conversation_date)||0)-(Date.parse(b.conversation_date)||0))){
      const event=node('div',null,'fact');
      event.append(node('strong',(note.name||'ไม่ระบุชื่อ')+' · '+(noteStates[note.verification_state]||'ไม่ทราบ')),node('p',time(note.conversation_date),'muted'));
      if(note.quote)event.append(node('p',note.quote,'quote'));
      if(note.source)event.append(node('small','อ้างอิง: '+note.source));
      if(note.noted_at)event.append(node('small','บันทึก: '+time(note.noted_at)));
      follow.append(event);
    }
    story.append(step('04 · ประวัติการตรวจสอบ',follow));card.append(story);
    if(item.status!=='closed')card.append(kenjiFollowup(item));
    if(item.source_job_id){
      const link=node('a','เปิดงานใน Job Board');link.href='/internal/admin/jobs/job-board?job_id='+encodeURIComponent(item.source_job_id);card.append(link);
    }
    if(item.sourcing&&!item.source_job_id){
      const section=node('section');section.setAttribute('data-matching','');section.dataset.record=item.record_id;section.dataset.audience=item.audience||'';section.dataset.sourceJob=item.source_job_id||'';
      section.dataset.curatedSource=JSON.stringify({spec:item.sourcing.spec,budget:item.sourcing.budget,start:item.sourcing.start,area:item.sourcing.area});
      const checkbox=input('','checkbox');checkbox.setAttribute('data-include-closed','');
      const lbl=node('label');lbl.append(checkbox,document.createTextNode(' รวมโปรไฟล์เก่าที่เคยยินยอมให้คัดสรรและเสนอแก่ลูกค้า'));
      const b=node('button','จับคู่ผู้สมัคร');b.type='button';b.setAttribute('data-start','');
      const panel=node('div');panel.setAttribute('data-panel','');section.append(lbl,node('div'),b,panel);card.append(section);
    }
    if(item.audience==='public'&&item.canonical_client_id&&!item.source_job_id){
      const section=node('section');section.setAttribute('data-curated-manage','');section.dataset.record=item.record_id;section.dataset.audience='public';section.dataset.sourceJob=item.source_job_id||'';
      const b=node('button','Presentation · ผลการเลือก');b.type='button';b.setAttribute('data-presentation-manage','');
      const panel=node('div');panel.setAttribute('data-curated-panel','');section.append(b,panel);card.append(section);
    }
    const details=node('details'), summary=node('summary','บันทึกเพิ่มเติม / ข้อมูลอ้างอิง');
    const refs=node('p','Request ID: '+item.request_id+' · Client ID: '+(item.canonical_client_id||'ยังไม่เชื่อม'),'muted');
    const form=node('div',null,'note');
    const name=input('ชื่อจากบทสนทนา'),source=input('LINE row/message หรือแหล่งอ้างอิง'),date=input('','datetime-local'),verification=select(noteStates,'unknown'),quoteInput=node('textarea');
    quoteInput.rows=3;quoteInput.placeholder='ข้อความอ้างอิงตามต้นฉบับ';
    form.append(label('ชื่อที่พบ',name),label('แหล่งที่มา',source),label('วันเวลาจากบทสนทนา (ไทย)',date),label('การยืนยัน',verification),label('ข้อความอ้างอิง',quoteInput,'wide'));
    details.append(summary,refs,form);card.append(details);
    const actions=node('div',null,'actions'), status=select(states,item.status), save=node('button','บันทึก','primary'), message=node('p',null,'alert');message.setAttribute('role','status');
    save.type='button';actions.append(label('สถานะปัจจุบัน',status,'statusfield'),save);card.append(actions,message);
    save.onclick=async()=>{
      const hasNote=Boolean(name.value.trim()||source.value.trim()||date.value||quoteInput.value.trim()||verification.value!=='unknown');
      if(hasNote&&(!source.value.trim()||!date.value)){details.open=true;message.textContent='กรุณาระบุแหล่งอ้างอิงและวันเวลาของบทสนทนาให้ครบ';return;}
      if(!hasNote&&status.value===item.status){message.textContent='ยังไม่มีการเปลี่ยนแปลง';return;}
      const body={record_id:item.record_id};
      if(status.value!==item.status)body.status=status.value;
      if(hasNote)body.identity_note={name:name.value,source:source.value,conversation_date:new Date(date.value+'+07:00').toISOString(),verification_state:verification.value,quote:quoteInput.value};
      save.disabled=true;message.textContent='กำลังบันทึก…';
      try {const r=await fetch('/v1/admin/my-mmd/your-request',{method:'POST',headers:{'content-type':'application/json'},credentials:'same-origin',body:JSON.stringify(body)});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'บันทึกไม่สำเร็จ');await load();}
      catch(e){message.textContent='บันทึกไม่สำเร็จ: '+e.message;}finally{save.disabled=false;}
    };
    return card;
  }
  async function load(initial) {
    const token=++loadToken;
    $('load').disabled=true;$('error').textContent='';$('count').textContent='กำลังโหลดรายการ…';
    try{
      const u=new URL('/v1/admin/my-mmd/your-request',location.origin);
      u.searchParams.set('page',page);u.searchParams.set('limit',limit);
      if($('q').value.trim())u.searchParams.set('q',$('q').value.trim());
      if($('status').value)u.searchParams.set('status',$('status').value);
      if($('name-state').value)u.searchParams.set('name_state',$('name-state').value);
      let d=initial;
      if(!d){
        const r=await fetch(u,{credentials:'same-origin',cache:'no-store'});
        if(r.redirected||r.status===401||r.status===403)throw Error('กรุณาเข้าสู่ระบบ Admin อีกครั้ง');
        d=await r.json().catch(()=>null);
        if(!r.ok||!d)throw Error(d?.error||'โหลดรายการไม่สำเร็จ');
      }
      if(token!==loadToken)return;
      if(d.ok!==true)throw Error(d.error==='REQUEST_QUEUE_RATE_LIMIT'?'Airtable จำกัดจำนวนคำขอชั่วคราว กรุณากดค้นหาอีกครั้ง':d.error||'โหลดรายการไม่สำเร็จ');
      if(!Array.isArray(d.items)||!Number.isFinite(d.total))throw Error('ข้อมูลคำขอไม่ครบ กรุณากดค้นหาอีกครั้ง');
      if(!d.items.length&&page>1){page--;return load();}
      revokeAll();$('list').replaceChildren(...d.items.map(render));watchMedia();
      if(!d.items.length)$('list').append(node('p','ไม่พบคำขอตามเงื่อนไข','empty'));
      $('count').textContent='พบ '+d.total.toLocaleString('th-TH')+' คำขอ · เรียงจากล่าสุด';
      $('page').textContent='หน้า '+page+' / '+Math.max(1,Math.ceil(d.total/limit));
      $('prev').disabled=page===1;$('next').disabled=!d.has_more;
    }catch(e){if(token===loadToken){$('count').textContent='';$('error').textContent=e.message||'โหลดรายการไม่สำเร็จ';}}finally{if(token===loadToken)$('load').disabled=false;}
  }
  $('status').replaceWith(Object.assign(select(states,'','ทุกสถานะคำขอ'),{id:'status'}));
  $('name-state').replaceWith(Object.assign(select(nameLabels,'','ทุกสถานะชื่อ'),{id:'name-state'}));
  $('filters').onsubmit=e=>{e.preventDefault();page=1;load();};
  $('prev').onclick=()=>{if(page>1){page--;load();}};
  $('next').onclick=()=>{page++;load();};
  window.addEventListener('pagehide',revokeAll);
  let initial;
  try { initial=JSON.parse($('request-initial-data')?.textContent||'null'); } catch {}
  $('q').value=(new URLSearchParams(location.search).get('q')||'').slice(0,160);
  load(initial);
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
    if(item.source_job_id&&(!Array.isArray(body.source_job_ids)||!body.source_job_ids.length||body.source_job_ids.length>12||body.source_job_ids.some(id=>id!==item.source_job_id)))return json({ok:false,error:"REQUEST_JOB_MISMATCH"},409);
    return json({ok:true,source_job_id:item.source_job_id});
  }catch(error){return json({ok:false,error:"REQUEST_AUTHORITY_UNAVAILABLE"},error.status===404?404:503);}
}
