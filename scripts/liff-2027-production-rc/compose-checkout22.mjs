import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

// Applies only to the reviewed v638 entry. Keep server pricing and verification authoritative.
export function composeCheckout22(source) {
  const prefix = 'var LIFF_SIGNUP22_CLIENT = ';
  const i = source.indexOf(prefix);
  if (i < 0 || i !== source.lastIndexOf(prefix)) throw Error('unexpected client count');
  const end = source.indexOf('\n', i);
  const original = source.slice(i + prefix.length, end).trim().replace(/;$/, '');
  let js = JSON.parse(original);
  const off = "item(plans, 'p', 'ระบบชำระเงินในหน้านี้ยังปิดอยู่ · ยังไม่มีการสร้างรายการชำระเงิน', 'note');";
  if (js.split(off).length !== 3 || !js.includes('function summary(world)')) throw Error('checkout baseline changed');
  const helpers = `
function checkout22(tier, amount, kind) {
  if (!Number.isSafeInteger(amount) || amount <= 0) return;
  const button = action('ไปชำระเงิน ' + baht(amount), submit);
  const message = item(plans, 'p', 'สิทธิ์จะอัปเดตหลังตรวจสอบการชำระเงินแล้ว', 'note');
  message.setAttribute('role', 'status');
  async function post(path, body) {
    const response = await fetch('/member/api/liff/' + path, {
      method: 'POST', credentials: 'same-origin', redirect: 'error', cache: 'no-store',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body), signal: globalThis.AbortSignal?.timeout?.(30000)
    });
    const payload = await response.json();
    if (!response.ok || payload?.ok !== true) throw Error('unavailable');
    return payload;
  }
  async function submit() {
    if (busy || button.disabled || !button.isConnected) return;
    busy = button.disabled = true;
    message.textContent = 'กำลังเตรียมหน้าชำระเงิน…';
    try {
      let quote, target;
      if (kind === 'private') {
        const selected = await post('package', { requested_package_code: tier });
        if (selected.data?.next_screen_key !== 'payment_start' || selected.data.member_resolved !== false) throw Error('selection');
        const { data } = await post('payment-intent', { package_code: tier, payment_stage: 'membership' });
        quote = data.payment_summary;
        if (data.payment_binding_status !== 'canonical_pending' || quote.payment_status !== 'pending' ||
            quote.verification_status !== 'pending' || quote.payment_stage !== 'membership' ||
            !data.grants || Object.values(data.grants).some(Boolean)) throw Error('review');
        target = data.customer_payment_url;
      } else {
        const result = await post(kind === 'renew' ? 'renewal/purchase' : 'public-membership/purchase', { package_code: tier });
        if (result.official_verification_required !== true || result.entitlement_granted !== false ||
            result.evidence_only_until_verified !== true) throw Error('verification');
        quote = result.package;
        target = result.customer_payment_url;
      }
      if (quote.package_code !== tier || quote.amount_thb !== amount) throw Error('quote');
      const url = new URL(target);
      if (url.origin !== 'https://mmdbkk.com' || url.username || url.password || url.hash ||
          url.pathname !== (kind === 'private' ? '/sigil/pay' : '/pay/checkout') ||
          [...url.searchParams.keys()].length !== 1 || !url.searchParams.get('t')) throw Error('destination');
      window.location.assign(url.href);
    } catch {
      message.textContent = 'ยังเปิดหน้าชำระเงินไม่ได้ กรุณาตรวจสอบรายการใน LINE ก่อนทำซ้ำ';
      busy = false;
    }
  }
}
`;
  js = js.slice(js.indexOf('document.addEventListener("DOMContentLoaded"'))
    .replace('function summary(world)', helpers + 'function summary(world)')
    .replace(off, `if (data.member_resolved === false && !data.recovery_binding && data.next_screen_key !== 'account_recovery' && !data.recovery_action && !data.account_recovery) {
    if (world === 'public' && code === 'mmd_member' && catalog) checkout22(code, catalog.amount_thb, 'public');
    if (world === 'private' && isPrivate(code) && privatePrices?.[code]?.duration_days > 0) checkout22(code, privatePrices[code].amount_thb, 'private');
  }`)
    .replace(off, `if (isPrivate(tier) && offer.payment_available === true && offer.entitlement_granted === false &&
      offer.official_verification_required === true) checkout22(tier, offer.amount_thb, 'renew');`)
    .replace("action('กลับหน้าหลัก', home);\n  action('กลับไปเลือกแพ็กเกจ', restart(world)", "action('กลับหน้าหลัก', home, 'secondary-action');\n  action('กลับไปเลือกแพ็กเกจ', restart(world)")
    .replace("bonus ? 'secondary-action' : 'cta'", "'secondary-action'");
  if (!js.startsWith('document.addEventListener') || js.includes(off)) throw Error('bad composition');
  return source.slice(0, i) + prefix + JSON.stringify(js) + ';' + source.slice(end);
}

