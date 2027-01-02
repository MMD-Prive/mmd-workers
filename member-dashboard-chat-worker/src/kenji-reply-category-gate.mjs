import {oaMembershipChoice, oaMembershipGrant} from './kenji-oa-membership.mjs';
import { interestCommand } from "./kenji-interest-intake.mjs";
import { isKenjiPerVoiceDecision } from './kenji-line-per-voice-cases.mjs';
import {entryTopicCommand} from './kenji-entry-topics.mjs';
// Explicit opt-in; this module cannot change runtime controls or perform I/O.
export function restrictedReplyCategories(env = {}) {
  return env.KENJI_LINE_REPLY_CATEGORY_MODE === 'approved_qa_promo';
}
// Routing only: category-turn still owns intake, identity and runtime guards.
// General Care Back questions only. Anything about one person's rights, money, coupons,
// bookings or a refusal is left unanswered for the owner, as before.
const careBackName = /care[\s_-]*back(?![a-z])|แคร์\s*แบ็?[คก]/i;
const careBackPrivate = /https?:|www\.|สลิป|(?:โอน|ชำระ|จ่าย)[\s\S]*(?:แล้ว|เรียบร้อย)|คืนเงิน|refund|ของ(?:ผม|ฉัน|ดิฉัน|หนู|เรา|พี่)|ได้(?:รับ)?สิทธิ์(?!\s*อะไร)|สิทธิ์.{0,30}(?:ไหม|มั้ย|มั๊ย|ป่าว|เปล่า|หรือยัง|รึยัง)|(?:ผม|ฉัน|หนู|เรา|พี่).{0,40}(?:ได้ไหม|ได้มั้ย|ได้มั๊ย|ได้อะไร|ได้กี่|สิทธิ์)|เข้าเกณฑ์|ย้อนหลัง|black\s*card|(?<![a-z])s?vip(?![a-z])|คูปอง|โค้ด|coupon|code|ส่วนลด|อวยพร|wish|จอง|นัด|คิว|ยกเลิก|ไม่สนใจ|ไม่เอา|ไม่ต่อ|ไม่ต้อง|หยุดส่ง|เลิกส่ง/i;
const careBackAsk = /[?？]|ไหม|มั้ย|มั๊ย|ยังไง|ไง|อย่างไร|อะไร|เท่าไ|กี่|เมื่อไ|วันไหน|ถึงวัน|หมดเขต|บ้าง|คือ|สนใจ|อยาก|ขอ(?!บ)|รายละเอียด|เงื่อนไข|โปร|ต่อ|สมัคร|how|what|when/i;
function careBackQuestion(event, env) {
  if (!restrictedReplyCategories(env) || ![true,'true'].includes(env.KENJI_LINE_APPROVED_PROMO_ENABLED) ||
      event?.type !== 'message' || event.source?.type !== 'user' || event.message?.type !== 'text' ||
      typeof event.message.text !== 'string') return false;
  // NFKC splits the Thai sara am; join it again so words such as ชำระ still match.
  const raw = event.message.text.normalize('NFKC').replace(/\u0e4d\u0e32/g, '\u0e33').trim();
  if (raw.length > 200 || !careBackName.test(raw) || careBackPrivate.test(raw)) return false;
  const rest = raw.replace(careBackName, '').replace(/ครับ|คับ|ค่ะ|คะ|[\s.!]/g, '');
  return !rest || careBackAsk.test(rest);
}
function careBackExact(event) {
  return /^(?:ต่อ(?:โปร)?\s*care\s*back|\+\s*90\s*วัน|1\s*\+\s*1(?:\s*ปี)?)\s*(?:ครับ|คับ|ค่ะ|คะ)?[.!?]*$/i.test(event.message.text.trim());
}
export function careBackContinuation(event, env) {
  return (restrictedReplyCategories(env) && [true,'true'].includes(env.KENJI_LINE_APPROVED_PROMO_ENABLED) &&
    event?.type === 'message' && event.source?.type === 'user' && event.message?.type === 'text' &&
    typeof event.message.text === 'string' && event.message.text.length <= 80 &&
    careBackExact(event)) || careBackQuestion(event, env);
}
export function isExplicitCategoryCommand(event = {}, env = {}) {
  if (!restrictedReplyCategories(env) || event.type !== 'message' ||
      event.message?.type !== 'text' || event.source?.type !== 'user') return false;
  const command = String(event.message.text || '').normalize('NFKC').trim().toLowerCase();
  return careBackContinuation(event, env) || Boolean(oaMembershipChoice(event, env)) || /^(package|regis|apply)$/.test(command) || Boolean(entryTopicCommand(event)) || Boolean(interestCommand(command));
}
export const CATEGORY_REPLY_GRANT = Symbol('kenji-approved-reply');
const phase2StatusUrl = 'https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22';
const renewalUrl = 'https://miniapp.line.me/2010862595-yT4DCEMc/?intent=renew&view=package';
const careBackRenewalUrl = 'https://liff.line.me/2010862595-yT4DCEMc/?intent=renew&view=renew22';
const phase2Label = 'เช็กสิทธิ์และต่ออายุ';
const phase2Start = Date.parse('2026-11-27T00:00:00+07:00');
const phase2End = Date.parse('2027-01-01T00:00:00+07:00');
const phase2Overview = 'CARE BACK Phase 2 เปิดตรวจสิทธิ์โปร 1+1 ถึง 31 ธ.ค. 2569 เวลา 23:59 น. ตามเวลาไทย สำหรับสมาชิกที่สมัครก่อน 30 ก.ย. 2569 และยังไม่เคยได้รับสิทธิ์ 1+1 ครับ\n\nสมัครใหม่ Standard หรือ Premium และชำระภายใน 31 ธ.ค. 2569 เวลา 23:59 น. ตามเวลาไทย รับเพิ่ม 180 วันครับ\n\nต่ออายุ Premium ตั้งแต่ 27 พ.ย. 2569 และยืนยันยอดภายใน 31 ธ.ค. 2569 เวลา 23:59 น. ตามเวลาไทย ตรวจสิทธิ์โบนัสเพิ่ม 90 วัน ครั้งเดียวต่อบัญชีได้ที่ My Status ครับ หากหลักฐานยังไม่ครบ กรุณารอผลตรวจ ไม่ต้องชำระซ้ำครับ';
const phase2Replies = new Map([
  ['care back', phase2Overview],
  ['promotion', phase2Overview],
  ['โปรเดือนนี้', phase2Overview],
  ['โปรสมาชิก', 'สมาชิกปัจจุบันเช็กสิทธิ์ต่ออายุล่วงหน้าได้ครับ ถ้าเคยเป็นสมาชิกแต่ตรวจไม่พบข้อมูล ยังไม่ต้องสมัครหรือชำระซ้ำ กดปุ่มด้านล่างเพื่อตรวจสถานะใน MY MMD ก่อนครับ'],
]);

