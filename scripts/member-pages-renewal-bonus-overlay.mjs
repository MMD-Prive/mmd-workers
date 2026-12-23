// The live member page still adds the early November bonus (+6 months) to renewals, while
// approval grants the bonus reconfirmed on 2026-11-04 16:00 (Standard +180 days, Premium +1 year).
// This edits only that rule and the two places that depend on it, inside the active module.
// SIGNUP_EDITS carry the signup fixes of the same day; the page source is bundled twice.
// Those and RESUME_EDITS (#3853) are live since 2026-12-23. The next release adds ELITE_EDITS (#3858)
// and then the owner's prices and promotions (#3860, #3861) from member-pages-promotions-patch.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sha256 } from './care-back-november-policy-release.mjs';
import { applyPromotionsPatch } from './member-pages-promotions-patch.mjs';

const RECONFIRMED = '2026-11-04T16:00:00+07:00';
// Reviewed 2026-12-23: bytes of the active module, and of the module this overlay makes from them.
export const LIVE_SHA256 = 'cb8a30ef4d5e7b7bf3c8d508cacf3de9bef5b05a1b10f1a5fa42541605345dc7';
export const CANDIDATE_SHA256 = '9313d2d2d2b0b65ca6aa04fa6f8fba46ab6c5f685ed6d3e84f1dd7b477c93ebd';

const RETURNING_GATE = '    if (actionCode !== "renewal" && !(actionCode === "signup" && !timing2.active)) return null;\n';
export const EDITS = Object.freeze([
  { id: 'renewal bonus rule', before: RETURNING_GATE, after: `    if (actionCode === "renewal" && paidMs >= Date.parse("${RECONFIRMED}")) {
      const reconfirmed = PRIVATE_CARE_BACK[packageCode];
      return reconfirmed ? {
        ...reconfirmed,
        code: "reconfirmed_" + reconfirmed.code,
        starts_at: "${RECONFIRMED}",
        ends_before: PROMO_PUBLIC_ENDS_BEFORE,
        honored_before: PROMO_HONORED_BEFORE
      } : null;
    }
` + RETURNING_GATE },
  // Chat: past the 90-day price window a person still answers, whatever the bonus is.
  { id: 'chat review past 90 days', before: '  if (promotionMonths === 6 && !(',
    after: `  if ((promotionMonths === 6 || now.getTime() >= Date.parse("${RECONFIRMED}")) && !(` },
  // Card: never print an announcement date that has already passed.
  { id: 'announcement end date', before: '    promotion_ends_before: offer.promotion?.ends_before || null,\n',
    after: '    promotion_ends_before: Date.parse(offer.promotion?.ends_before) > Date.now() ? offer.promotion.ends_before : null,\n' },
]);

const INTENT_CALL = '        setBusy(true);\n        try { await call(endpoint, { liff_intent: id }); }';
const CALL_ERROR = '      if (payload.data) render(payload.data);\n';
export const SIGNUP_EDITS = Object.freeze([
  // auth-worker's member resolver judges contact import rows; see hasNoPriorSignupIdentity.
  { id: 'signup clearance', count: 1, before: '&&!n.canonicalAmbiguous&&!Zi(n.display,n.canonicalClientKnown)', after: '&&!Zi(n.display)' },
  { id: 'signup button', count: 2, before: INTENT_CALL,
    after: '        if (id === "signup" && CONFIG.intent !== "signup") { window.location.assign("/member/liff?intent=signup&view=signup"); return; }\n' + INTENT_CALL },
  { id: 'signup review message', count: 2, before: CALL_ERROR,
    after: CALL_ERROR + '      else if (payload?.error?.code === "SIGNUP_ACCOUNT_CHECK_REQUIRED") show("บัญชี LINE นี้มีข้อมูลเดิมในระบบครับ ยังไม่มีการเก็บเงิน กรุณาทักแชต LINE ของ MMD เพื่อให้ตรวจก่อนสมัคร");\n' },
]);