// Update only the checked-out Signup22 browser code in an assembled checkout
// entry. The worker serving the APIs must already implement the signup decision.
export function composeSignupCheckoutEligibility(source) {
  const marker = 'var LIFF_SIGNUP22_CLIENT = ';
  const start = source.indexOf(marker);
  if (start < 0 || start !== source.lastIndexOf(marker)) throw Error('unexpected client count');
  const end = source.indexOf('\n', start);
  const original = source.slice(start + marker.length, end).trim().replace(/;$/, '');
  let client = JSON.parse(original);
  const replaceOnce = (before, after) => {
    if (client.split(before).length !== 2) throw Error('signup checkout baseline changed');
    client = client.replace(before, after);
  };
  replaceOnce(
    "headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ id_token: token, liff_intent: MODE })",
    "headers: { 'content-type': 'application/json', accept: 'application/json', ...(MODE === 'signup' ? { 'x-mmd-signup-view': 'signup22' } : {}) }, body: JSON.stringify({ id_token: token, liff_intent: MODE })",
  );
  replaceOnce(
    `if (data.member_resolved === false && !data.recovery_binding && data.next_screen_key !== 'account_recovery' && !data.recovery_action && !data.account_recovery) {
    if (world === 'public' && code === 'mmd_member' && catalog) checkout22(code, catalog.amount_thb, 'public');
    if (world === 'private' && isPrivate(code) && privatePrices?.[code]?.duration_days > 0) checkout22(code, privatePrices[code].amount_thb, 'private');
  }`,
    `if (data.signup_checkout_allowed === true && data.member_resolved === false &&
      data.next_screen_key !== 'account_recovery' && data.next_screen_key !== 'manual_review' &&
      !data.recovery_action && !data.account_recovery && !data.review_required) {
    if (world === 'public' && code === 'mmd_member' && catalog) checkout22(code, catalog.amount_thb, 'public');
    else if (world === 'private' && isPrivate(code) && privatePrices?.[code]?.duration_days > 0) checkout22(code, privatePrices[code].amount_thb, 'private');
    else signupAccountStatus();
  } else signupAccountStatus();`,
  );
  replaceOnce(
    "if (selected.data?.next_screen_key !== 'payment_start' || selected.data.member_resolved !== false) throw Error('selection');",
    "if (selected.data?.next_screen_key !== 'payment_start' || selected.data.member_resolved !== false || selected.data.payment_summary?.package_code !== tier || selected.data.payment_summary.amount_thb !== amount) throw Error('selection');",
  );
  replaceOnce(
    "kind === 'renew' ? 'renewal/purchase' : 'public-membership/purchase', { package_code: tier }",
    "kind === 'renew' ? 'renewal/purchase' : 'public-membership/purchase', { package_code: tier, ...(kind === 'public' ? { expected_amount_thb: amount } : {}) }",
  );
  replaceOnce(
    "} catch (e) { busy = false; failed(e, world) }",
    "} catch (e) { busy = false; failed(e, world); if (MODE === 'signup') action('ดู MY STATUS', () => go('status')) }",
  );
  replaceOnce('async function confirmed(data, world) {', `function signupAccountStatus() {
  item(plans, 'p', 'กรุณาตรวจสถานะบัญชีใน MY STATUS ก่อนสมัครหรือชำระเงินครับ', 'note');
  action('ดู MY STATUS', () => go('status'));
}
async function confirmed(data, world) {`);
  replaceOnce(
    "      busy = false;\n    }\n  }\n}\nfunction summary(world)",
    "      busy = false;\n      if (kind !== 'renew') action('ดู MY STATUS', () => go('status'));\n    }\n  }\n}\nfunction summary(world)",
  );
  return source.slice(0, start) + marker + JSON.stringify(client) + ';' + source.slice(end);
}


