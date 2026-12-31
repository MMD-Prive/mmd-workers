// LOCAL FIXTURE ONLY: one synthetic job in memory. No Airtable, LINE, Telegram or payment system is reached.
import worker from '../admin-worker/src/model-liff-worker-legacy.js';
import { runModelSafetyWatch } from '../admin-worker/src/model-safety-watch.js';
import { memoryR2 } from './test/payment-memory-r2.mjs';

export function lineJobWorld({ state = 'confirmed', fields = {}, steps = 'true' } = {}) {
  const now = Date.now(), day = new Date(now + 7 * 3600000).toISOString().slice(0, 10), world = { paid: false, pushed: [], owner: [], calls: [], etas: [] };
  const record = world.record = { id: 'recSession00000001', fields: { session_id: 'sess-1', model_name: 'ธีร์', client_name: 'ลูกค้าทดสอบ', 'Canonical Model': ['recModelAAAAAAAAA'], job_date: day,
    start_time: new Date(now + 60 * 60000).toISOString(), end_time: new Date(now + 4 * 3600000).toISOString(), location_name: 'ร้านอาหารย่านสาทร', pay_model_thb: 5000,
    note: '[MMD Model Remark v1] {"text":"กินข้าวอย่างเดียว ไม่ถ่ายรูป","meeting_point":"หน้าร้าน"}', model_work_lane: 'public_model', model_session_state: state, ...fields } };
  const model = { id: 'recModelAAAAAAAAA', fields: { line_user_id: 'U' + 'a'.repeat(32) } };
  const env = world.env = { AIRTABLE_BASE_ID: 'app', AIRTABLE_API_KEY: 'test', AIRTABLE_TABLE_SESSIONS: 'Sessions', AIRTABLE_TABLE_MODELS: 'Models', AT_SESSIONS__STATE: 'model_session_state', MODEL_SESSION_SIGNING_SECRET: 'synthetic',
    ALLOWED_ORIGINS: 'https://mmdbkk.com', MODEL_RECONFIRM_OWNER_CHAT_ID: '12345', AUTH_SERVICE_STUDIO_TO_TELEGRAM: 'test', TELEGRAM_INTERNAL_SEND_URL: 'https://telegram.test/send',
    MODEL_LINE_CHANNEL_ACCESS_TOKEN: 'test', PRIVATE_MODEL_MEDIA: memoryR2(), MODEL_SAFETY_WATCH_ENABLED: 'true', MODEL_LINE_CHECKIN_ENABLED: 'true', MODEL_LINE_STEPS_ENABLED: steps,
    AUTH_SERVICE_ADMIN_TO_PAYMENTS: 'test', AUTH_SERVICE_ADMIN_TO_EVENTS: 'test',
    PAYMENTS_WORKER: { async fetch(request) {
      const path = new URL(request.url).pathname; world.calls.push(path);
      if (path.endsWith('/final/activate')) return Response.json({ ok: true, activated: true });
      if (path.endsWith('/final/status')) { if (world.paid && record.fields.model_session_state === 'met_customer') record.fields.model_session_state = 'final_payment_confirmed'; return Response.json({ ok: true, final_payment_confirmed: world.paid }); }
      return Response.json({ ok: false, error: 'not_in_fixture' }, { status: 404 });
    } },
    EVENTS_WORKER: { async fetch(request) { const body = await request.json(); world.etas.push(body.eta_minutes); return Response.json({ ok: true, eta_minutes: body.eta_minutes, eta_updated_at: new Date().toISOString() }); } } };
  world.fetch = async (input, init) => {
    const request = new Request(input, init), url = new URL(request.url);
    if (url.hostname === 'api.line.me') { world.pushed.push(await request.json()); return new Response('{}'); }
    if (url.hostname === 'telegram.test') { world.owner.push((await request.json()).text); return Response.json({ telegram: { ok: true } }); }
    if (url.hostname !== 'api.airtable.com') throw new Error('fixture_network_blocked');
    if (request.method === 'PATCH') { const body = await request.json(); Object.assign(record.fields, body.fields || body.records?.[0]?.fields); return Response.json(structuredClone(body.records ? { records: [record] } : record)); }
    if (request.method !== 'GET') throw new Error('fixture_write_blocked');
    if (url.pathname.includes('/Models')) return Response.json(structuredClone(model));
    if (url.pathname.endsWith('/Sessions')) return Response.json({ records: [structuredClone(record)] });
    if (url.pathname.includes('/Sessions/')) return Response.json(structuredClone(record));
    return Response.json({ records: [] });
  };
  world.watch = at => runModelSafetyWatch(env, { now: at });
  world.card = (n = -1) => world.pushed.at(n).messages[0].template.actions.map(action => new URL(action.uri));
  world.request = request => worker.fetch(request, env, { waitUntil() {} });
  world.post = async (url, body) => { const response = await world.request(new Request('https://mmdbkk.com/v1/model/tap', { method: 'POST', headers: { origin: 'https://mmdbkk.com' }, body: JSON.stringify({ t: url.searchParams.get('t'), ...body }) })); return { status: response.status, ...await response.json() }; };
  world.step = (url, action, extra) => world.post(url, { a: 'step', action, ...extra });
  return world;
}
