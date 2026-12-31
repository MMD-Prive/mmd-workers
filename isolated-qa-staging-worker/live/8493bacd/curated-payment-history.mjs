import {stageAccess} from './staging-access.mjs';

// Payment history is one page for both worlds. In a Curated session it must not carry
// SĪGIL branding, Black Card links or a way into the Private Kenji pages.
export const paymentHistoryPath = '/qa/kenji-cta/resume/member/payments';
const home = '/my-mmd/home';
const curatedMembership = '/my-mmd/home?view=membership&world=curated';

export function curatedPaymentHistoryHtml(html) {
  return html
    .replace(/<title>([^<]*)· Kenji<\/title>/, '<title>$1· MY MMD</title>')
    .replace(/<a class="brand" href="\/qa\/kenji-cta"[^>]*>[\s\S]*?<\/a>/,
      `<a class="brand" href="${home}" aria-label="กลับหน้าหลัก"><img src="/my-mmd-next-lv/brand/mmd-2027.webp" alt="MMD Privé" width="45" height="30"><span>MY MMD</span></a>`)
    .replace(/<a class="back content" href="\/qa\/kenji-cta">([\s\S]*?)<\/a>/,
      `<a class="back content" href="${home}"><span aria-hidden="true">←</span> กลับหน้าหลัก</a>`)
    .replace(/<a class="promotion-link" href="\/qa\/kenji-cta\/blackcard">[^<]*<\/a>/g, '')
    .replace(/<details data-blackcard-payment>[\s\S]*?<\/details>/g, '')
    .replace('aria-label="เมนู Kenji"', 'aria-label="เมนู MY MMD"')
    .replace('href="/qa/kenji-cta/packages"', `href="${curatedMembership}"`);
}

// Returns null when the request is not a Curated payment-history read, so the caller
// serves the existing page unchanged (SĪGIL, no session, or Home not readable).
export async function curatedPaymentHistory(request, env, next, access = stageAccess) {
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.pathname !== paymentHistoryPath || url.search) return null;
  const member = await access(request, env);
  if (member.status !== 200 || member.privateMember !== false) return null;
  const response = await next();
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return response;
  return new Response(curatedPaymentHistoryHtml(await response.text()), {status: response.status, headers: response.headers});
}
