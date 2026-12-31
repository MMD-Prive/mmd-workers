// Opens from a LINE button. Opening alone (GET) changes nothing. "ถึงแล้ว" and "กลับแล้ว" confirm by themselves
// so the model taps once; accepting or declining a job always needs its own tap on the page.
import { readBoundedTravelBody, travelError, travelJson } from '../../shared/model-travel-store.mjs';
import { MODEL_TAP_PATH, readTapLink, recordTap } from '../../shared/model-line-checkin.mjs';
import { ETA_CHOICES, jobView, scopeField, stepsOn } from '../../shared/model-line-steps.mjs';
import { caretaker, tapPage } from '../../shared/model-line-page.mjs';
import { escapeTelegram, ictClock, jobLink, sendOwnerSafetyMessage } from '../../shared/model-safety-alert.mjs';
import { helpMessage, jobContext } from './model-help-api.js';
import { handleModelReconfirmRequest } from './model-reconfirm-runtime.js';
import { jobTime } from './model-safety-watch.js';

export const isModelTapPath = path => path === MODEL_TAP_PATH;
const LATE_MS = 15 * 60000, ORIGIN = 'https://mmdbkk.com';
const LABEL = { travel: 'ออกเดินทางแล้ว', arrived: 'ถึงแล้ว', left: 'กลับแล้ว' };
// One tap in LINE may stand for the steps the model skipped. Payment steps are never among them.
const CATCH_UP = { travel: { confirmed: 'start_travel' }, arrived: { confirmed: 'start_travel', en_route: 'mark_arrived', nearby: 'mark_arrived' }, left: { work_started: 'mark_work_finished', work_finished: 'confirm_separated' } };
const WENT_HOME = ['separated', 'under_review', 'payout_pending', 'closed'];

