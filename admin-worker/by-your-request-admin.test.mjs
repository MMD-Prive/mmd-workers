import test from 'node:test';
import assert from 'node:assert/strict';
import { handleByYourRequestAdmin, isByYourRequestAdminApi, isByYourRequestAdminPage } from './src/by-your-request-admin.js';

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
test('shows exact authoritative Per Rename and searches customer name without writing identity', async () => {
  const row = requestRow('recRequest1', {canonical_client_id:clientId,line_user_id:lineUserId});
  const e = storyEnv([row], [indexRow('คุณทดสอบ 8 สค 68')], [{id:clientId,fields:{'Client Name':'Canonical fixture','LINE User ID':lineUserId}}]);
  const body = await listStory(e,'?q='+encodeURIComponent('คุณทดสอบ'));
  assert.equal(body.total,1);
  assert.equal(body.items[0].customer_identity.per_rename,'คุณทดสอบ 8 สค 68');
  assert.equal(body.items[0].customer_identity.state,'per_rename');
  assert.equal(body.items[0].customer_identity.source,'line_ofc_per_rename_linked_client');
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
