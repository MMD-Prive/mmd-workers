// Jobs with two models (#3895) for the deployed admin-worker bundle, after the phase1 stage.
// The job pages, change requests, owner queue and payouts there are the same source as main, so their
// entry points move to the added block. The model's own work page is edited in place. Pure.
import assert from 'node:assert/strict';

export const TWO_MODEL_ENTRIES = Object.freeze({
  'owner-job-edit': ['handleOwnerJobEdit', 'isOwnerJobEditRequest'],
  'customer-change-resolution': ['previewCustomerChange', 'resolveCustomerChange'],
  'admin-dashboard-jobs': ['projectJobs'],
  'hype-cross-system-stuck-sla': ['buildCrossSystemStuckSlaWatch'],
  'job-orchestrator-owner-ops-runtime': ['applyOwnerJobAction', 'listOwnerJobActions', 'readPayoutRetryAction'],
  'model-payout-destination': ['deliverPayoutJournal'],
  'model-payout-read': ['readModelPayout'],
});
// Used by the edits below.
export const TWO_MODEL_HELPERS = Object.freeze({
  'src/owner-job-edit-coordinator.js': ['JobEditJournal'],
  '../shared/paired-job.mjs': ['moneyRecordFor', 'pairedFirstId'],
  '../shared/model-travel-store.mjs': ['readTravelSession'],
});
export const usesTwoModels = code => code.includes('lineUrgent.handleOwnerJobEdit(');

