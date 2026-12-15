import test from 'node:test';
import assert from 'node:assert/strict';
import { handleByYourRequestAdmin, isByYourRequestAdminApi, isByYourRequestAdminPage } from './src/by-your-request-admin.js';
import { verifyByYourRequestBrowser } from '../scripts/admin-by-your-request-browser-proof.mjs';

const payload = (extra = {}) => ({ schema: 'mmd_customer_request_v1', request_id: 'req_abcdefghijkl', request_type: 'your_request', canonical_client_id: 'recClientA', line_user_id: 'U12345678901234567890123456789012', created_at: '2026-11-02T01:00:00.000Z', status: 'received', model: { display_name: 'โมเดลทดสอบ', social: 'https://instagram.com/example', reason: 'ถามว่ารับงานไหม', audience: 'public' }, evidence_ids: [], ...extra });
function env(record) { return { AIRTABLE_API_KEY: 'key', AIRTABLE_BASE_ID: 'app', MEMBER_PAGES_REQUESTS: { async fetch() { return Response.json({ ok: true }); } }, AIRTABLE_HTTP: { async fetch(url, init = {}) { if (init.method === 'PATCH') { record.fields = { ...record.fields, ...JSON.parse(init.body).fields }; return Response.json({ id: record.id, fields: record.fields }); } if (String(url).endsWith('/' + record.id)) return Response.json(record); return Response.json({ records: [record] }); } } }; }
const actor = { id: 'admin-1', role: 'owner' };

test('routes the dedicated page and API separately', () => { assert.equal(isByYourRequestAdminPage('/internal/admin/my-mmd/your-request', 'GET'), true); assert.equal(isByYourRequestAdminApi('/v1/admin/my-mmd/your-request', 'GET'), true); assert.equal(isByYourRequestAdminApi('/v1/admin/my-mmd/your-request/evidence', 'POST'), true); });
test('admin recovery inspection returns coordinator state instead of discarding it', async () => { const record = { id: 'recRequest1', fields: { source: 'my_mmd_liff', intent: 'your_request', payload_json: JSON.stringify(payload()) } }; const response = await handleByYourRequestAdmin(new Request('https://admin.test/v1/admin/my-mmd/your-request', { method: 'POST', headers: { origin: 'https://admin.test', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'inspect', record_id: record.id }) }), { ...env(record), MEMBER_PAGES_REQUESTS: { async fetch() { return Response.json({ ok: true, lease: { operation_id: 'op-1', status: 'uncertain', mutation_fingerprint: 'fp-1' } }); } } }, actor); const body = await response.json(); assert.equal(response.status, 200); assert.equal(body.lease.operation_id, 'op-1'); assert.equal(body.lease.mutation_fingerprint, 'fp-1'); });
test('lists only MY MMD your-request records and preserves unknown identity', async () => { const record = { id: 'recRequest1', fields: { source: 'my_mmd_liff', intent: 'your_request', payload_json: JSON.stringify(payload({ missing_original: true })) } }; const response = await handleByYourRequestAdmin(new Request('https://admin.test/v1/admin/my-mmd/your-request?q=โมเดล'), env(record), actor); const body = await response.json(); assert.equal(response.status, 200); assert.equal(body.items.length, 1); assert.equal(body.items[0].missing_original, true); assert.equal(body.items[0].identity_evidence.length, 0); });
test('status and exact-provenance identity notes are persisted without auto-merging identity', async () => { const record = { id: 'recRequest1', fields: { source: 'my_mmd_liff', intent: 'your_request', payload_json: JSON.stringify(payload()) } }; const response = await handleByYourRequestAdmin(new Request('https://admin.test/v1/admin/my-mmd/your-request', { method: 'POST', headers: { origin: 'https://admin.test', 'content-type': 'application/json' }, body: JSON.stringify({ record_id: record.id, status: 'reviewing', identity_note: { name: 'คุณ A', source: 'LINE export row 410, message 324', conversation_date: '2025-07-28T14:36:00Z', verification_state: 'unverified', quote: 'คนนี้อยู่ในโมนี้มั้ยครับ' } }) }), env(record), actor); const body = await response.json(); assert.equal(response.status, 200); assert.equal(body.item.status, 'reviewing'); assert.equal(record.fields.status, 'processing'); assert.equal(body.identity_evidence[0].source, 'LINE export row 410, message 324'); assert.equal(body.identity_evidence[0].verification_state, 'unverified'); });
test('rejects identity notes without exact provenance', async () => { const record = { id: 'recRequest1', fields: { source: 'my_mmd_liff', intent: 'your_request', payload_json: JSON.stringify(payload()) } }; const response = await handleByYourRequestAdmin(new Request('https://admin.test/v1/admin/my-mmd/your-request', { method: 'POST', headers: { origin: 'https://admin.test', 'content-type': 'application/json' }, body: JSON.stringify({ record_id: record.id, identity_note: { name: 'guess', verification_state: 'confirmed' } }) }), env(record), actor); assert.equal(response.status, 400); });


