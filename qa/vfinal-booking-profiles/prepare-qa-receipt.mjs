// Offline delta against the deployed QA modules only. No uploads, bindings or asset changes.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const runtime = 'renewal-3528/member-pages-worker/src/member-app-api-runtime.js';
const inputs = {
  'mmd-isolated-qa-staging': {
    'staging-access.mjs':'c7ed93dd4536e6daa9dc1b0f92ea58e667dca3e32f0010d6370f584718cf2e74',
    'vfinal-qa-authority.mjs':'3edcc58743cd3b3e1dfac0b80840b23ef792c3c70c1c5da50cc3060d18915efe',
    'qa-linked-receipt.mjs':'8c8dc93d9ce8a50e29e1a57e01d5b00483b8b00cff8ba5e44a2392dff48ea744',
    'private-handoff/customer-identity.mjs':'bf450d5bf67855813ad1d44fd589d148a0782edb88df2ab93332b6dcd11e1365',
    'auth-worker/src/paid-term-scope.mjs':'fcd4c38a3425870787d2a5eacbbb537dbd0f7741748674f28e95f6a4a94770fc',
    'member-entitlement-resolver.js':'2e06992fcd9b40d8b375d6bae5aaeddef6e6b001f59c6e29dac254e051d0628d',
  },
  'member-pages-worker-staging': {
    'qa-native-entry.mjs':'99e165c9abfb7674bc3572362fef593b1c7d48fcda54ce035a3b6b61995ffc4f',
    'shared.mjs':'656622a81d8aada2e851f5803c2e53d5371cafdecc61a154c9169088d186537f',
    'member-preview.mjs':'67edc300d60e936b6fe85c5d6faa61058b22033a23ba8c9a80898f831dade6ee',
    'vfinal-line-qa-entry.mjs':'14e7a59aa57bc2187b40d06da2d071b1bcfe4247116c61f881cfad663c1bffba',
    'qa-session-store.mjs':'cd26e15c75771782165fe5c730a6ebc7f0a2b2101bb7f5f6900ac4cdf64a2d4a',
    [runtime]:'2c100b07c938e6049792a6d17513b98b175a29817f6e4beb97c3341c170f0d69',
  },
  'member-dashboard-chat-worker-staging': {
    'shared.mjs':'56ed91b76aa8ee49662e37316bd18659dda4db1af995f14cc3401c6e3d09cbd9',
    'vfinal-staging-mount.mjs':'9be0132abe113627b1e6354bdc368ee97392febd6d211569f2eab219fa970ff3',
    'front-gate-index.js':'ac7d8da0dba9e10ad3b4937dd898a3f8a9c15ef04fd9690db1b11527c968ec4d',
  }
};

function once(src, anchor, replacement) {
  if (src.split(anchor).length !== 2) throw Error('Unexpected staging adapter input');
  return src.replace(anchor, () => replacement);
}
const local = file => readFileSync(new URL(file,import.meta.url),'utf8');

function isolated(modules) {
  const directory = once(modules['staging-access.mjs'], '    const links = qaCustomerLinks(env);',
    `    return await readQaDirectory(env, account, membershipView, mark, startLoad);
  } catch {
    return {status:503, step};
  }
}

// Called after either the original isolated session check or the private QA service binding.
export async function readQaDirectory(env, account, membershipView, mark = null, startLoad = null) {
  let step = 'account-link';
  try {
    const statusRead = membershipView && typeof mark === 'function';
    const links = qaCustomerLinks(env);`);
  const authority = `import {subjectDigest} from './private-handoff/customer-identity.mjs';
import {readQaDirectory} from './staging-access.mjs';
import {verifyLinkedQaReceipt,loadQaReceiptBytes} from './qa-linked-receipt.mjs';
import {readSigilReceipt} from './qa-sigil-receipt.mjs';
` + once(modules['vfinal-qa-authority.mjs'], '  async isApprovedLineSubject(subject) {',
    `  async readSigilReceipt(subject) {
    if (!await this.isApprovedLineSubject(subject)) return null;
    return readSigilReceipt(this.env,subject,{
      qaCustomerLinks,subjectDigest,readQaDirectory,loadQaReceiptBytes,verifyLinkedQaReceipt
    });
  }
  async isApprovedLineSubject(subject) {`);
  return {'qa-sigil-receipt.mjs':local('qa-sigil-receipt.mjs'),
    'staging-access.mjs':directory,'vfinal-qa-authority.mjs':authority};
}

const prior = '57f6d893acc6a48c113481346819efad92aa9afba4d6db086508b6c17776e421';
const release = '2a2ee7a24eb5a29e68865941f61284237634780067df7d6b005c74f54d69966a';
function pages(modules) {
  let entry = `import {readMemberAppSession} from './${runtime}';
import {scopeReceipt,readQaPage,resolveQaSigil,bookingMembership,isBookingPage} from './qa-receipt-pages.mjs';
` + modules['qa-native-entry.mjs'];
  entry = once(entry,'    const env = this.env;', '    const env = scopeReceipt(this.env);');
  entry = once(entry,'check=>this.fetch(check)',
    "check=>isBookingPage(new URL(request.url).pathname) ? bookingMembership(check,env,readMemberAppSession) : this.fetch(check)");
  entry = once(entry,'    return handle(request, {',
    '    return readQaPage(request,env,readMemberAppSession,()=>handle(request, {');
  entry = once(entry,'    }, this.ctx);','    }, this.ctx));');
  entry = once(entry, "const resolvedSubject=lane==='sigil'?data.line_user_id:fixture;",
    `if (lane==='sigil') return resolveQaSigil(env,data.line_user_id,data.purpose);
    if (lane!=='curated') return deny();
    const resolvedSubject=fixture;`);

  // The hosted preview includes its own bundled guard. Preserve that guard for every other route.
  const guard = 'm.ok!==!0||m.data?.authority!=="canonical_member_account_v1"||m.data.brand_audience!=="sigil"||m.data.access!=="granted"||m.data.displayOnly===!0||!["active","grace"].includes(m.data.status)';
  const preview = "import {acceptsQaBooking,isBookingPage} from './qa-receipt-pages.mjs';\n" +
    once(modules['member-preview.mjs'],guard,
      'isBookingPage(o)?!acceptsQaBooking(m.data??m,t,o):('+guard+')');
  // The preview bundle pins its base href and two font URLs independently from the Gateway.
  if (preview.split(prior).length !== 4) throw Error('Unexpected preview asset pins');
  return {'qa-native-entry.mjs':entry,'member-preview.mjs':preview.replaceAll(prior,release),
    'shared.mjs':once(modules['shared.mjs'],prior,release),
    'qa-receipt-pages.mjs':local('qa-receipt-pages.mjs')};
}

export function prepareQaReceipt(worker, modules) {
  if (!Object.hasOwn(inputs,worker)) throw Error('Staging workers only');
  for (const [name,hash] of Object.entries(inputs[worker])) {
    if (typeof modules[name] !== 'string' || createHash('sha256').update(modules[name]).digest('hex') !== hash)
      throw Error('Check staging source before preparing '+name);
  }
  if (worker === 'mmd-isolated-qa-staging') return isolated(modules);
  if (worker === 'member-pages-worker-staging') return pages(modules);
  // Only GET, same origin and locked release via the existing staging preview router.
  return {'shared.mjs':once(modules['shared.mjs'],'export const routes = new Map([',
    "export const routes = new Map([\n  ['/api/member/app/history','GET'],")};
}
