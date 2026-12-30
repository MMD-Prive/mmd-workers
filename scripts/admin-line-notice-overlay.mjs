// LINE notice after a membership is approved (#3870) as an overlay on the deployed admin-worker
// bundle, on top of the owner offers. Adds one self-contained block and ten small edits.
// Pure: importing it never contacts production.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const inline = path => read(path).replace(/^import .*\n/gm, '').replace(/^export \{[^}]*\}.*\n/gm, '').replace(/^export /gm, '');
const OUTBOX = ['dispatchPaymentNotification', 'drainPaymentNotifications', 'notificationDigest', 'readPaymentNotification'];
const ADDED = names => `// line notices: begin (scripts/admin-line-notice-overlay.mjs)
var lineNotices = ((${[...OUTBOX, 'sendTelegram', 'isOwnerActor'].join(', ')}) => {
${inline('admin-worker/src/membership-line-notice.js')}${inline('admin-worker/src/membership-line-notice-admin.js')}
return { LINE_NOTICE_PATH, handleLineNoticeAdmin, notifyMembershipApproved, drainMembershipNotices };
})(${names.join(', ')});
// line notices: end
`;

// The bundler may append a number to a repeated name.
const EDITS = [
  ['page route', /\(path === (PAGE\d*) \|\| path === ownerOffers\.PROMOTIONS_PATH\) &&/g, '(path === $1 || path === ownerOffers.PROMOTIONS_PATH || path === lineNotices.LINE_NOTICE_PATH) &&'],
  ['data route', /return path === ownerOffers\.PROMOTIONS_PATH && m === "POST" \|\| /g, 'return (path === ownerOffers.PROMOTIONS_PATH || path === lineNotices.LINE_NOTICE_PATH) && m === "POST" || '],
  ['notice page', /  if \(new URL\(request\.url\)\.pathname\.replace\(\/\\\/\+\$\/, ""\) === ownerOffers\.PROMOTIONS_PATH\) return [^\n]*\n/g,
    '$&  if (new URL(request.url).pathname.replace(/\\/+$/, "") === lineNotices.LINE_NOTICE_PATH) return lineNotices.handleLineNoticeAdmin(request, env, actor);\n'],
  ['menu link', /\n( +)\["[^"\n]*", "\/internal\/admin\/work\/promotions"\],\n/g, '$&$1["แจ้งสมาชิกทาง LINE", "/internal/admin/work/line-notices"],\n'],
  ['menu group', /\/payment\|refund\|shop\|promotions\/\.test\(path\)/g, '/payment|refund|shop|promotions|line-notices/.test(path)'],
  ['schedule', /  const \[(result\d*)\] = await Promise\.all\(\[approved, alerts\]\);\n/g,
    '  const notices = lineNotices.drainMembershipNotices(env).catch(() => console.warn("membership_line_notices_unavailable"));\n  const [$1] = await Promise.all([approved, alerts, notices]);\n'],
  ['repeated approval', /( +)previous\.money_truth_already_changed = previous\.money_truth_changed;\n/g,
    '$1if (previous.ok && previous.decision === "approve" && previous.money_truth_changed) previous.membership_line_notice = await lineNotices.notifyMembershipApproved(env, previous);\n$&'],
  ['approval', /  return (json\d*)\(\{\n    ok: true,\n    decision: "approve",\n    proof_id: proofId,\n    audit_event_id: /g,
    '  const membershipLineNotice = await lineNotices.notifyMembershipApproved(env, approval);\n  return $1({\n    ok: true,\n    membership_line_notice: membershipLineNotice,\n    decision: "approve",\n    proof_id: proofId,\n    audit_event_id: '],
  ['renewal recovery', /    return (json\d*)\(\{\n      \.\.\.payload,\n      ok: true,\n      decision: "approve",\n      proof_id: proofId,\n/g,
    '    const membershipLineNotice = await lineNotices.notifyMembershipApproved(env, { payment_ref: paymentRef, payment_stage: "membership" });\n    return $1({\n      ...payload,\n      membership_line_notice: membershipLineNotice,\n      ok: true,\n      decision: "approve",\n      proof_id: proofId,\n'],
  ['scheduled recovery', /  return \{\n    status: "materialized",\n    renewal_record_id: renewal\.id,\n/g,
    '  await lineNotices.notifyMembershipApproved(env, { payment_ref: paymentRef, payment_stage: "membership" });\n$&'],
];

// The edits alone, so the release can compare them with the reviewed result.
export function editLineNotice(code) {
  assert.ok(!code.includes('lineNotices.'), 'the LINE notice is already present');
  let out = code;
  for (const [label, pattern, replacement] of EDITS) {
    assert.equal([...out.matchAll(pattern)].length, 1, 'expected one place for: ' + label);
    out = out.replace(pattern, replacement);
  }
  return out;
}

export function overlayLineNotice(code) {
  const out = editLineNotice(code);
  const one = (pattern, label, text = out) => {
    const found = [...text.matchAll(pattern)];
    assert.equal(found.length, 1, 'expected one ' + label);
    return found[0][1];
  };
  const module = '\n// src/payment-approved-job-link-dispatch.js\n', at = out.indexOf(module);
  assert.ok(at > 0 && out.indexOf(module, at + 1) === -1, 'expected one job link module');
  const rest = out.slice(at + module.length), stop = rest.search(/^\/\/ [\w@./-]+\.(?:mjs|js|ts|mts|html|json|txt|sql)$/m);
  const names = [
    ...OUTBOX.map(name => one(new RegExp(`^async function (${name}\\d*)\\(`, 'gm'), name)),
    one(/^async function (sendTelegram\d*)\(/gm, 'Telegram sender', stop < 0 ? rest : rest.slice(0, stop)),
    one(/^function (isOwnerActor\d*)\(actor\) \{\n  const role = /gm, 'owner check'),
  ];
  const end = out.lastIndexOf('\nexport {\n');
  assert.ok(end > 0, 'expected the export list');
  return out.slice(0, end + 1) + ADDED(names) + out.slice(end + 1);
}