const clientId = 'rec12345678901234';
const clientId2 = 'rec22345678901234';
const lineUserId = 'U12345678901234567890123456789012';
const otherLineId = 'U22345678901234567890123456789012';
const requestRow = (id, extra) => ({ id, fields: { source: 'my_mmd_liff', intent: 'your_request', payload_json: JSON.stringify(payload(extra)) } });
const indexRow = (name, client = clientId, line = lineUserId) => ({ id: 'recIndex', fields: { identity_key: 'line_ofc_per_rename:fixture', source_type: 'line_ofc_staging', resolution_status: 'linked', session_lookup_status: 'canonical_ready', preferred_name: name, line_user_id: line, linked_client: [client] } });
function storyEnv(records, index, clients, unavailable = false) {
  const calls = [];
  return { calls, AIRTABLE_API_KEY: 'key', AIRTABLE_BASE_ID: 'app', AIRTABLE_HTTP: { async fetch(url, init = {}) {
    calls.push({url:String(url), method:init.method || 'GET'});
    const path = new URL(url).pathname;
    if(path.endsWith('/tblwn6I9VWie5d7Ui')) return unavailable ? Response.json({}, {status:503}) : Response.json({records:index});
    if(path.endsWith('/tblVv58TCbwh5j1fS')) return Response.json({records:clients});
    return Response.json({records});
  }} };
}
async function listStory(e, query = '') {
  const response = await handleByYourRequestAdmin(new Request('https://admin.test/v1/admin/my-mmd/your-request'+query), e, actor);
  assert.equal(response.status, 200);
  return response.json();
}
test('shows Per Rename without its date suffix and preserves searchable raw identity', async () => {
  const row = requestRow('recRequest1', {canonical_client_id:clientId,line_user_id:lineUserId});
  const e = storyEnv([row], [indexRow('คุณทดสอบ 8 สค 68')], [{id:clientId,fields:{'Client Name':'Canonical fixture','LINE User ID':lineUserId}}]);
  const body = await listStory(e,'?q='+encodeURIComponent('คุณทดสอบ 8 สค 68'));
  assert.equal(body.total,1);
  assert.equal(body.items[0].customer_identity.per_rename,'คุณทดสอบ 8 สค 68');
  assert.equal(body.items[0].customer_identity.state,'per_rename');
  assert.equal(body.items[0].customer_identity.source,'line_ofc_per_rename_linked_client');
  assert.equal(body.items[0].display_identity.state,'verified_per_rename');
  assert.equal(body.items[0].display_identity.name,'คุณทดสอบ');
  assert.ok(e.calls.every(call=>call.method==='GET'));
  assert.equal(e.calls.filter(call=>call.url.includes('tblwn6I9VWie5d7Ui')).length,1);
});
test('matches LINE-only identity only when canonical link is unique and verified', async () => {
  const row = requestRow('recRequest1', {canonical_client_id:null,line_user_id:lineUserId});
  const body = await listStory(storyEnv([row], [indexRow('คุณทดสอบ')], [{id:clientId,fields:{'Client Name':'Canonical fixture','LINE User ID':lineUserId}}]));
  assert.equal(body.items[0].customer_identity.per_rename,'คุณทดสอบ');
  assert.equal(body.items[0].canonical_client_id,null);
});
test('does not display Per Rename or Clients name for contradictory stable identity', async () => {
  const row = requestRow('recRequest1', {canonical_client_id:clientId,line_user_id:lineUserId});
  const e = storyEnv([row], [indexRow('Wrong identity',clientId2,lineUserId),indexRow('Another wrong identity',clientId,otherLineId)], []);
  const body = await listStory(e);
  assert.equal(body.items[0].customer_identity.state,'conflict');
  assert.equal(body.items[0].customer_identity.per_rename,null);
  assert.equal(body.items[0].customer_identity.client_name,null);
});
test('canonical client fallback is not represented as Per Rename', async () => {
  const row = requestRow('recRequest1', {canonical_client_id:clientId,line_user_id:lineUserId});
  const body = await listStory(storyEnv([row], [], [{id:clientId,fields:{'Client Name':'Canonical fixture','LINE User ID':lineUserId}}]));
  assert.equal(body.items[0].customer_identity.state,'canonical_only');
  assert.equal(body.items[0].customer_identity.client_name,'Canonical fixture');
  assert.equal(body.items[0].customer_identity.per_rename,null);
});
test('canonical LINE mismatch is visible rather than returning a misleading name', async () => {
  const row = requestRow('recRequest1', {canonical_client_id:clientId,line_user_id:lineUserId});
  const body = await listStory(storyEnv([row], [indexRow('Wrong client')], [{id:clientId,fields:{'Client Name':'Wrong','LINE User ID':otherLineId}}]));
  assert.equal(body.items[0].customer_identity.state,'conflict');
  assert.equal(body.items[0].customer_identity.per_rename,null);
});
test('historical source, quote, filename label and missing evidence survive without identity binding', async () => {
  const row = requestRow('recArchive', {source:'line_history_import', original_channel:'line_oa', archival:true,canonical_client_id:null,line_user_id:null,missing_original:true, created_at:'2025-07-28T12:36:15Z',historical_provenance:{source_ref:'410_20240214_20260724_ชื่อทดสอบ 8 สค 68.csv row 324-328',conversation_date:'2025-07-28T12:36:15Z',query:'ข้อความต้นฉบับ'}});
  const e=storyEnv([row],[],[]);
  const body=await listStory(e,'?q='+encodeURIComponent('ชื่อทดสอบ'));
  assert.equal(body.items[0].customer_identity.state,'unknown');
  assert.equal(body.items[0].customer_identity.per_rename,null);
  assert.equal(body.items[0].historical_provenance.export_name_hint,'ชื่อทดสอบ 8 สค 68');
  assert.deepEqual(body.items[0].display_identity,{name:'ชื่อทดสอบ',state:'line_export_pending',source:'historical_provenance.source_ref',export_name:'ชื่อทดสอบ 8 สค 68',export_display_name:'ชื่อทดสอบ'});
  assert.equal(body.items[0].historical_provenance.query,'ข้อความต้นฉบับ');
  assert.equal(body.items[0].historical_provenance.conversation_date,'2025-07-28T12:36:15Z');
  assert.equal(body.items[0].missing_original,true);
  assert.equal(e.calls.length,1);
});
test('list remains readable when identity index is unavailable, with explicit state and newest-first pagination', async () => {
  const older=requestRow('recOld',{canonical_client_id:clientId,created_at:'2025-01-01T00:00:00Z'});
  const recent=requestRow('recRecent',{canonical_client_id:clientId,created_at:'2026-12-14T00:00:00Z'});
  const e=storyEnv([older,recent],[],[],true);
  const body=await listStory(e,'?limit=1');
  assert.equal(body.items[0].record_id,'recRecent');
  assert.equal(body.items[0].customer_identity.state,'unavailable');
  assert.equal(body.total,2);
  assert.equal(body.has_more,true);
  assert.equal((await listStory(e,'?limit=1&page=2')).items[0].record_id,'recOld');
});
test('existing admin page renders narrative sections and preserves applicant matching hook', async () => {
  const response=await handleByYourRequestAdmin(new Request('https://admin.test/internal/admin/my-mmd/your-request'),{},actor);
  const html=await response.text();
  assert.equal(response.headers.get('cache-control'),'no-store, private');
  for (const text of ['Per Rename','ที่มาของคำขอ','คำขอของลูกค้า','รูป / หลักฐาน','ประวัติการตรวจสอบ','data-matching','data-start','ยังไม่ยืนยันตัวตน']) assert.ok(html.includes(text),text);
  const script=html.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(()=>new Function(script));
});


