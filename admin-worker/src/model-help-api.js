// The model's "ask for help" button. Safety first: a missing or unreadable job never blocks the alert.
import { assertTravelModel, agreedMeetingLocation, readBoundedTravelBody, readTravelSession, travelError, travelJson, travelState } from '../../shared/model-travel-store.mjs';
import { escapeTelegram, ictClock, jobLink, sendOwnerSafetyMessage } from '../../shared/model-safety-alert.mjs';

export const MODEL_HELP_PATH = '/v1/model/session/help';
export const isModelHelpPath = path => path === MODEL_HELP_PATH;
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;

export async function jobContext(env, sessionId, modelId) {
  if (!SESSION_ID.test(sessionId || '')) return null;
  try {
    const record = await readTravelSession(env, sessionId, 4000);
    assertTravelModel(record, modelId);
    return record;
  } catch { return null; } // Another model's job is never described to anyone.
}

export function helpMessage(env, { record, modelId, now }) {
  const fields = record?.fields || {}, sessionId = fields.session_id;
  return ['<b>🆘 นายแบบขอความช่วยเหลือ</b>',
    `เวลา: <b>${ictClock(now)} น.</b>`,
    `นายแบบ: <b>${escapeTelegram(fields.model_name) || '—'}</b>`,
    ...(record ? [
      `สถานที่นัด: <b>${escapeTelegram(agreedMeetingLocation(env, record)) || '—'}</b>`,
      `ขั้นตอนล่าสุด: ${escapeTelegram(travelState(record))}`,
      `Session: <code>${escapeTelegram(sessionId)}</code>`, jobLink(sessionId),
    ] : ['อ่านข้อมูลงานไม่ได้ เปิดดูงานวันนี้ของนายแบบคนนี้', `Model: <code>${escapeTelegram(modelId)}</code>`]),
    'โทรหานายแบบตอนนี้ ถ้าติดต่อไม่ได้ โทรหาสถานที่ แล้วโทร 191',
  ].join('\n');
}

async function keepRecord(env, entry) {
  try {
    await env.PRIVATE_MODEL_MEDIA?.put?.(`model-help/v1/${entry.requested_at}-${crypto.randomUUID()}.json`, JSON.stringify(entry),
      { httpMetadata: { contentType: 'application/json' } });
    return true;
  } catch { return false; }
}

export async function handleModelHelpApi(request, env, ctx, authenticate, originAllowed, now = Date.now()) {
  try {
    if (request.method !== 'POST') throw travelError('method_not_allowed', 405);
    const auth = await authenticate(request, env);
    if (!auth.ok) return travelJson({ ok: false, error: auth.error }, auth.status);
    if (request.headers.get('origin') !== new URL(request.url).origin || !originAllowed(request, env)) throw travelError('origin_not_allowed', 403);
    let body = {};
    try { body = JSON.parse(new TextDecoder().decode(await readBoundedTravelBody(request, 1024))) || {}; } catch { /* Still send the alert. */ }
    const modelId = auth.payload.model_record_id;
    const record = await jobContext(env, typeof body.session_id === 'string' ? body.session_id : '', modelId);
    const send = () => sendOwnerSafetyMessage(env, { message: helpMessage(env, { record, modelId, now }), intent: 'model_help_request',
      source: 'admin-worker', sessionId: record?.fields.session_id, token: env.AUTH_SERVICE_STUDIO_TO_TELEGRAM });
    // A duplicate alert is acceptable here; a lost one is not. One immediate retry.
    let result = await send();
    if (['unknown', 'rejected'].includes(result.status)) result = await send();
    const saved = keepRecord(env, { requested_at: new Date(now).toISOString(), model_record_id: modelId,
      session_id: record?.fields.session_id || null, delivery: result.status });
    if (ctx?.waitUntil) ctx.waitUntil(saved); else await saved;
    if (!result.delivered) console.error(JSON.stringify({ event: 'model_help_not_delivered', status: result.status }));
    return travelJson({ ok: result.delivered, delivered: result.delivered, status: result.status, sent_at: new Date(now).toISOString() }, result.delivered ? 200 : 503);
  } catch (error) { return travelJson({ ok: false, delivered: false, error: error.code || 'help_unavailable' }, error.status || 503); }
}