// The two store methods are copied from the tested source, with the names of the live bundle.
const source = readFileSync(new URL('../member-pages-worker/src/liff-gateway-airtable.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const from = source.indexOf('  async openSignupPayments('), to = source.indexOf('  async resolveMembershipReview(');
assert.ok(from > 0 && to > from, 'signup payment methods missing');
export const STORE_METHODS = source.slice(from, to).trim()
  .replaceAll('tableName(', 'Se(').replaceAll('formulaString(', 'qe(').replaceAll('LiffGatewayStorageError', 'L')
  .replaceAll('SIGNUP_PAYMENTS_TABLE', '"tblWGGJJOx5eBvBZJ"').replaceAll('PAYMENT_PROOFS_TABLE', '"tblfJfM4Sqag9zrLi"');
const REVIEW = 'async resolveMembershipReview(t,{forSignup:r=!1}={}){';
const REVIEW_READ = 'if(r){let d=await this.write("GET",i,{query:{filterByFormula:';
const settled = name => ['        failed = !' + name + '.ok;\n        ', 'if (' + name + '.status === 409 && new TextDecoder().decode(bytes).includes(\'"SIGNUP_ACCOUNT_CHECK_REQUIRED"\')) failed = false;\n        '];
const PURCHASE_URL = '      const url = response.ok && payload?.ok === true && payload?.official_verification_required === true\n';
const PRIVATE_PURCHASE = '  async function purchasePrivateMembership(packageCode) {\n';
export const RESUME_EDITS = Object.freeze([
  { id: 'open signup payments', before: REVIEW, after: STORE_METHODS + REVIEW },
  { id: 'signup review', before: REVIEW_READ, after: 'if(r)return await this.openSignupPayments(n)?Ae(!1,"none","none"):Ae(!0,"incomplete","prior_review_or_payment");' + REVIEW_READ },
  { id: 'member: reopen', before: 'await o.writeStarted()}let m=await Rp(t,{sessionId:_,packageItem:i,memberRecordId:d,previousSessionId:u});if(o&&await l.recordSignupPaymentBridge(',
    after: 'var resume=await l.prepareSignupPayment({lineUserId:a.lineUserId,packageCode:i.package_code,amountThb:i.amount_thb,paymentSessionId:_});resume||await o.writeStarted()}let m=await Rp(t,{resumeRef:resume?.paymentRef,sessionId:_,packageItem:i,memberRecordId:d,previousSessionId:u});if(o&&!resume&&await l.recordSignupPaymentBridge(' },
  { id: 'member: intent argument', before: 'async function Rp(e,{sessionId:t,', after: 'async function Rp(e,{resumeRef,sessionId:t,' },
  { id: 'member: intent check', before: 'c.amount!==r.amount_thb||!Ce(c.payment_ref,220)', after: '(resumeRef?c.payment_ref!==resumeRef:c.amount!==r.amount_thb)||!Ce(c.payment_ref,220)' },
  { id: 'private: reopen', before: 'let E="membership";h&&await h.writeStarted();let T=await Lm(r,{session_id:String(l.session_id).trim(),',
    after: 'let E="membership",resume=h?await m.prepareSignupPayment({lineUserId:l.line_user_id,packageCode:a,amountThb:_}):null,paymentSessionId=resume?.paymentSessionId||String(l.session_id).trim();h&&!resume&&await h.writeStarted();let T=await Lm(r,{session_id:paymentSessionId,' },
  { id: 'private: session', before: 'S=Mm(T.payload,l.session_id);', after: 'S=Mm(T.payload,paymentSessionId);' },
  { id: 'private: reference', before: 'if(!S.ok)return Y(t,"PAYMENTS_WORKER_CONTRACT_INVALID"', after: 'if(!S.ok||resume&&S.payment_ref!==resume.paymentRef)return Y(t,"PAYMENTS_WORKER_CONTRACT_INVALID"' },
  { id: 'private: bridge', before: 'if(h){if(await m.recordSignupPaymentBridge(', after: 'if(h){if(resume||await m.recordSignupPaymentBridge(' },
  { id: 'refusal message', count: 2, before: PURCHASE_URL,
    after: '      if (payload?.error?.code === "SIGNUP_ACCOUNT_CHECK_REQUIRED") { show("บัญชี LINE นี้มีข้อมูลเดิมในระบบครับ ยังไม่มีการเก็บเงิน กรุณาทักแชต LINE ของ MMD เพื่อให้ตรวจก่อนสมัคร"); return; }\n' + PURCHASE_URL },
  { id: 'back from payment', count: 2, before: PRIVATE_PURCHASE,
    after: '  window.addEventListener("pageshow", (event) => { if (event.persisted && CONFIG.intent === "signup") window.location.reload(); });\n' + PRIVATE_PURCHASE },
  // A refused signup is an answer with its own message, not a failed load.
  ...[['response32', 'return new Response('], ['response6', 'if (preview && ']].map(([name, next]) => ({ id: 'refusal is an answer: ' + name,
    before: settled(name)[0] + next, after: settled(name).join('') + next })),
]);

// A new customer's Elite order gets the signup record that approval reads, as MMD Member does.
// Members who already exist keep the earlier path. The page itself still offers only MMD Member.
export const ELITE_EDITS = Object.freeze([
  { id: 'elite: intent check', before: 'if(r.package_code==="mmd_member"&&(c.session_id!==t||',
    after: 'if((r.package_code==="mmd_member"||signup)&&(c.session_id!==t||' },
  { id: 'elite: intent argument', before: 'async function Rp(e,{resumeRef,', after: 'async function Rp(e,{signup,resumeRef,' },
  { id: 'elite: intent call', before: 'await Rp(t,{resumeRef:', after: 'await Rp(t,{signup:!!o,resumeRef:' },
  { id: 'elite: signup record', before: '!(a==="mmd_member"||Je.has(a))',
    after: '!(["mmd_member","elite"].includes(a)||Je.has(a))' },
  // The live module sends every package except MMD Member to an older purchase handler.
  { id: 'elite: current handler', before: 'Ur(n.value.package_code)?.package_code!=="mmd_member"?r(e,t):Po(e,t)',
    after: '!["mmd_member","elite"].includes(Ur(n.value.package_code)?.package_code)?r(e,t):Po(e,t)' },
  { id: 'elite: signup lease', before: 'try{return i.package_code==="mmd_member"?await Gt(t,a.lineUserId,s)',
    after: 'try{return i.package_code==="mmd_member"||i.package_code==="elite"&&!a.memberExists?await Gt(t,a.lineUserId,s)' },
]);

export function overlay(code, edits = ELITE_EDITS) {
  for (const { id, before, after, count = 1 } of edits) {
    assert.ok(!code.includes(after), 'already present: ' + id);
    assert.equal(code.split(before).length - 1, count, 'anchor drift: ' + id);
  }
  return edits.reduce((out, { before, after }) => out.split(before).join(after), code);
}

// Refuses any module other than the reviewed one, and any result other than the reviewed one.
export function buildCandidate(bytes) {
  assert.equal(sha256(bytes), LIVE_SHA256, 'active module changed since review');
  const candidate = Buffer.from(applyPromotionsPatch(overlay(bytes.toString('utf8'))));
  assert.equal(sha256(candidate), CANDIDATE_SHA256, 'candidate differs from the reviewed one');
  return candidate;
}
