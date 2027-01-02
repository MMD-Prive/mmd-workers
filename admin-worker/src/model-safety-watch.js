// Tells the owner when a working model goes quiet. Reads jobs only: never changes a job, never messages a customer or model.
import { agreedMeetingLocation, readTravelSession } from '../../shared/model-travel-store.mjs';
import { customerSessionLifecycle } from '../../shared/model-travel-lifecycle.mjs';
import { dispatchPaymentNotification } from '../../shared/payment-notification-outbox.mjs';
import { checkinMessage, createTapLink, readTaps } from '../../shared/model-line-checkin.mjs';
import { worldOf } from '../../shared/model-line-page.mjs';
import { stepsOn } from '../../shared/model-line-steps.mjs';
import { resolveModelLineUserId } from './model-reconfirm-runtime.js';
import { escapeTelegram, ictClock, jobLink, sendOwnerSafetyMessage } from '../../shared/model-safety-alert.mjs';

const MINUTE = 60000;
export const SAFETY_WATCH_LANE = 'model-safety-watch-owner';
export const CHECKIN_LANE = 'model-line-checkin';
export const TRAVEL_CARD_MIN = 120;
export const FIRST_ALERT_MIN = 15, SECOND_ALERT_MIN = 30, STALE_AFTER_MIN = 180;
const BEFORE_ARRIVAL = ['confirmed', 'preparing', 'en_route', 'nearby'];
const ON_SITE = ['arrived', 'met_customer', 'final_payment_pending', 'final_payment_confirmed', 'work_started', 'in_progress', 'work_finished'];
// The model's own button wins. A disagreement between the two fields must not silence a safety alert.
const stateOf = fields => {
  const own = customerSessionLifecycle({ model_session_state: fields.model_session_state });
  return own === 'checking' ? customerSessionLifecycle({ session_state: fields.session_state }) : own;
};