export function phase2MyStatusReply(event, env, now) {
  if (!restrictedReplyCategories(env) || ![true, 'true'].includes(env.KENJI_LINE_APPROVED_PROMO_ENABLED) ||
      event?.type !== 'message' || event?.message?.type !== 'text' || event?.source?.type !== 'user' ||
      !Number.isFinite(now) || now < phase2Start || now >= phase2End) return null;
  const command = String(event.message.text || '').normalize('NFKC').trim().toLowerCase();
  const continuation = careBackContinuation(event, env);
  const question = careBackQuestion(event, env) && !careBackExact(event);
  const renew = continuation && !question && command.startsWith('ต่อ') && env.KENJI_LINE_LIFF_MEMBERSHIP_ENABLED === 'true';
  const route = renew ? careBackRenewalUrl : phase2StatusUrl;
  const copy = question
    ? phase2Overview + '\n\nถ้ายังไม่เคยเป็นสมาชิก พิมพ์ “สมัครสมาชิก” ได้เลยครับ'
    : renew
    ? 'ต่ออายุ CARE BACK ด้วย LINE บัญชีเดิมเพื่อตรวจแพ็กเกจ ยอด และวันหมดอายุครับ เงื่อนไข Premium 90 วันต้องยืนยันยอดภายใน 31 ธ.ค. 2569 เวลา 23:59 น. ตามเวลาไทย ตรวจผลได้ที่ My Status เมื่อหลักฐานครบ หากส่งสลิปแล้วไม่ต้องโอนซ้ำครับ'
    : phase2Replies.get(continuation ? 'care back' : command);
  return copy ? {
    text: copy + '\n\n' + route,
    intent: 'approved_promotion',
    reply_source: 'care_back_canonical_public',
    cta_route: route,
  } : null;
}