test('normal browsing resolves only visible client IDs; name search still finds other pages', async () => {
  const recent = requestRow('recRecent', {canonical_client_id:clientId,line_user_id:lineUserId,created_at:'2026-12-14T00:00:00Z'});
  const older = requestRow('recOlder', {canonical_client_id:clientId2,line_user_id:otherLineId,created_at:'2026-12-13T00:00:00Z'});
  const e=storyEnv([older,recent],[indexRow('ชื่อคนแรก'),indexRow('ชื่อคนที่สอง',clientId2,otherLineId)],[{id:clientId,fields:{'Client Name':'First','LINE User ID':lineUserId}},{id:clientId2,fields:{'Client Name':'Second','LINE User ID':otherLineId}}]);
  const first=await listStory(e,'?limit=1');
  assert.equal(first.total,2);
  assert.equal(first.items[0].customer_identity.per_rename,'ชื่อคนแรก');
  const read=e.calls.find(call=>new URL(call.url).pathname.endsWith('/tblVv58TCbwh5j1fS'));
  const formula=new URL(read.url).searchParams.get('filterByFormula');
  assert.ok(formula.includes(clientId));
  assert.ok(!formula.includes(clientId2));
  const found=await listStory(e,'?limit=1&q='+encodeURIComponent('ชื่อคนที่สอง'));
  assert.equal(found.total,1);
  assert.equal(found.items[0].customer_identity.per_rename,'ชื่อคนที่สอง');
});


