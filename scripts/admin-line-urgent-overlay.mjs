// The urgent LINE work (slip review, sign-up and renewal, prices, member notices) as an overlay on
// the deployed admin-worker bundle. The deployed bundle is not built from main, so it is not rebuilt:
// the changed modules are added as one self-contained block, and the functions that enter them are
// pointed at that block. Everything else stays byte for byte.
// Pure: importing it never contacts production.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { deployedLogin, TWO_MODEL_ENTRIES, TWO_MODEL_HELPERS } from './admin-two-model-overlay.mjs';

// Module -> the functions other modules call.
export const ENTRIES = Object.freeze({
  'payment-review-runtime': ['handlePaymentReviewRequest'],
  'payment-review-line-recovery': ['tryHandleEmailLessLineRenewalRecovery'],
  'payment-review-auto-context': ['resolveAutomaticPaymentContext'],
  'payment-approved-job-link-dispatch': ['drainApprovedJobLinkNotifications', 'retryExistingApprovedJobLinks'],
  'membership-payment-pending-recovery': ['reconcilePendingMembershipRecoveries'],
  'money-control-worker-home': ['handleMoneyControlWorkerHome'],
  'by-your-request-admin': ['handleByYourRequestAdmin', 'isByYourRequestAdminApi', 'isByYourRequestAdminPage'],
  'kenji-knowledge-runtime': ['handleKenjiKnowledgeRequest'],
  'kenji-public-knowledge-runtime': ['handleKenjiPublicKnowledgeRequest'],
});
const NAMES = Object.values(ENTRIES).flat();
// Used by the job edits below; nothing in the deployed bundle has this name.
const HELPERS = { 'verified-payment-balance': ['withPaymentsCredit'], 'job-orchestrator-owner-ops-runtime': ['byAppointment'] };