// A five-minute model session for this one job, used only inside this Worker to call the existing endpoints.
async function sessionToken(env, link, now) {
  const secret = String(env.MODEL_SESSION_SIGNING_SECRET || env.CONFIRM_KEY || env.INTERNAL_TOKEN || '').trim();
  if (!secret) throw travelError('model_session_signing_unavailable', 503);
  const payload = btoa(JSON.stringify({ kind: 'model_session', role: 'model', session_id: link.session_id, model_record_id: link.model_record_id, exp: Math.floor(now / 1000) + 300 }))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)));
  return `${payload}.${[...mac].map(byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

async function jobClient(env, link, worker, ctx, now) {
  const cookie = `mmd_model_session_v1=${await sessionToken(env, link, now)}`;
  const call = async (path, body) => {
    const request = new Request(ORIGIN + path, { method: body ? 'POST' : 'GET', headers: { origin: ORIGIN, cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const response = await (/session\/(current|action)$/.test(path) ? handleModelReconfirmRequest(request, env, ctx, worker) : worker.fetch(request, env, ctx));
    const data = await response.json().catch(() => null);
    return response.ok && data?.ok !== false ? { ok: true, data } : { ok: false, error: data?.error || 'step_unavailable' };
  };
  return {
    async current() {
      const result = await call('/v1/model/session/current');
      if (!result.ok || result.data.session?.session_id !== link.session_id) throw travelError(result.error || 'session_changed', 503);
      return result.data.session;
    },
    act: (action, extra = {}) => call('/v1/model/session/action', { ...extra, action, session_id: link.session_id }),
  };
}

function jobTimes(session) {
  const start = jobTime(session.start_time, session.job_date), end = jobTime(session.end_time, session.job_date);
  if (start === null) return null;
  return { start: ictClock(start), end: end === null ? '' : ictClock(end), day: new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', weekday: 'long', day: 'numeric', month: 'short' }).format(start) };
}

async function answer(request, env, now, worker, ctx) {
  if (request.headers.get('origin') !== new URL(request.url).origin) throw travelError('origin_not_allowed', 403);
  let body;
  try { body = JSON.parse(new TextDecoder().decode(await readBoundedTravelBody(request, 512))); } catch { throw travelError('invalid_json', 400); }
  if (!['ok', 'help', 'oops', 'view', 'step'].includes(body?.a)) throw travelError('tap_invalid', 400);
  const link = await readTapLink(env, body.t, now);
  if (!link) throw travelError('tap_expired', 410);
  const tell = async (message, intent) => {
    const send = () => sendOwnerSafetyMessage(env, { message, intent, source: 'admin-worker', sessionId: link.session_id, token: env.AUTH_SERVICE_STUDIO_TO_TELEGRAM });
    const first = await send();
    return ['unknown', 'rejected'].includes(first.status) ? send() : first;
  };
  const record = await jobContext(env, link.session_id, link.model_record_id), name = escapeTelegram(record?.fields.model_name) || '—';
  if (body.a === 'help') {
    const sent = await tell(helpMessage(env, { record, modelId: link.model_record_id, now }), 'model_help_request');
    if (!sent.delivered) console.error(JSON.stringify({ event: 'model_help_not_delivered', status: sent.status }));
    return travelJson({ ok: sent.delivered }, sent.delivered ? 200 : 503);
  }
  if (body.a === 'oops') {
    const sent = await tell([`<b>${name} บอกว่ากดขอความช่วยเหลือผิด</b>`, 'โทรเช็กเสียงสักครั้งก่อนวางใจ', jobLink(link.session_id)].join('\n'), 'model_help_mistap');
    return travelJson({ ok: sent.delivered }, sent.delivered ? 200 : 503);
  }
  const steps = stepsOn(env) && worker, safety = body.a === 'ok' && ['arrived', 'left'].includes(link.kind);
  // The safety record comes first: a payment or system problem below must never lose it.
  const saved = safety ? await recordTap(env, link, now) : null;
  if (saved?.first && now - link.expected >= LATE_MS) await tell(`✅ ${name} กด "${LABEL[link.kind]}" แล้ว ${ictClock(now)} น.`, 'model_safety_answered');
  if (!steps) { if (!safety) throw travelError('tap_invalid', 400); return travelJson({ ok: true }); }

  const view = session => jobView(session, { times: jobTimes(session), who: caretaker(link.world), scope: record?.fields[scopeField(env)] });
  let client, session;
  try { client = await jobClient(env, link, worker, ctx, now); session = await client.current(); }
  catch (error) { if (safety) return travelJson({ ok: true }); throw error; }

  if (body.a === 'ok') {
    let failed = '';
    for (let turn = 0; turn < 2 && !failed; turn++) {
      const action = CATCH_UP[link.kind]?.[session.normalized_state];
      if (!action) break;
      const result = await client.act(action);
      if (result.ok) session = await client.current().catch(() => session); else failed = result.error;
    }
    // Gone home while the job never started or never closed: the owner has to look at it.
    const stuck = failed || link.kind === 'left' && !WENT_HOME.includes(session.normalized_state);
    if (stuck && (link.kind === 'travel' || saved?.first)) await tell([`<b>${name} กด "${LABEL[link.kind]}" แล้ว แต่ขั้นตอนงานยังไม่ขยับ</b>`,
      `ขั้นตอนตอนนี้: ${escapeTelegram(session.normalized_state)}${failed ? ` · ${escapeTelegram(failed)}` : ''}`, 'เปิดงานเพื่อเช็กยอดหรือปิดงาน', jobLink(link.session_id)].join('\n'), 'model_step_stuck');
    return travelJson({ ok: true, view: stuck ? { big: 'รับทราบครับ', title: `${caretaker(link.world)}จะดูต่อให้`, buttons: [], help: link.kind !== 'left' } : view(session) });
  }
  if (body.a === 'step') {
    const current = view(session), eta = body.action === 'send_eta';
    const offered = eta ? current.eta && ETA_CHOICES.includes(body.minutes) : current.buttons.some(button => button.action === body.action && button.action !== 'refresh');
    if (!offered) return travelJson({ ok: true, view: current }); // The job moved on: show what is true now.
    const result = await client.act(body.action, eta ? { eta_minutes: body.minutes, expected_eta_updated_at: record?.fields.model_eta_updated_at ?? null } : {});
    if (!result.ok) return travelJson({ ok: false, error: result.error }, 409);
    return travelJson({ ok: true, ...(eta ? { said: result.data.delivery?.delivered ? `บอกลูกค้าแล้ว อีก ${body.minutes} นาที` : 'บันทึกเวลาแล้ว แต่ยังส่งถึงลูกค้าไม่ได้ ทักมาในแชตด้วยนะครับ' } : {}), view: view(await client.current().catch(() => result.data.session)) });
  }
  return travelJson({ ok: true, view: view(session) });
}

export async function handleModelTap(request, env, now = Date.now(), worker = null, ctx = { waitUntil() {} }) {
  try {
    if (request.method === 'POST') return await answer(request, env, now, worker, ctx);
    if (!['GET', 'HEAD'].includes(request.method)) throw travelError('method_not_allowed', 405);
    const url = new URL(request.url), wanted = url.searchParams.get('a');
    let link = null;
    try { link = await readTapLink(env, url.searchParams.get('t'), now); } catch { /* The page still shows how to call for help. */ }
    return new Response(request.method === 'HEAD' ? null : tapPage({ help: wanted === 'help', view: wanted === 'view' || ['offer', 'ack'].includes(link?.kind), link }), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'" } });
  } catch (error) { return travelJson({ ok: false, error: error.code || 'tap_unavailable' }, error.status || 503); }
}