test('all 46 imported LINE requests show original filename names on the first 50-row page without identity lookup or writes', async () => {
  const rows = Array.from({length:46}, (_,i)=>requestRow('recHistorical'+i, {
    source:'line_history_import',original_channel:'line_oa',archival:true,
    canonical_client_id:null,line_user_id:null,
    historical_provenance:{source_ref:(i+1)+'_20240101_20261025_ชื่อทดสอบ '+i+'.csv parsed CSV row 12',conversation_date:'2026-10-20T00:00:00Z',query:'สอบถามโมเดล'},
    identity_evidence:i===0?[{name:'ชื่อจากบันทึก',verification_state:'confirmed',source:'LINE message',conversation_date:'2026-10-20T00:00:00Z'}]:[]
  }));
  // Even an identical authoritative name is not permission to match a request
  // lacking a stable LINE or canonical ID.
  const e=storyEnv(rows,[indexRow('ชื่อทดสอบ 0')],[{id:clientId,fields:{'Client Name':'ชื่อทดสอบ 0','LINE User ID':lineUserId}}]);
  const body=await listStory(e,'?limit=50');
  assert.equal(body.total,46);
  assert.equal(body.items.length,46);
  assert.equal(body.has_more,false);
  for(const item of body.items){
    assert.equal(item.display_identity.state,'line_export_pending');
    assert.equal(item.display_identity.name,item.historical_provenance.export_name_hint);
    assert.equal(item.customer_identity.per_rename,null);
    assert.equal(item.canonical_client_id,null);
  }
  assert.equal(e.calls.length,1);
  assert.equal(e.calls[0].method,'GET');
  assert.equal((await listStory(e,'?limit=50&name_state=line_export_pending')).total,46);
  assert.equal((await listStory(e,'?limit=50&name_state=verified_per_rename')).total,0);
  assert.ok(e.calls.every(call=>call.method==='GET' && new URL(call.url).pathname.endsWith('/MMD%20%E2%80%94%20Console%20Inbox')));
});
test('name-state filter distinguishes verified Per Rename from historical name even when texts are identical', async () => {
  const pending=requestRow('recHistory',{source:'line_history_import',archival:true,canonical_client_id:null,line_user_id:null,historical_provenance:{source_ref:'1_20240101_20261025_ชื่อเดียวกัน.csv row 12',query:'สอบถาม',conversation_date:'2026-10-20T00:00:00Z'}});
  const verified=requestRow('recVerified',{canonical_client_id:clientId,line_user_id:lineUserId});
  const e=storyEnv([pending,verified],[indexRow('ชื่อเดียวกัน')],[{id:clientId,fields:{'Client Name':'ชื่อเดียวกัน','LINE User ID':lineUserId}}]);
  const result=await listStory(e,'?name_state=verified_per_rename');
  assert.equal(result.total,1);
  assert.equal(result.items[0].record_id,'recVerified');
  const archive=await listStory(e,'?name_state=line_export_pending');
  assert.equal(archive.total,1);
  assert.equal(archive.items[0].record_id,'recHistory');
  assert.equal(archive.items[0].display_identity.name,result.items[0].display_identity.name);
  assert.equal(archive.items[0].canonical_client_id,null);
  assert.ok(e.calls.every(call=>call.method==='GET'));
});
test('admin HTML has distinct customer name statuses and a 50-row default page', async () => {
  const r=await handleByYourRequestAdmin(new Request('https://admin.test/internal/admin/my-mmd/your-request'),{},actor);
  const html=await r.text();
  for(const expected of ['ชื่อจากไฟล์ LINE · รอยืนยัน','Per Rename ที่ยืนยันแล้ว','id="name-state"','const limit = 50','name-state.pending','name-state.verified']) assert.ok(html.includes(expected),expected);
});