export function jobTime(value, jobDate) {
  const raw = String(value ?? '').trim(), date = String(jobDate ?? '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(raw)) { const at = Date.parse(raw); return Number.isFinite(at) ? at : null; }
  const clock = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(raw);
  if (!clock || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const at = Date.parse(`${date}T${clock[1].padStart(2, '0')}:${clock[2]}:00+07:00`);
  return Number.isFinite(at) ? at : null;
}

// Pure decision: which quiet-model alert, if any, is due now.
// `taps` are the model's answers in LINE; they only ever quiet an alert, never move the job.
export function decideSafetyAlert(fields = {}, now, taps = {}) {
  const state = stateOf(fields), before = BEFORE_ARRIVAL.includes(state) && !taps.arrived;
  if (![...BEFORE_ARRIVAL, ...ON_SITE].includes(state)) return { action: 'skip', reason: 'not_working' };
  if (taps.left) return { action: 'skip', reason: 'left' };
  const start = jobTime(fields.start_time, fields.job_date);
  let end = jobTime(fields.end_time, fields.job_date);
  if (start !== null && end !== null && end <= start && end + 24 * 60 * MINUTE > start) end += 24 * 60 * MINUTE; // Past midnight.
  const expected = before ? start : end;
  if (expected === null) return { action: 'review', reason: before ? 'start_time_unreadable' : 'end_time_unreadable' };
  const late = Math.floor((now - expected) / MINUTE);
  const about = { kind: before ? 'not_arrived' : 'not_separated', expected, start, late, state };
  if (late >= 0 && late < FIRST_ALERT_MIN) return { action: 'ask', reason: 'on_time', ...about };
  if (late < 0) return { action: 'skip', reason: 'on_time' };
  if (late >= STALE_AFTER_MIN) return { action: 'skip', reason: 'stale' };
  return { action: 'alert', level: late >= SECOND_ALERT_MIN ? 2 : 1, ...about };
}

export function safetyWatchMessage(env, record, alert) {
  const f = record.fields, arrival = alert.kind === 'not_arrived';
  return [`<b>${alert.level === 2 ? '🔴 เตือนครั้งที่ 2 · ' : '🟠 '}${arrival ? 'นายแบบยังไม่กด "ถึงแล้ว"' : 'นายแบบยังไม่กด "แยกย้ายแล้ว"'}</b>`,
    `นายแบบ: <b>${escapeTelegram(f.model_name) || '—'}</b>`,
    `${arrival ? 'เวลานัด' : 'เวลาจบงาน'}: <b>${ictClock(alert.expected)} น.</b> · เลยมา ${alert.late} นาที`,
    `สถานที่นัด: <b>${escapeTelegram(agreedMeetingLocation(env, record)) || '—'}</b>`,
    `ขั้นตอนล่าสุด: ${escapeTelegram(alert.state)}`,
    `Session: <code>${escapeTelegram(f.session_id)}</code>`, jobLink(f.session_id),
    alert.level === 2 ? 'ถ้ายังติดต่อนายแบบไม่ได้ โทรหาสถานที่ แล้วโทร 191' : 'โทรหานายแบบเพื่อเช็กว่าปลอดภัย',
    'งานไม่ถูกเปลี่ยน และยังไม่ได้แจ้งลูกค้า'].join('\n');
}

async function listWorking(env) {
  if (!env.AIRTABLE_BASE_ID || !env.AIRTABLE_API_KEY) throw new Error('sessions_unavailable');
  const states = [...(stepsOn(env) && checkinOn(env) ? ['offered'] : []), ...BEFORE_ARRIVAL, ...ON_SITE], records = [];
  const either = states.map(state => `{model_session_state}="${state}",{session_state}="${state}"`).join(',');
  const formula = `AND(OR(${either}),IS_AFTER({job_date},DATEADD(TODAY(),-3,'days')),IS_BEFORE({job_date},DATEADD(TODAY(),${stepsOn(env) ? 60 : 3},'days')))`;
  let offset = '';
  for (let page = 0; page < 5; page++) {
    const query = new URLSearchParams({ pageSize: '100', filterByFormula: formula, ...(offset ? { offset } : {}) });
    const request = new Request(`https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(env.AIRTABLE_TABLE_SESSIONS || 'tblC98mKWbzmPuNzX')}?${query}`,
      { headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}` }, signal: AbortSignal.timeout(10000) });
    const response = await (env.AIRTABLE_HTTP?.fetch?.bind(env.AIRTABLE_HTTP) || fetch)(request);
    const body = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(body?.records)) throw new Error('sessions_unavailable');
    records.push(...body.records);
    offset = body.offset || '';
    if (!offset) return records;
  }
  throw new Error('sessions_truncated');
}

const checkinOn = env => String(env.MODEL_LINE_CHECKIN_ENABLED || '').toLowerCase() === 'true';
const tapsFor = (env, fields) => checkinOn(env) ? readTaps(env, fields.session_id, jobTime(fields.start_time, fields.job_date)) : {};

// Cards that only exist with every job button on: a new offer, and two hours before the job.
function extraCard(env, fields, now) {
  if (!stepsOn(env)) return null;
  const start = jobTime(fields.start_time, fields.job_date), state = stateOf(fields);
  if (start === null || now >= start) return null;
  if (fields.model_session_state === 'offered') return { card: 'offer', start, expected: start };
  const today = new Date(now + 7 * 60 * MINUTE).toISOString().slice(0, 10) === String(fields.job_date).slice(0, 10); // Leaving is only accepted on the job day.
  return state === 'confirmed' && today && start - now <= TRAVEL_CARD_MIN * MINUTE ? { card: 'travel', start, expected: start } : null;
}

async function askModel(env, bucket, record, ask, now) {
  const sessionId = record.fields.session_id, kind = ask.card || (ask.kind === 'not_arrived' ? 'arrived' : 'left');
  return dispatchPaymentNotification({ bucket, lane: CHECKIN_LANE, now, eventKey: JSON.stringify([sessionId, kind, ask.expected]), payload: { session_id: sessionId, kind },
    deliver: async journal => {
      const models = record.fields['Canonical Model'], token = env.MODEL_LINE_CHANNEL_ACCESS_TOKEN || env.LINE_CHANNEL_ACCESS_TOKEN;
      if (!Array.isArray(models) || models.length !== 1 || !token) return { ok: false, retryable: false, error: 'checkin_not_ready' };
      const to = await resolveModelLineUserId(env, record.fields);
      if (!/^U[0-9a-f]{32}$/i.test(to || '')) return { ok: false, retryable: false, error: 'model_line_missing' };
      const link = await createTapLink(env, { sessionId, modelId: models[0], kind, start: ask.start, expected: ask.expected, world: worldOf(record.fields.model_work_lane) }, now), id = journal.id;
      const response = await fetch('https://api.line.me/v2/bot/message/push', { method: 'POST', signal: AbortSignal.timeout(8000),
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'X-Line-Retry-Key': `${id.slice(0, 8)}-${id.slice(8, 12)}-4${id.slice(13, 16)}-8${id.slice(17, 20)}-${id.slice(20, 32)}` },
        body: JSON.stringify({ to, messages: [checkinMessage(kind, link, ictClock(ask.expected))] }) });
      return response.ok || response.status === 409 && response.headers.has('x-line-accepted-request-id') ? { ok: true } : { ok: false, error: `line_push_http_${response.status}` };
    } });
}

export async function runModelSafetyWatch(env, { now = Date.now() } = {}) {
  const out = { ok: true, enabled: true, checked: 0, asked: 0, alerted: 0, errors: 0, reviews: [] };
  if (String(env.MODEL_SAFETY_WATCH_ENABLED || '').toLowerCase() !== 'true') return { ...out, enabled: false };
  const bucket = env.SESSION_COMPLETION_STATE || env.PRIVATE_MODEL_MEDIA;
  if (!bucket?.get || !bucket?.put) return { ...out, ok: false, error: 'receipt_storage_unavailable' };
  let records;
  try { records = await listWorking(env); } catch (error) { return { ...out, ok: false, error: error.message }; }
  for (const record of records) {
    const sessionId = record.fields?.session_id;
    out.checked++;
    const alert = decideSafetyAlert(record.fields, now, sessionId ? await tapsFor(env, record.fields) : {});
    if (alert.action === 'review') out.reviews.push({ session_id: sessionId || record.id, reason: alert.reason });
    const card = alert.action === 'ask' ? alert : extraCard(env, record.fields, now);
    if (card && sessionId && checkinOn(env)) {
      // A question that cannot be sent needs no extra step: the owner alert follows in 15 minutes.
      try { const asked = await askModel(env, bucket, record, card, now); if (asked.delivered && !asked.duplicate) out.asked++; }
      catch { out.errors++; }
    }
    if (alert.action !== 'alert' || !sessionId) continue;
    try {
      const result = await dispatchPaymentNotification({ bucket, lane: SAFETY_WATCH_LANE, now,
        eventKey: JSON.stringify([sessionId, alert.kind, alert.level, alert.expected]), payload: { session_id: sessionId, kind: alert.kind, level: alert.level },
        deliver: async () => {
          // The model may have pressed the button a second ago: read again before waking the owner.
          const fresh = await readTravelSession(env, sessionId), current = decideSafetyAlert(fresh.fields, now, await tapsFor(env, fresh.fields));
          if (current.action !== 'alert' || current.kind !== alert.kind || current.expected !== alert.expected) return { ok: false, retryable: false, error: 'model_already_responded' };
          const sent = await sendOwnerSafetyMessage(env, { message: safetyWatchMessage(env, fresh, current), intent: 'model_safety_quiet', source: 'events-worker',
            sessionId, token: env.AUTH_SERVICE_EVENTS_TO_TELEGRAM || env.AUTH_SERVICE_STUDIO_TO_TELEGRAM });
          return sent.delivered ? { ok: true } : { ok: false, error: sent.status };
        } });
      if (result.delivered && !result.duplicate) out.alerted++;
      else if (!result.delivered && result.status === 'pending') out.errors++;
    } catch { out.errors++; }
  }
  return { ...out, ok: out.errors === 0 };
}