// The bundler may append a number to a repeated name and prints Thai text as \u escapes.
const EDITS = [
  ...NAMES.map(name => [name, new RegExp(`^(?:async )?function ${name}\\d*\\([^\\n]*\\) \\{\\n`, 'gm'), `$&  return lineUrgent.${name}(...arguments);\n`]),
  // Jobs: ask Payments for customer credit, and open "start work" when the money was in before the meeting.
  ['job balance', /await (readVerifiedSessionBalance\d*)\(env, (reread\.session|record)\)/g, 'await $1(lineUrgent.withPaymentsCredit(env), $2)', 3],
  ['start work', /  if \(MODEL_COMPLETION_ACTIONS\d*\.has\((action\d*)\) && [^\n]*\n[^\n]*\{ ok: false, error: "completion_write_unconfirmed" \}, 503\);\n  \}\n/g, `$&  if ($1 === "mark_met_customer" && !deferredCollection) {
    const payment = await verifyStartWorkPaymentTruth(env, currentSession).catch(() => ({ ok: false }));
    if (payment.ok) {
      const fresh = await resolveModelSessionContext(req, env, body).catch(() => null);
      if (fresh?.ok && fresh.session.id === savedRecord.id) savedRecord.fields = fresh.session.fields;
    }
  }
`],
  // Jobs agreed without a deposit and paid before the start (#3740, in main but never deployed).
  ['no deposit: allowed', / \|\| deposit === 0 && collection !== "after_work"(?=\) \{\n)/g, ''],
  ['no deposit: both confirm', /if \(deferredCollection && (\["start_travel", "mark_arrived", "start_work"\]\.includes\(action\d*\)\))/g,
    'if ((deferredCollection || curatedTerms?.deposit_amount_thb === 0) && $1'],
  ['no deposit: arrival', /(if \(action\d* === "mark_arrived" && !deferredCollection)(\) \{\n)/g, '$1 && curatedTerms?.deposit_amount_thb !== 0$2'],
  ['no deposit: after work', /  const noDeposit = curatedTerms\?\.deposit_amount_thb === 0;\n/g,
    '$&  const collectAfterWork = noDeposit && curatedTerms.balance_due_when === "after_work";\n'],
  ['no deposit: notice', /noDeposit \? \{ collection_after_work: true \}/g, 'collectAfterWork ? { collection_after_work: true }'],
  ['no deposit: pay link', /( +)\.\.\.noDeposit \? \{ customer_confirmation_url, model_confirmation_url \} : \{ customer_payment_url \},\n/g,
    '$&$1...noDeposit && !collectAfterWork ? { customer_payment_url } : {},\n'],
  ['no deposit: state', /payment_dispatch_state: noDeposit \? "due_after_work" :/g, 'payment_dispatch_state: collectAfterWork ? "due_after_work" : noDeposit ? "due_before_start" :'],
  ['no deposit: amount', /amount_due_thb: noDeposit \? 0 :/g, 'amount_due_thb: collectAfterWork ? 0 :'],
  ['no deposit: Create Job page', /  if\(deposit_amount_thb===0&&balance_due_when!=='after_work'\)throw Error\('[^'\n]*'\);\n/g, ''],
  // Per's queues follow the appointment.
  ['queue: today', /(\nfunction sortJobs\d*\([^\n]*\) \{\n[\s\S]{0,900}?\n)(    return String\(a\.time_only \|\| "99:99"\))/g,
    '$1    const over = (job) => aBucket === 0 && /^(?:cancell?ed|void|declined|rejected|expired|finished|done|closed|completed)$/i.test(String(job.raw_status || "").trim()) ? 1 : 0;\n    if (over(a) !== over(b)) return over(a) - over(b);\n$2'],
  ['queue: closing', /(return POST_WORK\d*\.has\(q\d*\) \|\| q\d* === "closed";\n  \}\))\.map\(/g, '$1.sort(lineUrgent.byAppointment).map('],
  // Changing the model closes the previous model's link and stores one for the new model.
  ['model change: note', /(model_name: target\d*, )(customer_total_thb: amount\d*,)/g, '$1model_changed: changedModel, $2'],
  ['model change: result', /(payment_intent_created: false, )(\.\.\.(plan\d*)\.captainEvidence \?)/g, '$1...$3.changedModel && !$3.captainEvidence ? { model_changed: true } : {}, $2'],
  ['model change: link', /    return new Response\(edited\.body, \{ status: edited\.status, headers: (headers\d*) \}\);\n/g, `    const editResult = await edited.json();
    if (editResult.model_changed !== true) return new Response(JSON.stringify(editResult), { status: edited.status, headers: $1 });
    let modelLink = "unavailable";
    try {
      const reissued = await env.PAYMENTS_WORKER.fetch(new Request("https://payments.internal/v1/internal/confirm/reissue-model", { method: "POST", headers: { "content-type": "application/json", "x-internal-token": env.AUTH_SERVICE_ADMIN_TO_PAYMENTS }, body: JSON.stringify({ session_id: body.session_id }), signal: AbortSignal.timeout(12000) }));
      const renewed = await reissued.json();
      if (reissued.ok && renewed.ok === true && renewed.session_id === body.session_id) modelLink = "renewed";
    } catch {
    }
    return new Response(JSON.stringify({ ...editResult, model_link: modelLink }), { status: edited.status, headers: $1 });
`],
  ['menu links', /\n( +)\["[^"\n]*", "\/internal\/admin\/work\/promotions"\],\n/g,
    '$&$1["แจ้งสมาชิกทาง LINE", "/internal/admin/work/line-notices"],\n$1["แก้ระดับและวันหมดอายุสมาชิก", "/internal/admin/work/membership"],\n'],
  ['menu group', /\/payment\|refund\|shop\|promotions\/\.test\(path\)/g, '/payment|refund|shop|promotions|line-notices/.test(path)'],
];
// Added by #3894, after the urgent release was prepared. If that release ran first, admin-read-fields-overlay.mjs adds these.
export const LATER_EDITS = EDITS.filter(([label]) => /^(?:no deposit|queue): /.test(label));

export function applyEdits(code, edits) {
  let out = code;
  for (const [label, pattern, replacement, count = 1] of edits) {
    assert.equal([...out.matchAll(pattern)].length, count, 'unexpected number of places for: ' + label);
    out = out.replace(pattern, replacement);
  }
  return out;
}
export const BLOCK_BEGIN = '// urgent LINE work: begin (scripts/admin-line-urgent-overlay.mjs)\n', BLOCK_END = '// urgent LINE work: end\n';

// The edits alone, so the release can compare them with the reviewed result.
export function editLineUrgent(code) {
  assert.ok(!code.includes('lineUrgent.'), 'the urgent LINE work is already present');
  for (const name of ['verifyStartWorkPaymentTruth', 'resolveModelSessionContext']) assert.equal(code.split(`\nasync function ${name}(`).length, 2, 'expected one ' + name);
  return applyEdits(code, EDITS);
}

export async function buildLineUrgent({ twoModels = false } = {}) {
  const files = Object.entries({ ...ENTRIES, ...HELPERS }).map(([file, names]) => [`src/${file}.js`, names]);
  if (twoModels) files.push(...Object.entries(TWO_MODEL_ENTRIES).map(([file, names]) => [`src/${file}.js`, names]), ...Object.entries(TWO_MODEL_HELPERS));
  const result = await build({
    stdin: { resolveDir: fileURLToPath(new URL('../admin-worker/', import.meta.url)), loader: 'js',
      contents: files.map(([file, names]) => `export { ${names.join(', ')} } from './${file}';`).join('\n') },
    plugins: twoModels ? [deployedLogin] : [],
    bundle: true, write: false, format: 'iife', globalName: 'lineUrgent', target: 'es2024', keepNames: true, legalComments: 'none',
    external: ['cloudflare:*', 'node:*'], conditions: ['workerd', 'worker', 'browser'], loader: { '.html': 'text', '.txt': 'text' }, logLevel: 'error',
  });
  const code = result.outputFiles[0].text;
  // The deployed login check is newer than the one in main. The block must never carry its own copy.
  // Two-model jobs need the actor, and get it from the deployed check.
  assert.ok(!/verifyCredentialBoundAdminToken/.test(code) && !(twoModels ? /function readCredentialBoundAdminActor/ : /readCredentialBoundAdminActor/).test(code), 'the block must not include a login check');
  return code;
}

export async function overlayLineUrgent(code) {
  const out = editLineUrgent(code), end = out.lastIndexOf('\nexport {\n');
  assert.ok(end > 0, 'expected the export list');
  return out.slice(0, end + 1) + BLOCK_BEGIN + await buildLineUrgent() + BLOCK_END + out.slice(end + 1);
}
