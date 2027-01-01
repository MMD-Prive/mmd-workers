import { stageAccess } from './staging-access.mjs';
import { verifiedHomeAccount } from './kenji-cta-qa.mjs';

const origin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const home = '/my-mmd/home';
const tracking = '/my-mmd/renewal-tracking/';
const label = ['รับหลักฐานแล้ว', 'กำลังตรวจสอบ', 'ต่ออายุสำเร็จ'];
const opaque = value => typeof value === 'string' && /^[a-z0-9-]{1,100}$/.test(value);
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const same = (row, member, ref, payment) =>
  row?.member === member && row?.ref === ref && row?.payment === payment;

function project(row, member) {
  const { ref, payment } = row ?? {};
  if (row?.fixture !== true || !opaque(ref) || !opaque(payment)
    || !same(row, member, ref, payment) || !same(row.evidence, member, ref, payment)) return null;
  if (row.evidence.status === 'received' && row.result == null) return { step: 1 };
  if (!same(row.result, member, ref, payment)) return null;
  if (['received', 'verified'].includes(row.evidence.status)
    && row.result.status === 'pending_review') return { step: 2 };
  if (row.evidence.status === 'verified' && row.result.status === 'paid' && row.result.verified === true
    && same(row.entitlement, member, ref, payment) && row.entitlement.status === 'materialized'
    && date(row.entitlement.expiresOn)) return { step: 3, expiry: row.entitlement.expiresOn };
  return null;
}

function render({ step, expiry }) {
  return '<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
    + '<title>ติดตามผลการต่ออายุ · MY MMD QA</title><main><p>ข้อมูลจำลอง · Public</p>'
    + '<h1>ติดตามผลการต่ออายุ</h1><ol>' + label.map((text, i) =>
      `<li${step === i + 1 ? ' aria-current="step"' : ''}>0${i + 1} ${text}</li>`).join('')
    + `</ol><h2 role="status">${label[step - 1]}</h2>`
    + (expiry ? `<p>วันหมดอายุใหม่: <time datetime="${expiry}">${expiry}</time></p>` : '')
    + `<a href="${home}">กลับ MY MMD</a></main></html>`;
}

// Staging composition point only. No fixture reader is wired into the default
// Worker; the local runner injects a synthetic reader, not a member data binding.
export function withRenewalTracking(entry, readFixture) {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      // V Final serves HTML at the pinned target, after a 303 from Home.
      const release = env.MY_MMD_VFINAL_STAGING_RELEASE;
      const finalHome = /^[a-f0-9]{64}$/.test(release ?? '') &&
        url.pathname === '/my-mmd/_vfinal/' + release + '/_home';
      const tracker = url.pathname === tracking;
      if (typeof readFixture !== 'function' || url.origin !== origin || env.QA_ENABLED !== 'true'
        || (!tracker && ((url.pathname !== home && !finalHome) || request.method !== 'GET' || url.search))) {
        return entry.fetch(request, env, ctx);
      }
      const send = (body, status, extra = {}) => new Response(request.method === 'HEAD' ? null : body, {
        status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store',
          'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
          'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex', ...extra },
      });
      if (tracker && !['GET', 'HEAD'].includes(request.method)) return send(null, 405, { Allow: 'GET, HEAD' });
      if (tracker && url.search) return send(null, 404);
      const response = tracker ? null : await entry.fetch(request, env, ctx);
      if (response && (response.status !== 200 || !response.headers.get('Content-Type')?.includes('text/html'))) return response;
      let state;
      try {
        // The existing Home render already verifies access; direct reads must do it again.
        if (tracker && (await stageAccess(request, env)).status !== 200) return send(null, 404);
        const account = await verifiedHomeAccount(request, env);
        if (!account?.subject || !/^[a-f0-9]{64}$/.test(account.accountKey)) return response ?? send(null, 404);
        state = project(await readFixture(account.accountKey), account.accountKey);
      } catch {
        return response ?? send(null, 503);
      }
      if (!state) return response ?? send(null, 404);
      if (tracker) return send(render(state), 200);
      const html = await response.clone().text();
      const end = /<\/body>\s*<\/html>\s*$/i;
      if (!end.test(html)) return response;
      const headers = new Headers(response.headers);
      for (const key of ['Content-Length', 'ETag', 'Content-MD5', 'Digest']) headers.delete(key);
      headers.set('Cache-Control', 'private, no-store');
      return new Response(html.replace(end, match => `<aside aria-label="การต่ออายุ"><a href="${tracking}">ติดตามผลการต่ออายุ</a></aside>${match}`), { headers });
    },
  };
}