test('inbox read filters request namespace at Airtable rather than paging all note_only rows', async () => {
  const rows=Array.from({length:46},(_,i)=>requestRow('recArchive'+i,{
    source:'line_history_import',original_channel:'line_oa',archival:true,
    canonical_client_id:null,line_user_id:null,
    historical_provenance:{source_ref:(i+1)+'_20240101_20261025_ชื่อทดสอบ '+i+'.csv row 12',conversation_date:'2026-10-20T00:00:00Z',query:'ข้อความต้นฉบับ '+i}
  }));
  const e=storyEnv(rows,[],[]);
  const originalFetch=e.AIRTABLE_HTTP.fetch;
  e.AIRTABLE_HTTP.fetch=async(url,init)=>{
    const u=new URL(url);
    const formula=u.searchParams.get('filterByFormula')||'';
    if(!formula.includes('FIND("mmd_customer_request_v1",{payload_json}&"")>0')||!formula.includes('FIND("your_request",{payload_json}&"")>0')) return Response.json({error:'SIMULATED_BROAD_QUEUE_RATE_LIMIT'},{status:429});
    assert.deepEqual(u.searchParams.getAll('fields[]'),['payload_json']);
    return originalFetch(url,init);
  };
  const body=await listStory(e,'?limit=50');
  assert.equal(body.total,46);
  assert.equal(body.items.length,46);
  assert.equal(e.calls.length,1);
  assert.ok(body.items.every(item=>item.display_identity.state==='line_export_pending'));
});

