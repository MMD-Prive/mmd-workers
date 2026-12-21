import {manifest,sha} from '../../../scripts/qa-owner-member-v330/upload-only.mjs';

// The sealed release inventory is the only source of dependency hashes.
const dependencies = [
  "kenji-cta-qa.mjs",
  "staging-access.mjs",
  "isolated-qa-staging-worker/renewal-auto.mjs",
  "liff2027-rc22-qa.mjs",
  "payment-evidence.mjs"
];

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
  const pins = manifest().baseline.modules;
  for (const name of dependencies) {
    if (typeof modules[name] !== 'string' || sha(modules[name]) !== pins[name])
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
