// Mounted only on the isolated QA host, before the legacy gateway fallback.
import { readQaWallet } from './qa-home-wallet-readers.mjs';
import {accountCoupons} from './account-coupons.mjs';

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };
const fail = status => Response.json({error:'coupons_unavailable'}, {status,headers});
const states = new Map([['ready','available'],['used','used'],['expired','expired'],
  ['invalid','voided'],['revoked','voided']]);

export async function vfinalCoupons(request, env, stageAccess, readCheckout) {
  const url = new URL(request.url);
  if (env.QA_ENABLED !== 'true' || url.origin !== 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev' ||
      url.pathname !== '/api/member/app/coupons') return fail(404);
  if (request.method !== 'GET') return fail(405);
  const statusRef = url.searchParams.get('status');
  if (url.search && (url.searchParams.size !== 1 || !/^cb90-[a-f0-9]{64}$/.test(statusRef))) return fail(400);
  if ((request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd-qa=/g) || []).length > 1) return fail(403);
  try {
    // The same linked session and directory as membership. Never use the
    // presentation alias, premiumSubject, query or headers as wallet owner.
    const access = await stageAccess(request, env, true);
    if (access.status !== 200) return fail([401,403].includes(access.status) ? access.status : 503);
    if (!access.subject || !access.privateMember) return fail(403);
    if (statusRef) {
      // MY STATUS is independent of the discount wallet. The checkout reader
      // can only load this session's original receipt, never a URL-selected one.
      const campaign = await accountCoupons(request,env,access,readCheckout);
      const matches = campaign.filter(item=>item.id==='care-back-premium90' &&
        item.state==='issued' && item.reference===statusRef);
      return Response.json({ok:true,data:{resolution:'resolved',coupons:matches}}, {headers});
    }
    const result = await readQaWallet('/member/api/liff/care-back/wallet', access.subject, env, AbortSignal.timeout(7000));
    if (result?.ok !== true) return fail(503);
    const w = result.wallet;
    const coupons = [];
    if (w.status !== 'wish_required') {
      const state = states.get(w.status);
      if (!state || !Number.isFinite(Date.parse(w.expires_at))) return fail(503);
      const available = state === 'available';
      const pct = w.approved_discount_percent;
      if (available && (!Number.isFinite(pct) || pct <= 0 || pct > 10)) return fail(503);
      // A display-only projection. The checkout retains authority over use.
      coupons.push({
        id: 'care-back', title: 'CARE BACK', state, expiresAt:w.expires_at,
        ...(available ? {approvedDiscountPercent:pct, valueLabel:'ส่วนลด ' + pct + '%'} : {}),
        scopeLabel:state === 'voided' ? 'ยกเลิกแล้ว' : 'ใช้ได้ครั้งเดียว',
      });
    }
    const campaign = await accountCoupons(request,env,access,readCheckout);
    coupons.unshift(...campaign);
    return Response.json({ok:true,data:{resolution:'resolved',coupons}}, {headers});
  } catch { return fail(503); } // Ambiguous, foreign or unavailable rows are never an empty wallet.
}