test('authenticated initial page renders all 46 historical names and actual messages without JavaScript', async () => {
  const rows=Array.from({length:46},(_,i)=>requestRow('recInitial'+i,{
    source:'line_history_import',archival:true,canonical_client_id:null,line_user_id:null,
    historical_provenance:{source_ref:(i+1)+'_20240101_20261025_ชื่อทดสอบ '+i+'.csv row 12',conversation_date:'2026-10-20T00:00:00Z',query:'ข้อความต้นฉบับ '+i+' <script>alert(1)</script>'}
  }));
  const e=storyEnv(rows,[],[]);
  const r=await handleByYourRequestAdmin(new Request('https://admin.test/internal/admin/my-mmd/your-request'),e,actor);
  assert.equal(r.status,200);
  assert.equal(r.headers.get('cache-control'),'no-store, private');
  const html=await r.text();
  const fallback=html.match(/<div id="list">([\s\S]*?)<\/div><nav class="paging"/)[1];
  assert.equal((fallback.match(/data-initial-request/g)||[]).length,46);
  assert.ok(fallback.includes('ชื่อทดสอบ 45'));
  assert.ok(fallback.includes('ข้อความต้นฉบับ 45 &lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(fallback.includes('ชื่อจากไฟล์ LINE · รอยืนยัน'));
  assert.ok(!fallback.includes('<script>alert(1)</script>'));
  const raw=html.match(/<script id="request-initial-data" type="application\/json">([\s\S]*?)<\/script>/)[1];
  assert.ok(!raw.includes('<'));
  const initial=JSON.parse(raw);
  assert.equal(initial.total,46);
  assert.equal(initial.items.length,46);
  assert.ok(initial.items.some(item=>item.historical_provenance.query==='ข้อความต้นฉบับ 45 <script>alert(1)</script>'));
  assert.equal(e.calls.length,1);
  assert.ok(e.calls.every(call=>call.method==='GET'));
  assert.doesNotThrow(()=>new Function(html.match(/<script>([\s\S]*)<\/script>/)[1]));
});

test('initial page and API make rate-limiting explicit instead of displaying an empty request queue', async () => {
  const e={AIRTABLE_API_KEY:'mock',AIRTABLE_BASE_ID:'appMock',AIRTABLE_HTTP:{fetch:async()=>Response.json({error:'RATE_LIMITED'},{status:429})}};
  const api=await handleByYourRequestAdmin(new Request('https://admin.test/v1/admin/my-mmd/your-request'),e,actor);
  assert.equal(api.status,503);
  assert.equal((await api.json()).error,'REQUEST_QUEUE_RATE_LIMIT');
  const r=await handleByYourRequestAdmin(new Request('https://admin.test/internal/admin/my-mmd/your-request'),e,actor);
  const html=await r.text();
  assert.ok(html.includes('ไม่สามารถโหลดคำขอจาก Airtable ได้'));
  assert.ok(html.includes('REQUEST_QUEUE_RATE_LIMIT'));
  assert.ok(!html.includes('data-initial-request><'));
});

test('unauthenticated initial page and authenticated HEAD do not read or expose customer messages', async () => {
  let reads=0;
  const e={AIRTABLE_API_KEY:'mock',AIRTABLE_BASE_ID:'appMock',AIRTABLE_HTTP:{fetch:async()=>{reads++;return Response.json({records:[]});}}};
  const unauth=await handleByYourRequestAdmin(new Request('https://admin.test/internal/admin/my-mmd/your-request'),e,null);
  assert.equal(unauth.status,401);
  assert.equal(reads,0);
  const head=await handleByYourRequestAdmin(new Request('https://admin.test/internal/admin/my-mmd/your-request',{method:'HEAD'}),e,actor);
  assert.equal(head.status,200);
  assert.equal(await head.text(),'');
  assert.equal(reads,0);
});

test('compiled authenticated request page links its Job Board-origin request without duplicating matching or Presentation controls', async t => {
  const { build } = await import('esbuild');
  const { fileURLToPath } = await import('node:url');
  const { createCredentialBoundAdminSession } = await import('./src/credential-bound-admin-session.js');
  t.mock.method(globalThis, 'fetch', async () => { throw Error('network forbidden in bundled browser test'); });
  const built = await build({
    entryPoints: [fileURLToPath(new URL('./src/admin-login-hero-worker.js', import.meta.url))],
    bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2022',
    keepNames: true, minifySyntax: true, logLevel: 'silent',
  });
  const worker = (await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'))).default;
  const jobId = 'JOB-BROWSER-FIXTURE', recordId = 'recDDDDDDDDDDDDDD', requestId = 'req_fixture_owner_serialized';
  const createdAt = '2026-12-14T12:00:00.000Z';
  const row = requestRow(recordId, {
    request_id: requestId, canonical_client_id: clientId, line_user_id: lineUserId, created_at: createdAt,
    source: 'owner_job_board', source_job_id: jobId, archival: false, quota_exempt: true, visibility: 'internal_only',
    model: { display_name: 'หาโมเดลใหม่ตามสเปก', audience: 'public', social: '',
      reason: 'คำขอหาโมเดลใหม่ สเปก EN 3 คน งบรวม 15000 บาท วันเวลา 2030-12-18 20:00 (Asia/Bangkok) ย่าน สาทร' },
    owner_assignment: { confirmed: true, actor_id: actor.id, confirmed_at: createdAt, per_rename: 'Fixture client',
      identity_index_record_id: 'recBBBBBBBBBBBBBB', identity_source_record_id: 'recCCCCCCCCCCCCCC',
      job_updated_at: createdAt, job_brief_revision: 1, operation_id: 'fixture-operation-123456', request_fingerprint: 'a'.repeat(64) },
  });
  row.fields.source = 'admin_console'; row.fields.intent = 'note_only';
  const e = { ...storyEnv([row], [indexRow('Fixture client')], [{ id: clientId, fields: { 'Client Name': 'Fixture client', 'LINE User ID': lineUserId } }]),
    ADMIN_LOGIN_CREDENTIAL: 'fixture', ADMIN_SESSION_SECRET: 'fixture-session' };
  const url = 'https://www.mmdbkk.com/internal/admin/my-mmd/your-request?q=' + requestId;
  const unauthenticated = await worker.fetch(new Request(url), e, {});
  assert.equal(unauthenticated.status, 303);
  assert.match(unauthenticated.headers.get('location'), /\/internal\/admin\/login/);
  assert.equal(e.calls.length, 0);
  const token = await createCredentialBoundAdminSession(new Request(url), actor, e);
  const response = await worker.fetch(new Request(url, { headers: { cookie: 'mmd_admin_gate_v1=' + token } }), e, {});
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /__name\(/, 'exercise compiled callbacks rather than the original function source');
  assert.deepEqual(await verifyByYourRequestBrowser(html, {
    url, expectedRecordId: recordId, expectedSourceJobId: jobId, expectedQuery: requestId, expectedJobBoardOnly: true,
  }), { hydrated: true, matching: false, presentation: false, job_board_link: true, read_calls: 0, write_calls: 0, browser_errors: 0 });
  assert.ok(e.calls.length > 0 && e.calls.every(call => call.method === 'GET'));
});


test('historical media preserves missing image provenance and safe original references, never invents image IDs', async () => {
  const row=requestRow('recHistoricalMedia',{source:'line_history_import',archival:true,canonical_client_id:null,line_user_id:null,missing_original:true,evidence_ids:[],
    historical_provenance:{source_ref:'1_20240101_20261025_ชื่อทดสอบ.csv row 12',conversation_date:'2026-10-20T00:00:00Z',query:'สอบถามคนนี้'},
    evidence:[
      {type:'image',retrieval_status:'missing_from_export',source_row:12,original_placeholder:'[Photo]'},
      {type:'image',retrieval_status:'missing_from_export',source_row:13},
      {type:'external_url',url:'https://www.instagram.com/example',source_row:14,retrieval_status:'not_fetched'},
      {type:'external_url',url:'https://www.instagram.com/example',source_row:15},
      {type:'external_url',url:'javascript:alert(1)',source_row:16},
      {type:'external_url',url:'https://user:secret@example.test/photo.jpg',source_row:17}
    ]});
  const e=storyEnv([row],[],[]);
  const body=await listStory(e);
  const item=body.items[0];
  assert.deepEqual(item.historical_media,{links:[{url:'https://www.instagram.com/example',host:'www.instagram.com',source_row:14}],missing_images:2});
  assert.deepEqual(item.evidence_ids,[]);
  assert.equal(item.display_identity.state,'line_export_pending');
  assert.equal(item.canonical_client_id,null);
  assert.equal(e.calls.length,1);
  const r=await handleByYourRequestAdmin(new Request('https://admin.test/internal/admin/my-mmd/your-request'),e,actor);
  const html=await r.text();
  const list=html.match(/<div id="list">([\s\S]*?)<\/div><nav class="paging"/)[1];
  assert.ok(list.includes('มีข้อมูลอ้างอิง แต่ไม่มีไฟล์รูปต้นฉบับ'));
  assert.ok(list.includes('href="https://www.instagram.com/example"'));
  assert.ok(!list.includes('javascript:'));
  assert.ok(!list.includes('user:secret'));
  assert.ok(!list.includes('<img'));
});

test('existing uploaded evidence remains protected and gallery is wired without remote social images', async () => {
  const evidenceId='evidence_'+'a'.repeat(32);
  const row=requestRow('recRequest1',{evidence_ids:[evidenceId]});
  const e=env(row);
  e.MEMBER_PAGES_REQUESTS={async fetch(request){
    const body=await request.json();
    assert.equal(body.evidence_id,evidenceId);
    return new Response(new Uint8Array([137,80,78,71]),{headers:{'content-type':'image/png','cache-control':'private, no-store'}});
  }};
  const res=await handleByYourRequestAdmin(new Request('https://admin.test/v1/admin/my-mmd/your-request/evidence',{method:'POST',headers:{origin:'https://admin.test','content-type':'application/json'},body:JSON.stringify({record_id:row.id,evidence_id:evidenceId})}),e,actor);
  assert.equal(res.status,200);
  assert.equal(res.headers.get('content-type'),'image/png');
  const unauthorized=await handleByYourRequestAdmin(new Request('https://admin.test/v1/admin/my-mmd/your-request/evidence',{method:'POST',headers:{origin:'https://admin.test','content-type':'application/json'},body:JSON.stringify({record_id:row.id,evidence_id:evidenceId})}),e,null);
  assert.equal(unauthorized.status,401);
  const html=await (await handleByYourRequestAdmin(new Request('https://admin.test/internal/admin/my-mmd/your-request'),e,actor)).text();
  for(const value of ['media-grid','IntersectionObserver','mediaActive<2','Kenji · ขอรายละเอียดเพิ่มเติม','คัดลอกร่างข้อความ','ยังไม่ได้ส่ง LINE']) assert.ok(html.includes(value),value);
  assert.doesNotThrow(()=>new Function(html.match(/<script>([\s\S]*)<\/script>/)[1]));
});
