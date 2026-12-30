import {manifest,sha,pin} from '../../../scripts/qa-owner-member-v330/upload-only.mjs';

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
  if (manifest().baseline.number === 426 && pin(modules) !== manifest().baseline.hash)
    throw Error('QA bundle drift');
  const v426 = pin(modules) === '5f8bcce5acd23284143f4932fe6d62f94684db0fd8a5ea3d2bbe182157b8c68d';
  const pins = v426 ? {
    'kenji-cta-qa.mjs':'2590ae8f849c6b1d391fc7721a101c4dfad2983c4d66b803e1a3344704271c23',
    'staging-access.mjs':'5c87818f94fe24a7e451eef91cce5c9b51b396406d803d60fa290ff13ccb0a81',
    'isolated-qa-staging-worker/renewal-auto.mjs':'5b45df1f7cbe011b806f82110c89bf740e82117cc64719cede468b8af7572d78',
    'liff2027-rc22-qa.mjs':'1f058bb79e0f198610ceb691d93338c426cae9d8c435a9031c1c7d56d0e7043e',
    'payment-evidence.mjs':'21044afb2466e1a4de6104503103c857d29ab835e4c501c46290cda58b10d900'
  } : manifest().baseline.modules;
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
