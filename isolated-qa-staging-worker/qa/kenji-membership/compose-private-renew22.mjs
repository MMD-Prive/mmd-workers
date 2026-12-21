import { createHash } from 'node:crypto';

// Isolated staging v327: require both the #3800 RC22 adapter and its evidence classifier.
const pins = {
  'kenji-cta-qa.mjs': '2590ae8f849c6b1d391fc7721a101c4dfad2983c4d66b803e1a3344704271c23',
  'staging-access.mjs': '6c39be250d3450aee4cf9ce142cfc712d1a6262ca1c99d7df1ffbb0024088020',
  'isolated-qa-staging-worker/renewal-auto.mjs': '806c4ec8329f7d876459e031c6dcde928c34841e5d1f5adb2fcca1e2c25bcb7e',
  'liff2027-rc22-qa.mjs': '0fe9849d1a099f2e163e946e7dc25990b9eed2fba1fb8111c7ddc3983c392572',
  'payment-evidence.mjs': 'b47b3921c495c4da2e863d8c1c5f5aaea1d809df84b5570d2c647e7fb1386b53'
};

export async function privateRenewalEntry(request, env, stageAccess) {
  const deny = status => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
  const url = new URL(request.url);
  if (url.origin !== 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev' ||
      url.search || env.QA_ENABLED !== 'true' || env.MY_MMD_QA_MEMBER_SESSION !== 'true' ||
      env.QA_LIFF_ID !== '2012247942-w3oDpgpB' || env.QA_LINE_CHANNEL_ID !== '2012247942') return deny(403);
  try {
    const a = await stageAccess(request, env, true);
    if (a.status !== 200 || a.privateMember !== true || !a.subject || !a.premiumSubject)
      return deny(a.status === 503 ? 503 : 403);
    // Only a verified Standard session may fall through to the old QA menu.
    if (a.standard === true && a.subject !== a.premiumSubject) return null;
    if (a.standard || a.subject !== a.premiumSubject) return deny(403);
    const m = await env.QA_STANDARD_READER.readRenewalView(a.subject, a.premiumSubject);
    // Reader evidence precedes the RC22 response: never mix it with route or quote fields.
    if (m?.tier !== 'Premium' || 'route' in m || 'example' in m || m.simulated ||
        m.offer != null || m.amount_thb != null ||
        ('payment_available' in m && m.payment_available !== false)) return deny(403);
    const review = m.state === 'expired' && m.reviewRequired === true && m.expiresAt === null;
    const dated = !m.reviewRequired && ['active','grace','expired'].includes(m.state) &&
      /^\d{4}-\d\d-\d\d$/.test(m.expiresAt) && Number.isFinite(Date.parse(m.expiresAt)) &&
      new Date(m.expiresAt).toISOString().slice(0,10) === m.expiresAt;
    if (!review && !dated) return deny(403);
    // Never pass identity, tier or payment authority to the browser. RC22 verifies LINE again.
    return new Response(null, { status: 303, headers: {
      Location: '/member/liff?intent=renew&view=renew22',
      'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer'
    } });
  } catch { return deny(503); }
}

export function compose(modules) {
  for (const [name, pin] of Object.entries(pins)) {
    if (createHash('sha256').update(modules[name]).digest('hex') !== pin)
      throw Error('QA module drift: ' + name);
  }
  const name = 'kenji-cta-qa.mjs';
  const anchor = '  if (request.method === "GET" && url.pathname === root2 + "/renewal")';
  if (modules[name].split(anchor).length !== 2) throw Error('Unexpected renewal entry');
  const branch = anchor + ` {
    const decision = await privateRenewalEntry(request, env, renewalStageAccess);
    if (decision) return decision;
  }
`;
  const source = "import {stageAccess as renewalStageAccess} from './staging-access.mjs';\n" +
    privateRenewalEntry.toString() + '\n' + modules[name].replace(anchor, branch + anchor);
  return { ...modules, [name]: source };
}
