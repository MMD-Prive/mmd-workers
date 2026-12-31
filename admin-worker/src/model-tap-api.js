// Opens from a LINE button. Opening alone (GET) changes nothing; the page then confirms by itself, so the model taps once.
import { readBoundedTravelBody, travelError, travelJson } from '../../shared/model-travel-store.mjs';
import { MODEL_TAP_PATH, readTapLink, recordTap } from '../../shared/model-line-checkin.mjs';
import { escapeTelegram, ictClock, jobLink, sendOwnerSafetyMessage } from '../../shared/model-safety-alert.mjs';
import { helpMessage, jobContext } from './model-help-api.js';

export const isModelTapPath = path => path === MODEL_TAP_PATH;
const LATE_MS = 15 * 60000;

async function answer(request, env, now) {
  if (request.headers.get('origin') !== new URL(request.url).origin) throw travelError('origin_not_allowed', 403);
  let body;
  try { body = JSON.parse(new TextDecoder().decode(await readBoundedTravelBody(request, 512))); } catch { throw travelError('invalid_json', 400); }
  if (!['ok', 'help', 'oops'].includes(body?.a)) throw travelError('tap_invalid', 400);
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
  const saved = await recordTap(env, link, now);
  // The owner was already alerted, so close the loop.
  if (saved.first && now - link.expected >= LATE_MS) await tell(`✅ ${name} กด "${link.kind === 'arrived' ? 'ถึงแล้ว' : 'กลับแล้ว'}" แล้ว ${ictClock(now)} น.`, 'model_safety_answered');
  return travelJson({ ok: true });
}

export async function handleModelTap(request, env, now = Date.now()) {
  try {
    if (request.method === 'POST') return await answer(request, env, now);
    if (!['GET', 'HEAD'].includes(request.method)) throw travelError('method_not_allowed', 405);
    const url = new URL(request.url), help = url.searchParams.get('a') === 'help';
    let link = null;
    try { link = await readTapLink(env, url.searchParams.get('t'), now); } catch { /* The page still shows how to call for help. */ }
    return new Response(request.method === 'HEAD' ? null : tapPage({ help, link }), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'" } });
  } catch (error) { return travelJson({ ok: false, error: error.code || 'tap_unavailable' }, error.status || 503); }
}

export function tapPage({ help, link }) {
  const done = help ? ['แจ้งเปอร์แล้ว', 'ถ้าอันตราย โทร 191 เลย'] : link?.kind === 'left' ? ['โอเคครับ พักผ่อนนะ', 'ปิดหน้านี้ได้เลย'] : ['โอเคครับ', 'ปิดหน้านี้ได้เลย'];
  const start = link ? 'กำลังส่ง…' : 'ลิงก์นี้หมดอายุแล้ว';
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${help ? 'ขอความช่วยเหลือ' : 'แจ้งแล้ว'}</title><style>
*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;min-height:100dvh;display:flex;flex-direction:column;justify-content:center;gap:14px;padding:28px 24px;font-family:"Noto Sans Thai",system-ui,sans-serif;text-align:center;background:${help ? '#841220' : '#fbf8f4'};color:${help ? '#fff' : '#18171b'}}
h1{margin:0;font-size:40px;line-height:1.35}p{margin:0 0 14px;font-size:22px;line-height:1.5}a,button{display:flex;align-items:center;justify-content:center;width:100%;max-width:420px;min-height:68px;margin:0 auto;border-radius:18px;font:700 24px/1.3 inherit;font-family:inherit;text-decoration:none}
a{background:#fff;color:#841220;border:2px solid #841220}button{border:2px solid currentColor;background:transparent;color:inherit}#oops{min-height:52px;border:0;font-size:18px;text-decoration:underline}:focus-visible{outline:4px solid currentColor;outline-offset:4px}</style></head>
<body><div role="status"><h1 id="h">${start}</h1><p id="p"></p></div><a id="call" href="tel:191"${help || !link ? '' : ' hidden'}>โทร 191</a><button id="again" type="button" hidden>ลองอีกครั้ง</button><button id="oops" type="button" hidden>กดผิด</button>
<script>(()=>{const $=i=>document.getElementById(i),t=new URL(location.href).searchParams.get('t'),help=${help};
const post=a=>fetch(${JSON.stringify(MODEL_TAP_PATH)},{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({t,a}),signal:AbortSignal.timeout(25000)}).then(r=>r.json().then(b=>r.ok&&b.ok===true)).catch(()=>false);
const say=(h,p)=>{$('h').textContent=h;$('p').textContent=p};
const go=async()=>{$('again').hidden=true;say('กำลังส่ง…','');if(await post(help?'help':'ok')){say(${JSON.stringify(done[0])},${JSON.stringify(done[1])});$('oops').hidden=!help}else{say('ยังส่งไม่ได้',help?'โทร 191 หรือคนที่ไว้ใจได้เลย':'ลองกดอีกครั้ง');$('again').hidden=false}};
$('again').onclick=go;$('oops').onclick=async()=>{$('oops').hidden=true;if(await post('oops'))say('ไม่เป็นไรครับ','เดี๋ยวเปอร์โทรเช็กอีกที');else $('oops').hidden=false};
if(${Boolean(link)})go()})()</script></body></html>`;
}
