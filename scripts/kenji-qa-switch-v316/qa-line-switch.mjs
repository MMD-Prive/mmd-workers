import { trialOwner } from './qa-job-ledger.mjs';
import { renderLiffHomeReturnShell } from './liff-home-return-shell.mjs';

const origin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const history = '/qa/kenji-cta/resume/member/payments';
const path = history + '/switch-line';
const label = { 'QA-A': 'บัญชีที่สอง · QA-A', 'QA-C': 'บัญชีหลัก · QA-C' };

export function qaAccountBanner(env, subject) {
  const owner = trialOwner(env, subject);
  if (!owner) return '';
  return '<section class="flow content"><p>LINE QA ที่ยืนยันแล้ว: ' + label[owner.id] +
    '</p><a class="promotion-link" href="' + path + '">สลับบัญชี LINE QA</a></section>';
}

export async function qaSwitch(request, env, context, original, resolve, page) {
  const url = new URL(request.url);
  if (url.pathname !== path) return null;
  const deny = status => new Response('ยังสลับบัญชี QA ไม่ได้ กรุณาเปิดประวัติใหม่', {
    status, headers: { 'cache-control': 'no-store', 'content-type': 'text/plain; charset=utf-8' }
  });
  if (url.origin !== origin || url.search || env.QA_ENABLED !== 'true') return deny(404);
  if (!['GET', 'POST'].includes(request.method)) return deny(405);
  if (request.method === 'POST' && (request.headers.get('origin') !== origin ||
      (request.headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin')) return deny(403);
  try {
    const cookie = request.headers.get('cookie') || '';
    if (cookie.split(';').filter(x => x.trim().startsWith('__Host-mmd-qa=')).length !== 1) return deny(401);
    const account = await resolve(request, env);
    const owner = account && trialOwner(env, account.subject);
    if (!owner || owner.fixture !== account.fixtureId) return deny(403);
    if (request.method === 'GET') {
      // Only this confirmation page allows a same-origin form. History stays read-only.
      return page('สลับบัญชี LINE QA',
        '<section class="flow content"><h2>' + label[owner.id] + '</h2>' +
        '<p>ออกจากบัญชี QA นี้แล้วเลือกบัญชีผ่าน LINE ใหม่ ไม่ต้องส่งสลิปซ้ำ</p>' +
        '<form method="post" action="' + path + '"><button class="primary" name="from" value="' +
        owner.id + '">ออกจากบัญชี QA และเลือก LINE ใหม่</button></form>' +
        '<a href="' + history + '">ยกเลิก</a></section>',
        {'cache-control':'private, no-store','referrer-policy':'same-origin','x-robots-tag':'noindex'},
        {allowPaymentForm:true});
    }
    // "from" only rejects stale tabs. It cannot select a target or grant identity.
    if (request.headers.get('content-type') !== 'application/x-www-form-urlencoded' ||
        Number(request.headers.get('content-length')) !== 9 ||
        await request.text() !== 'from=' + owner.id) return deny(409);
    const shell = renderLiffHomeReturnShell(request, {LINE_LIFF_ID:env.QA_LIFF_ID}, history, true);
    const ended = await original.fetch(new Request(origin + '/qa/logout', {
      method:'POST', headers:{origin, cookie:cookie.split(';').find(x=>x.trim().startsWith('__Host-mmd-qa=')).trim()},
      redirect:'manual'
    }), env, context);
    const clear = ended.headers.get('set-cookie');
    if (ended.status !== 200 || (await ended.json()).ok !== true ||
        !clear?.startsWith('__Host-mmd-qa=;') || !clear.includes('Max-Age=0') ||
        await resolve(request, env)) return deny(503);
    shell.headers.append('set-cookie', clear);
    return shell;
  } catch { return deny(503); }
}