export function membershipUriButton(decision) {
  if (decision?.reply_source === 'care_back_canonical_public' && decision.intent === 'approved_promotion' &&
      decision.cta_route === phase2StatusUrl && decision.text?.split('\n').at(-1) === phase2StatusUrl) {
    return {label:phase2Label,uri:phase2StatusUrl};
  }
  if (decision?.reply_source === 'care_back_canonical_public' && decision.intent === 'approved_promotion' &&
      decision.cta_route === careBackRenewalUrl && decision.text?.split('\n').at(-1) === careBackRenewalUrl) {
    return {label:'ดูข้อเสนอต่ออายุ',uri:careBackRenewalUrl};
  }
  const routes = [
    'https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22',
    renewalUrl,
  ];
  if (decision?.reply_source === 'category_my_status' && decision.intent === 'approved_command' &&
      decision.cta_type === 'identity_verification' && decision.cta_route === routes[0]) {
    return {label:'ยืนยันตัวตนใน MY MMD',uri:routes[0]};
  }
  if (decision?.reply_source === 'category_my_status' && decision.intent === 'approved_command' &&
      decision.cta_type === 'membership_status' && decision.live_truth_verified === true &&
      decision.cta_route === routes[0] && decision.text?.endsWith('เปิด MY STATUS → ' + routes[0])) {
    return {label:'ดูสถานะสมาชิก',uri:routes[0]};
  }
  return decision?.reply_source === 'category_checkpts' && decision.intent === 'approved_command' &&
    routes.includes(decision.cta_route) && decision.text?.endsWith(`เปิด My MMD → ${decision.cta_route}`)
    ? {label:'เปิด My MMD',uri:decision.cta_route} : null;
}
export function categoryReplyTransportAllowed(env, token, text, button = null, extras = []) {
  if (env?.KENJI_LINE_REPLY_CATEGORY_MODE !== 'approved_qa_promo') return true;
  const grant = env[CATEGORY_REPLY_GRANT];
  const buttonMatches = grant?.button
    ? button?.label === grant.button.label && button?.uri === grant.button.uri && Object.keys(button).length === 2
    : !button;
  return Boolean(grant && grant.token === token && grant.text === text && buttonMatches &&
    Array.isArray(extras) && extras.length === 0);
}
export function withCategoryReplyGrant(env, token, decision) {
  if (env?.KENJI_LINE_REPLY_CATEGORY_MODE !== 'approved_qa_promo') return env;
  const membershipChoice = oaMembershipGrant(env, decision);
  if (membershipChoice) return {...env, [CATEGORY_REPLY_GRANT]: Object.freeze({token, text:decision.text, button:null, membershipChoice})};
  if (!decision?.text || !(isKenjiPerVoiceDecision(decision) ||
      decision.intent === 'approved_promotion' ||
      (decision.intent === 'safe_conversation' && decision.reply_source === 'category_public_model' &&
        decision.model_success === true && /^(true|1|yes|on)$/i.test(String(env.LINE_KENJI_MODEL_ENABLED))) ||
      (decision.intent === 'approved_command' && /^category_(private_navigation|public_navigation|checkpts|my_status|package|regis|apply|interest|private_info|membership_intro|models|jobs|profile_link|model_request_clarify|model_request_external|model_request_booking)$/.test(decision.reply_source)))) return env;
  const button = membershipUriButton(decision);
  return {...env, [CATEGORY_REPLY_GRANT]: Object.freeze({token, text:decision.text, button:button ? Object.freeze(button) : null})};
}

export function approvedCategoryReply(event, env = {}, adapters = {}) {
  const enabled = value => value === true || value === 'true';
  if (env.KENJI_LINE_REPLY_CATEGORY_MODE !== 'approved_qa_promo') return null;
  if (event?.source?.type !== 'user' || event?.type !== 'message' || event.message?.type !== 'text') return null;
  const raw = String(event.message.text || '').trim();
  if (!raw || raw.length > 1200) return null;
  try {
  // No identity, payment proof, eligibility, or conversational state is an
  // authority for public Q&A or advertising copy.
  if (/สลิป|โอนแล้ว|ชำระแล้ว|จ่ายแล้ว|คืนเงิน|ของผม|ของฉัน|ของหนู|ได้สิทธิ์แล้ว|ได้สิทธิ์ไหม|เข้าเกณฑ์/i.test(raw)) return null;
  // Q&A belongs exclusively to native LINE OA, even if an old FAQ flag is on.
  const now = adapters.now ?? Date.now();
  const start = Date.parse('2026-10-31T00:00:00+07:00');
  if (enabled(env.KENJI_LINE_APPROVED_PROMO_ENABLED) && Number.isFinite(now) && now >= start &&
      /^(?:มีโปรอะไร|มีโปรอะไรบ้าง|โปร(?:โมชั่น)?|care[\s_-]*back|แคร์แบค)[?？!\s]*(?:ครับ|ค่ะ)?$/i.test(raw)) {
    // Canonical campaign copy owns the public wave and its expiry, not this gate.
    // This is an overview of three cohorts, never a classification of this user.
    const reply = adapters.careBackOctoberReply?.('care_back_overview', raw, now);
    const routes = new Set([
      'https://miniapp.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup&world=private',
      'https://miniapp.line.me/2010862595-yT4DCEMc/?intent=status&view=overview',
    ]);
    if (typeof reply?.text === 'string' && reply.text.trim() && reply.text.length <= 4500 &&
        routes.has(reply.route) && typeof reply.label === 'string' && reply.label.length <= 30) {
      // A single bounded text message retains the exact canonical URI/query.
      return {text: `${reply.text}\n${reply.label} → ${reply.route}`, intent: 'approved_promotion', reply_source: 'care_back_canonical_public'};
    }
  }
  // No currently verified replacement campaign: silence, never a stale CTA.
  return null;
  } catch {
    return null;
  }
}