// Apply the browser change only to an already assembled release module.
// Never modify the input or replace an existing output.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const v641 = process.argv[2] === "--v641";
  const v640 = process.argv[2] === "--v640";
  const [inputFlag, input, outputFlag, output, ...extra] = process.argv.slice(v640 || v641 ? 3 : 2);
  if (inputFlag !== "--input" || !input || outputFlag !== "--output" || !output || extra.length) {
    throw Error("Usage: node compose-checkout22.mjs --input <existing-worker-module> --output <new-worker-module>");
  }
  const source = await readFile(input, "utf8");
  await writeFile(output, v641 ? await composeV641Recovery(source) : v640 ? await composeV640SignupCheckout(source) : composeSignupCheckoutEligibility(source), { flag: "wx" });
}

// Build a release from the exact active Worker. Retain all independent live
// overlays, including HIMA, the gallery and renewal, and the remaining 65 modules.
// node compose-checkout22.mjs --v640 --input <original> --output <candidate>
export async function composeV640SignupCheckout(source) {
  const {createHash} = await import('node:crypto');
  if (createHash('sha256').update(source).digest('hex') !== '03c953fecd20cbe64569a8f212fd330a5219cc141b5082ddfecbeee14b5b75ce') {
    throw Error('Expected the approved member-pages-worker v640 entry');
  }
  const {fileURLToPath} = await import('node:url');
  const root = fileURLToPath(new URL('../../member-pages-worker/src/', import.meta.url));
  const code = await readFile(root + 'model-console-live-entrypoint.js', 'utf8');
  const one = (s, mark) => {
    if (s.split(mark).length !== 2) throw Error('Unexpected checkout dispatch count');
    return s.indexOf(mark);
  };
  const from = one(code, '      const liffPath = ');
  const to = one(code, "      const handler = request.method === 'GET'");
  const dispatcher = code.slice(from, to);
  if (!dispatcher.includes('x-mmd-signup-view') || !dispatcher.includes('isLiffSignupSession')) throw Error('Missing signup guards');
  const entry = [
    "import liffSignupCheckout from './liff-stable-session-binding.js';",
    "import { isLiffSignupSession } from './liff-identity-foundation.js';",
    "import { PUBLIC_JSON_BODY_MAX_BYTES, readBoundedJsonObject } from './bounded-json.js';",
    "import { handlePublicMembershipPayment } from './public-membership-payment.js';",
    "import { getPublicMembershipPackage } from '../../shared/payment-intelligence.mjs';",
    "export async function dispatch(request, scopedEnv, ctx, path) {",
    dispatcher,
    "  return null;",
    "}",
    "export async function publicPurchase(request, env, fallback) {",
    "  if (request.method !== 'POST') return fallback(request,env);",
    "  const parsed = await readBoundedJsonObject(request.clone(), PUBLIC_JSON_BODY_MAX_BYTES);",
    "  if (!parsed.ok) return Response.json({ok:false,error:{code:'INVALID_JSON'}},{status:400});",
    "  if (getPublicMembershipPackage(parsed.value.package_code)?.package_code !== 'mmd_member') return fallback(request, env);",
    "  return handlePublicMembershipPayment(request, env);",
    "}",
  ].join('\n');
  const {build} = await import('esbuild');
  const output = await build({
    stdin: {contents: entry, resolveDir: root}, bundle: true, write: false,
    format: 'iife', globalName: '__mmdSignup22', target: 'es2022', minify: true,
    platform: 'browser', legalComments: 'inline',
  });
  let result = composeSignupCheckoutEligibility(source);
  const purchase = 'if (path === PURCHASE_PATH4) return handlePurchase5(request, env);';
  const scoped = '    return withReferenceWorker(request, env, ctx, async (scopedEnv) => {';
  one(result, purchase);
  one(result, scoped);
  if (result.includes('__mmdSignup22')) throw Error('Existing checkout module');
  result = result.replace(purchase, 'if (path === PURCHASE_PATH4) return __mmdSignup22.publicPurchase(request, env, handlePurchase5);');
  result = result.replace(scoped, scoped + '\n      const signup22Response = await __mmdSignup22.dispatch(request, scopedEnv, ctx, path);\n      if (signup22Response) return signup22Response;');
  return output.outputFiles[0].text + '\n' + result;
}