const EDITS = [
  ...Object.values(TWO_MODEL_ENTRIES).flat().map(name => [name, new RegExp(`^(?:async )?function ${name}\\d*\\([^\\n]*\\) \\{\\n`, 'gm'), `$&  return lineUrgent.${name}(...arguments);\n`]),
  ['edit journal', /new JobEditJournal\(ctx\.storage, env\)/g, 'new lineUrgent.JobEditJournal(ctx.storage, env)'],
  // The second model's row has no customer of its own.
  ['travel: customer', /(if \(!\/\^U\[0-9a-f\]\{32\}\$\/i\.test\(line\d*\) && !member\d*\.length)(\) throw travelError\("travel_customer_unlinked"\);)/g, '$1 && !lineUrgent.pairedFirstId(record.fields)$2'],
  // The customer already hears about the trip from the first model's row.
  ['travel: notice', /(async function notifyTravelEvent\(env, record, id, kind = "submission"\) \{\n[\s\S]{0,300}?return safe\d*\(null\);\n)/g, '$1  if (lineUrgent.pairedFirstId(record?.fields)) return { delivered: false, status: "covered_by_first_model" };\n'],
  // The block uses the deployed login check, never a copy.
  ['login', /\nexport \{\n(?=[^{}]*\};?\s*$)/g, '\nfunction deployedAdminLogin(request, env) {\n  return readCredentialBoundAdminActor(request, env);\n}$&'],
  ['money of the job', /^function modelSessionResponseSession\(tables\d*, record\) \{\n/gm, `// For the second model of a job: the customer's job, with this model's own acknowledgement.
function modelSessionMoneyRecord(env, record) {
  return lineUrgent.moneyRecordFor(record, (id) => lineUrgent.readTravelSession(env, id), env);
}
function modelSessionMoneyError(error) {
  return error?.message === "paired_job_changed" ? modelSessionJson({ ok: false, error: "paired_job_changed" }, 409) : modelSessionJson({ ok: false, error: "payment_gate_not_ready" }, 503);
}
$&`],
];

// Function -> exact edits inside it: [pattern, replacement, places (1 when omitted)].
const INSIDE = {
  modelSessionResponseSession: [
    [/(\(tables\d*, record)\) \{/g, '$1, money = record) {'],
    [/privateDepositConfirmationPending\(\{\}, fields\d*\)/g, 'privateDepositConfirmationPending({}, money?.fields || {})'],
    [/readCuratedPaymentTerms\(fields\d*\)/g, 'readCuratedPaymentTerms(money?.fields)'],
  ],
  handleModelSessionCurrent: [
    [/  const view = modelSessionResponseSession\((context\d*)\.tables, \1\.session\);\n  view\.payout = await readModelPayout\(env, \1\.session, view\);\n  view\.customer_payment = await readModelCustomerPayment\(env, \1\.session, view\);\n/g, `  let money;
  try {
    money = await modelSessionMoneyRecord(env, $1.session);
  } catch (error) {
    return modelSessionMoneyError(error);
  }
  const paired = money !== $1.session;
  const view = modelSessionResponseSession($1.tables, $1.session, money);
  view.payout = await readModelPayout(env, $1.session, view, money);
  view.customer_payment = await readModelCustomerPayment(env, money, paired ? { ...view, session_id: money.fields.session_id } : view);
  if (paired && view.customer_payment.session_id) view.customer_payment.session_id = view.session_id;
`],
  ],
  verifyStartWorkPaymentTruth: [
    [/      session_id: (session\d*)\.session_id,\n/g, '$&      ...$1.paired_session_id ? { paired_session_id: $1.paired_session_id } : {},\n'],
  ],
  applyModelSessionAction: [
    [/  const state\d* = normalizeSessionState\(stateInfo\.state\);\n/g, `  let money;
  try {
    money = await modelSessionMoneyRecord(env, reread.session);
  } catch (error) {
    return modelSessionMoneyError(error);
  }
  const paired = money !== reread.session;
$&`],
    [/readCuratedPaymentTerms\(reread\.session\.fields\)/g, 'readCuratedPaymentTerms(money.fields)'],
    [/modelSessionResponseSession\(reread\.tables, reread\.session\)/g, 'modelSessionResponseSession(reread.tables, reread.session, money)', 2],
    [/(=== "mark_work_finished" && deferredCollection)( && curatedTerms\.deposit_amount_thb > 0)/g, '$1 && !paired$2', 2],
    [/  const currentSession = [^\n]*\n/g, `$&  // Bills belong to the customer's job, also when the second model is the one who arrives or starts.
  const billedSession = paired ? { ...currentSession, session_id: money.fields.session_id, paired_session_id: currentSession.session_id } : currentSession;
`],
    [/privateThirtyPercentDeposit\(reread\.session\.fields\)/g, 'privateThirtyPercentDeposit(money.fields)'],
    [/privateDepositConfirmationPending\(env, reread\.session\.fields\)/g, 'privateDepositConfirmationPending(env, money.fields)'],
    [/(readVerifiedSessionBalance\d*\(lineUrgent\.withPaymentsCredit\(env\), )reread\.session\)/g, '$1money)', 2],
    [/jobAcknowledgements\(env, reread\.session\.fields\)/g, 'jobAcknowledgements(env, money.fields)'],
    [/activateFinalPaymentAfterArrival\(env, currentSession\)/g, 'activateFinalPaymentAfterArrival(env, billedSession)'],
    [/verifyStartWorkPaymentTruth\(env, currentSession\)/g, 'verifyStartWorkPaymentTruth(env, billedSession)', 2],
    [/modelSessionResponseSession\(reread\.tables, savedRecord\)/g, 'modelSessionResponseSession(reread.tables, savedRecord, paired ? money : savedRecord)'],
  ],
};

export function editTwoModels(code, applyEdits) {
  assert.ok(!usesTwoModels(code), 'two-model jobs are already present');
  let out = applyEdits(code, EDITS);
  for (const [name, edits] of Object.entries(INSIDE)) {
    const found = [...out.matchAll(new RegExp(`^(?:async )?function ${name}\\([^\\n]*\\{\\n[\\s\\S]*?\\n\\}$`, 'gm'))];
    assert.equal(found.length, 1, 'expected one ' + name);
    const [{ 0: before, index }] = found;
    out = out.slice(0, index) + applyEdits(before, edits.map(([pattern, to, count]) => [name + ' ' + pattern.source.slice(0, 60), pattern, to, count])) + out.slice(index + before.length);
  }
  return out;
}

// Lets the block call the deployed login check.
export const deployedLogin = {
  name: 'deployed-login',
  setup(build) {
    build.onResolve({ filter: /\/credential-bound-admin-session\.js$/ }, args => args.namespace === 'deployed-login' ? undefined : { path: args.path, namespace: 'deployed-login', pluginData: args.resolveDir });
    build.onLoad({ filter: /.*/, namespace: 'deployed-login' }, args => ({ resolveDir: args.pluginData, loader: 'js',
      contents: `export * from ${JSON.stringify(args.path)};\nexport const readCredentialBoundAdminActor = (request, env) => deployedAdminLogin(request, env);` }));
  },
};