// Update only the existing recovery routes, owner projection and Status22 client.
// Keep the deployment byte-for-byte pinned, including #3801 checkout and HIMA.
export async function composeV641Recovery(source) {
  const {createHash} = await import('node:crypto');
  if (createHash('sha256').update(source).digest('hex') !== 'f57373cf6d916670fb0e5db416d6f9ed21b19a793043ca64688b3e12258d1a88') {
    throw Error('Expected member-pages-worker v641');
  }
  const {fileURLToPath} = await import('node:url');
  const {build} = await import('esbuild');
  const root = fileURLToPath(new URL('../../member-pages-worker/src/', import.meta.url));
  const output = await build({
    stdin: {contents: 'export { resumeStatusRecovery, handleMemberEmailRecovery } from "./member-email-recovery.js";', resolveDir: root},
    bundle: true, write: false, format: 'iife', globalName: '__mmdRecovery22', target: 'es2022',
    minify: true, platform: 'browser', legalComments: 'inline',
  });
  function replace(s, a, b, count = 1) {
    if (s.split(a).length !== count + 1) throw Error('Recovery baseline changed: ' + a.slice(0, 60));
    return s.replaceAll(a, () => b);
  }
  for (const view of ['safeSessionView', 'safeSessionView2', 'safeSessionView3']) {
    const expression = view + '(gatewayStore, session.session)';
    source = replace(source, expression, expression + '.then(data => __mmdRecovery22.resumeStatusRecovery(request, env, session.session, data))');
  }
  for (const handler of ['handleMemberEmailRecovery', 'handleMemberEmailRecovery2']) {
    source = replace(source, 'finish(await ' + handler + '(request, env))', 'finish(await __mmdRecovery22.handleMemberEmailRecovery(request, env))');
  }
  source = replace(source, 'unresolved: ["review_required",', 'unresolved: ["pending_verification", "email_verified", "approved", "review_required",', 2);
  const raw = await readFile(new URL('./signup22-client.js', import.meta.url), 'utf8');
  const marker = 'var LIFF_SIGNUP22_CLIENT = ';
  const start = source.indexOf(marker) + marker.length;
  const end = source.indexOf(';\n', start);
  const original = source.slice(start, end);
  let client = JSON.parse(original);
  const key = 'function statusRecovery(data) {';
  const insert = raw.slice(raw.indexOf(key), raw.indexOf("  const endpoint = '/member/api/liff/recovery';"));
  if (!insert.includes('data.identity_recovery')) throw Error('Missing review UI');
  client = replace(client, key + '\n', insert);
  const headers = "...(MODE === 'signup' ? { 'x-mmd-signup-view': 'signup22' } : {})";
  client = replace(client, headers, headers + ", ...(MODE === 'status' ? { 'x-mmd-status-view': 'status22' } : {})");
  return output.outputFiles[0].text + '\n' + replace(source, marker + original, marker + JSON.stringify(client));
}
