import {
  handleKenjiKnowledgeWorkflowRequest,
  isKenjiKnowledgeWorkflowRequest,
} from "./kenji-knowledge-airtable-adapter.js";
import { isUnverifiedKenjiPromotionKnowledge } from "../../shared/kenji-retired-promotion-knowledge.mjs";
import { withLiveMembershipPrices } from "./kenji-live-membership-prices.js";

const AIRTABLE_API = "https://api.airtable.com/v0";

export const KENJI_KNOWLEDGE_AUTH_ME_PATH = "/v1/admin/auth/me";
export const KENJI_KNOWLEDGE_META_PATH = "/v1/admin/kenji/knowledge/meta";
export const KENJI_KNOWLEDGE_LIST_PATH = "/v1/admin/kenji/knowledge/list";
export const KENJI_KNOWLEDGE_DRAFT_PATH = "/v1/admin/kenji/knowledge/draft";
export const KENJI_KNOWLEDGE_PUBLISHED_PATH = "/v1/internal/kenji/knowledge/published";
export const KENJI_KNOWLEDGE_RETRIEVE_PATH = "/v1/admin/kenji/knowledge/retrieve";
export const KENJI_KNOWLEDGE_DETAIL_PREFIX = "/v1/admin/kenji/knowledge/";

const DEFAULT_BASE_ID = "appsV1ILPRfIjkaYg";
const DEFAULT_TABLE_ID = "tblsLd1uVOtG2kHoU";
const ADMIN_GATE_SESSION_COOKIE = "mmd_admin_gate_v1";
const ADMIN_GATE_TTL_MS = 8 * 60 * 60 * 1000;
const ADMIN_GATE_ALLOWED_BASE_URLS = new Set([
  "https://mmdbkk.com",
  "https://www.mmdbkk.com",
  "https://mmdprive.webflow.io",
  "https://mmdprive.com",
]);

const FIELD = Object.freeze({
  knowledgeId: "knowledge_id",
  title: "title",
  category: "category",
  language: "language",
  customerAnswer: "customer_answer",
  internalInstruction: "internal_instruction",
  allowedChannels: "allowed_channels",
  responseMode: "response_mode",
  riskLevel: "risk_level",
  status: "status",
  effectiveFrom: "effective_from",
  sourcePath: "source_path",
  sourceRef: "source_ref",
  owner: "owner",
  reviewedBy: "reviewed_by",
  reviewNote: "review_note",
  payloadJson: "payload_json",
  allowedAudience: "allowed_audience",
  workflowStage: "workflow_stage",
  workflowVersion: "workflow_version",
  lastCommandId: "last_command_id",
  workflowUpdatedAt: "workflow_updated_at",
});

const STATIC_CANONICAL_CARDS = Object.freeze([
  {
    id: "kenji_20_001_role",
    title: "Kenji AI 2.0 — Member Concierge Role",
    category: "admin_policy",
    language: "th",
    status: "active",
    response_mode: "handoff_required",
    risk_level: "medium",
    source_path: "line_ofc/kenji-2.0",
    customer_answer:
      "ผมช่วยดูเส้นทางที่เหมาะกับ request ของคุณก่อนนะครับ บาง request ต้องให้ MMD พิจารณาความเหมาะสมก่อน โดยเฉพาะ Private Talent, MMS Wellness, Partner Venue หรือ access ที่มีรายละเอียดเฉพาะ",
    internal_instruction:
      "Kenji is routing brain only. Never sell access, approve, confirm funds, confirm booking, or act as final approver.",
  },
  {
    id: "kenji_20_002_route_map",
    title: "Kenji AI 2.0 — MMD Website CTA Map",
    category: "faq",
    language: "th",
    status: "active",
    response_mode: "auto_reply_allowed",
    risk_level: "medium",
    source_path: "docs/knowledge/KENJI_WEBSITE_CTA_MAP_V1_20260929.md",
    customer_answer:
      "บอกได้เลยครับว่าต้องการ หา Model / จอง / สมัครสมาชิก / MY MMD / ชำระเงิน / MMS / TMIB / Partner / Shop แบบไหน ผมจะส่งลิงก์หน้าเว็บที่ตรงให้ครับ ถ้าเป็นเรื่องที่มีสถานะเฉพาะบัญชี เช่น Payment, Membership, คิว หรือสิทธิ์ ผมจะยึดหน้าที่ระบบส่งให้และไม่เดาสถานะแทนครับ",
    internal_instruction:
      "CTA MAP 2026-12-19: Membership signup (Public and Private) -> https://liff.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup22; select world inside LIFF. Renewal / CARE BACK renewal -> https://liff.line.me/2010862595-yT4DCEMc/?intent=renew&view=renew22; MY STATUS -> https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22. Black Card signup/info -> https://mmdbkk.com/blackcard/black-card (takes precedence over generic signup). Open LIFF in LINE to verify account; do not assert account-specific price, rights or status before verified display. Public 690/1 year is not Private pricing. Owner-confirmed 2026-12-19: Renew22 supports bank transfer for renewal. Do not apply the old blanket Payment OFF rule to Renew22 bank transfer. Signup22 and other payment channels remain subject to their existing controls. Transfer evidence is not verified payment or entitlement.  Public /hall, /find, /profiles, /services/companion, /booking, /tmib, /tmib/stories, /pay/membership, /rules/customer; /public/access only for explicit access/identity context. Website member control: guest -> /member/login, verified -> /member/profile. Direct LINE MY STATUS -> https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22 and remains in LIFF. Web MY MMD app-specific routes: /my-mmd/, /my-mmd/profile, /my-mmd/membership, /my-mmd/points, /my-mmd/history, /my-mmd/coupons, /my-mmd/payments, /my-mmd/orders; requests -> /member/requests; generic payment-status fallback -> /member/payments. Private: /sigil/start, signup https://liff.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup22, renewal https://liff.line.me/2010862595-yT4DCEMc/?intent=renew&view=renew22, /sigil/booking, /sigil/recovery, /blackcard/black-card, exact backend /sigil/pay?t=.... MMS: /male-massage/home, /male-massage/how-to-use, /male-massage/member/mms-booking, /male-massage/therapists/relax-spa, /apply/mms-therapist. Partner: /partner, /partner/apply and partner_type lanes, /partner/model/recommend-model-apply?source=model-to-model, /sigil/model/dashboard/partner-login, /partner/terms, /partner/dashboard. Model: /apply/public-model, /apply/public-model/onboarding, /sigil/model/dashboard, /rules/model. Shop: /mmd-shop, /mmd-shop/order, /mmd-shop/rules, /my-mmd/orders. Care Back: /promotion/6-years-care-back, /promotion/6-years-care-back/wish, /my-mmd/coupons. Never invent URL/payment_ref; never use CTA click as business truth. Avoid fresh /sigil/pay/renew, /sigil/pay/renewal, /pay/renewal, default /confirm/payment-proof, stale /recovery or legacy /member/membership.",
  },
  {
    id: "kenji_tmib_story_canon_v1",
    title: "Kenji — TMIB Character + Episode Canon",
    category: "faq",
    language: "th",
    status: "active",
    response_mode: "auto_reply_allowed",
    risk_level: "medium",
    source_path: "member-pages-worker/src/tmib-episode-catalog.js",
    customer_answer:
      "ตอนนี้ TMIB มีเรื่องที่ Live แล้ว 1 ตอนครับ — ACT 001 · Four Strangers, One Summer\n\nตัวหลักคือ HITO, HIEI, HIRO และ HIMA: HITO ตรงและเป็นหลักของกลุ่ม, HIEI เงียบแต่สังเกตเก่ง, HIRO นิ่งและอบอุ่น, HIMA สดใสขี้เล่นแต่มีมุมอ่อนไหว\n\nดู TMIB → https://mmdbkk.com/tmib\nดู Stories → https://mmdbkk.com/tmib/stories\nACT 001 → https://mmdbkk.com/tmib/act-001",
    internal_instruction:
      "TMIB CANON 2026-09-29. Current live episode catalog has exactly 1 episode: ACT 001, title Four Strangers, One Summer; Thai private-reader title ก่อนที่ทั้งสี่จะเรียกกันว่าเพื่อน. HITO = direct/organized/caring anchor; HIEI = quiet/observant/action-oriented support; HIRO = calm/warm/grounding base; HIMA = lively/playful/lightens mood with a sensitive side. Keep descriptions spoiler-light. Browse /tmib; stories /tmib/stories; story /tmib/act-001. Single episode price is 299 THB; eligible verified membership is included, but access/payment entitlement is backend truth. Never claim ACT 002+ exists until the server-owned episode catalog does.",
  },
  {
    id: "kenji_20_008_membership_intake_catalog",
    title: "Kenji AI 2.0 — Public + Private Membership Catalog",
    category: "membership",
    language: "th",
    status: "active",
    response_mode: "auto_reply_allowed",
    risk_level: "medium",
    source_path: "/pay/membership",
    customer_answer:
      "ค่าสมัครใหม่ฝั่ง Public มี 3 ระดับครับ\n• MMD Member — 690 บาท / 1 ปี · เริ่มต้นใช้บริการ MMD Companion ตามขอบเขตที่แต่ละคนเปิด\n• Elite — 4,990 บาท / 2 ปี · กลุ่มพรีเมียม + Exclusive MMD news ตามสิทธิ์ปัจจุบัน\n• Red Card — 11,499 บาท / 1 ปี · งานดินเนอร์และเดตพิเศษตามคิวที่เปิดรับ\n\nPrivate มี Standard และ Premium ครับ\n• Standard — 1,199 บาท / 1 ปี\n• Premium — 2,999 บาท / 2 ปี\n• สมัครใหม่ 23–31 ธ.ค. 2569 (X'MAS) รับเพิ่ม 180 วัน: Standard 1 ปี + 180 วัน · Premium 2 ปี + 180 วัน\n• CARE BACK: Premium ต่ออายุ 27 พ.ย. ถึง 31 ธ.ค. 2569 +90 วัน ครั้งเดียวต่อบัญชี (สมัครใหม่ช่วง X'MAS รับ +180 วัน ไม่บวก 90 วันเพิ่ม) · Standard เดิมต่ออายุ +180 วัน · Premium เดิมต่ออายุ +1 ปีตามเงื่อนไข\n• ราคาต่ออายุขึ้นกับยอดใช้บริการยืนยันแล้ว 365 วัน (Standard 10,000 · Premium 20,000) ถ้ายอดไม่ถึงเกณฑ์ใช้ราคาและระยะสมัครใหม่ และหมดอายุเกิน 90 วันให้เปอร์ตรวจก่อนชำระ\n• Black Card มีหน้าสมัครเฉพาะ\n\nราคาต่ออายุ Public ขึ้นกับยอดใช้บริการย้อนหลัง 365 วันครับ เปิดผ่าน LINE บัญชีเดิมเพื่อตรวจยอดก่อนโอน หากประวัติไม่ครบหรือยอดไม่ตรง กรุณารอตรวจสอบก่อนครับ\n\nสมัคร Public / Private (เลือกประเภทใน LIFF) → https://liff.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup22\nต่ออายุ → https://liff.line.me/2010862595-yT4DCEMc/?intent=renew&view=renew22\nสมัคร Black Card → https://mmdbkk.com/blackcard/black-card\nอยากดูหนุ่มจาก TMIB ที่สนใจ → https://mmdbkk.com/tmib\n\nถ้ามีลิงก์ชำระเฉพาะรายการจาก MMD แล้ว ใช้ลิงก์นั้นต่อได้เลยครับ สิทธิ์จริงเริ่มหลัง Official Verify และยังไม่ถือว่าเลือกคน/คิวสำเร็จจนกว่า MMD จะยืนยัน",
    internal_instruction:
      "PUBLIC RENEWAL 2026-12-20 (policy only, not a live quote): regular / special THB on verified trailing 365-day service spend, inclusive thresholds: mmd_member 590 / 490 at >=5000, elite 4490 / 3990 at >=20000, red_card 10499 / 9499 at >=50000. Never use signup prices for renewal. Do not calculate from chat, assume cross-world spend, promise a discount or direct payment on missing history, expired or unresolved accounts or conflicting offers. Request review; only verified Renew22 determines the payable amount. Do not apply to Private or CARE BACK. PUBLIC MEMBERSHIP CANON 2026-09-29: mmd_member = 690 THB / 365 days; elite = 4,990 THB / 730 days; red_card = 11,499 THB / 365 days. Benefit wording follows webflow/pay/membership/README.md; do not promise a specific person, celebrity, date, booking, hidden content or availability. Red Card is the highest PUBLIC tier and is not Black Card/VIP/SVIP. Public and Private signup = https://liff.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup22; select world inside LIFF; Black Card signup = https://mmdbkk.com/blackcard/black-card; open LIFF in LINE and never assert account-specific price, rights or status before verified display; Public 690 is not Private pricing; backend exact payment = /pay/checkout?t=.... If customer asks which TMIB guy they want/like, send /tmib as discovery/preference only; browsing is not assignment/availability truth. Private Standard/Premium signup = https://liff.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup22; renewal = https://liff.line.me/2010862595-yT4DCEMc/?intent=renew&view=renew22; exact Private/Service payment = /sigil/pay?t=.... Generic payment status fallback = /member/payments. Preserve signed URLs exactly, never mint payment_ref, never request duplicate proof already pending, and never confirm payment, membership, booking, availability, Black Card, VIP, SVIP or access from chat alone. PRIVATE PRICING & PROMOTIONS 2026-12-24: Standard signup 1199 THB / 1 year; Premium signup 2999 THB / 2 years. Renewal price depends on verified trailing 365-day service spend: Standard renewal 1000 / Premium renewal 2500 (1-year renewal base) at >=10000 / >=20000. When spend is verified below the threshold, including a fully checked history with zero services (zero spend), quote the signup price and term (Standard 1199 / 1 year, Premium 2999 / 2 years) with no bonus; unknown, stale, blocked or under-review history is never zero and goes to owner review. Expired over 90 days requires owner review. X'MAS signup paid 23-31 Dec 2026: Standard 1199 = 1 year + 180 days; Premium 2999 = 2 years + 180 days. CARE BACK through 31 Dec 2026: Premium +90 days once per account for a signup before 23 Dec or a renewal paid 27 Nov-31 Dec; an X'MAS signup gets +180 days only, never +180 and +90 together; eligible existing Premium renewal may add +1 year; existing Standard renewal +180 days. Never promise a personal bonus, price or expiry before verified display; only Signup22/Renew22 determines the payable amount.",
  },
  {
    id: "kenji_20_012_my_mmd_trust_rule",
    title: "Kenji AI 2.0 — MY MMD Trust Rule",
    category: "membership",
    language: "th",
    status: "active",
    response_mode: "handoff_required",
    risk_level: "critical",
    source_path: "docs/architecture/MY_MMD_TRUST_RULE_V1.md",
    customer_answer:
      "MY MMD จะยึดสถานะจากข้อมูลสมาชิกและสิทธิ์ที่ MMD ยืนยันได้ครับ หากระบบกำลังดึงประวัติเดิมจะไม่สรุป Guest หรือแต้มจากค่าชั่วคราว และเมื่อข้อมูลต้องให้ MMD ตรวจต่อ ระบบจะคงสถานะไว้ให้ตรวจโดยไม่ให้ลูกค้าต้องเริ่มใหม่ครับ",
    internal_instruction:
      "CANONICAL MY MMD TRUST RULE 2026-09-19: Verified LINE + protected/canonical evidence never resolves to Guest. Guest is only a successful proven negative canonical lookup with no Canonical Client and no protected marker. Historical reconstruction authority is recovery KV state only: checking/in_progress = loading; reconciled = terminal complete; review_required = terminal with bounded manual review; blocked = fail-closed. Missing membership_start or historical expiry alone MUST NOT create recovery_pending. Active VIP/SVIP/Black Card without canonical expiry uses durable first-connect +2y active-through and MUST NOT slide per request. Points MUST remain pending/null while recovery is checking/in_progress and temporary 0 MUST NOT be finalized. Owner QA uses /internal/admin/my-mmd/recovery and server-side evidence instead of repeated customer E2E. Never ask a customer to reopen MY MMD merely for QA when Owner diagnostic/log/KV evidence is sufficient. Re-contact customer only for a real customer-visible blocker. This rule overrides older missing-metadata pending logic.",
  },
  {
    id: "kenji_20_007_drop_690_guard",
    title: "Kenji AI 2.0 — Public Membership 690 Safety Guard",
    category: "admin_policy",
    language: "th",
    status: "active",
    response_mode: "handoff_required",
    risk_level: "critical",
    source_path: "webflow/customer-facing-routing",
    customer_answer:
      "MMD Member 690 เป็น Public Membership จริงครับ ไม่ใช่ pay-to-view หรือ instant unlock หากต้องการสมัครให้เปิด https://liff.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup22 ผ่าน LINE และเลือกประเภทสมาชิกภายใน LIFF โดยราคา 690 บาทเป็น Public เท่านั้น ส่วน Private Membership หรือค่าบริการจะใช้ signed /sigil/pay?t=... ตามรายการที่ backend สร้างให้ หลักฐานที่ส่งแล้วไม่ต้องส่งซ้ำ และสิทธิ์จะมีผลหลัง MMD Official Verify เท่านั้น",
    internal_instruction:
      "MMD Member 690 is an active Public Membership product, not pay-to-view and not instant unlock. Public and Private membership signup starts at https://liff.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup22; Public payment uses the exact signed /pay/checkout?t=... only when backend intent returns it. TMIB single-episode purchases use the same public checkout. Private membership/service payments use exact signed /sigil/pay?t=.... Otherwise use /member/payments for existing payment status. Proof is evidence only until Official Verify. Never mint a replacement payment_ref or request proof resubmission when one is pending.",
  },
  {
    id: "kenji_20_006_payment_proof",
    title: "Kenji AI 2.0 — Canonical Payment Handoff",
    category: "payment",
    language: "th",
    status: "active",
    response_mode: "handoff_required",
    risk_level: "critical",
    source_path: "/member/payments",
    customer_answer:
      "ถ้าต้องไปต่อเรื่องการชำระเงิน เปิดรายการเดิมที่ https://mmdbkk.com/member/payments ได้เลยครับ ถ้า MMD มีลิงก์ชำระเฉพาะรายการให้แล้ว ใช้ลิงก์นั้นตรง ๆ: Public Membership / TMIB ใช้ /pay/checkout?t=... ส่วน Private Membership / Service ใช้ /sigil/pay?t=... ครับ ถ้ามี payment ref หรือส่งหลักฐานไว้แล้ว ใช้รายการเดิมต่อได้เลยและไม่ต้องส่งหลักฐานซ้ำ หลักฐานยังเป็น evidence จนกว่า MMD จะตรวจและอัปเดตสถานะทางการ",
    internal_instruction:
      "Canonical payment handoff 2026-09-19: exact backend-issued /pay/checkout?t=... is Public Membership/TMIB payment+proof; exact backend-issued /sigil/pay?t=... is Private Membership/Black Card/Service payment+proof. Do not convert between surfaces. Without a current signed payment URL, use /member/payments for status/history/navigation. /sigil/pay/renew, /sigil/pay/renewal and /pay/renewal are compatibility redirects only and must not be sent as fresh payment/renewal CTAs. /confirm/payment-proof remains legacy/manual no-ref compatibility only. Proof is evidence only. Never say paid, verified, approved, activated or successful before Money Truth confirms; never ask for duplicate proof or mint a replacement payment_ref.",
  },
  {
    id: "kenji_20_009_web_forbidden_terms",
    title: "Kenji AI 2.0 — Web Forbidden Terms Guard",
    category: "admin_policy",
    language: "th",
    status: "active",
    response_mode: "handoff_required",
    risk_level: "critical",
    source_path: "webflow/customer-facing-copy",
    customer_answer:
      "ผมจะใช้ถ้อยคำที่ปลอดภัยและให้ MMD ตรวจสอบก่อนเสมอครับ ถ้ามีเรื่องชำระเงินหรือ access ผมจะพาไปหน้าที่ถูกต้องและใช้คำว่า รับหลักฐานแล้ว / รอตรวจยอดจริง / MMD ตรวจยอดจริง เท่านั้น",
    internal_instruction:
      "Forbidden customer-facing examples: Payment Successful, Paid, Verified, Approved, ชำระเงินสำเร็จแล้ว, อนุมัติแล้ว, ยืนยันแล้ว, จ่ายแล้ว, ระบบ, ทีม, Admin, Staff, Operator, Handler, MMD Assistant, MMS Assistant, Chang, Ewvon, Ops Owner, Sales Owner. Preferred: MMD, Companion, รับหลักฐานแล้ว, รอตรวจยอดจริง, MMD ตรวจยอดจริง, ส่งหลักฐานให้ MMD ตรวจสอบ.",
  },
  {
    id: "kenji_20_011_care_back_2026",
    title: "Kenji AI 2.0 — CARE BACK 2026 Final Lock",
    category: "promotion",
    language: "th",
    status: "active",
    response_mode: "auto_reply_allowed",
    risk_level: "critical",
    source_path: "/promotion/6-years-care-back",
    customer_answer:
      "CARE BACK เป็นสิทธิ์ดูแลกลับที่ MMD ตรวจจากสถานะและประวัติจริงครับ หากต้องการต่ออายุ เปิด https://liff.line.me/2010862595-yT4DCEMc/?intent=renew&view=renew22 ผ่าน LINE เพื่อตรวจข้อเสนอเฉพาะบัญชี เริ่มจากยืนยันผ่าน LINE แล้วส่ง Birthday Wish ให้บันทึกสำเร็จก่อน คูปองส่วนตัว 10% จึงจะเปิดได้ 1 ครั้งและมีอายุ 30 วันหลัง activation ส่วน Membership และ Points จะมีผลหลัง MMD ตรวจข้อมูล การสมัคร หรือการชำระเงินที่เกี่ยวข้องเรียบร้อยแล้วเท่านั้นครับ",
    internal_instruction:
      "Renewal CTA (owner 2026-12-19): https://liff.line.me/2010862595-yT4DCEMc/?intent=renew&view=renew22. MY STATUS: https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22. Open in LINE; never assert eligibility or account-specific price before verified display. Final lock 2026-08-19. One idempotent claim only. Login/identity alone never issues a coupon or points. Wish saved is mandatory before coupon activation. Existing current/grace: canonical Verify grants +1 year from real expiry. Existing expired: canonical Verify grants +1 year from Verify; +150 points still require a later verified renewal/payment. New Standard +150, New Premium +250, approved special selection up to +350 after verified membership/payment. Trial/Guest Pass has no automatic welcome points. Reconcile only verified payments at 100 THB = 1 Point. Proof is evidence only. Black Card is review only; VIP is not a package; SVIP is private Per review. Reject new claims after 2026-09-30 while allowing existing verified claims to resume. Never mutate payment, membership, points, coupon, Black Card, or SVIP from browser/chat.",
  },
]);

export function isKenjiKnowledgeRequest(path, method = "GET") {
  const normalizedMethod = clean(method).toUpperCase();
  if (normalizedMethod === "OPTIONS" && isKenjiKnowledgePath(path)) return true;
  if ((normalizedMethod === "GET" || normalizedMethod === "HEAD") && path === KENJI_KNOWLEDGE_AUTH_ME_PATH) return true;
  if ((normalizedMethod === "GET" || normalizedMethod === "HEAD") && path === KENJI_KNOWLEDGE_META_PATH) return true;
  if ((normalizedMethod === "GET" || normalizedMethod === "HEAD") && path === KENJI_KNOWLEDGE_LIST_PATH) return true;
  if ((normalizedMethod === "GET" || normalizedMethod === "HEAD") && path === KENJI_KNOWLEDGE_PUBLISHED_PATH) return true;
  if ((normalizedMethod === "POST" || normalizedMethod === "HEAD") && path === KENJI_KNOWLEDGE_RETRIEVE_PATH) return true;
  if ((normalizedMethod === "POST" || normalizedMethod === "HEAD") && path === KENJI_KNOWLEDGE_DRAFT_PATH) return true;
  if (isKenjiKnowledgeWorkflowRequest(path, normalizedMethod)) return true;
  if ((normalizedMethod === "GET" || normalizedMethod === "HEAD") && isKnowledgeDetailPath(path)) return true;
  return false;
}

export function isKenjiKnowledgePath(path) {
  return path === KENJI_KNOWLEDGE_AUTH_ME_PATH ||
    path === KENJI_KNOWLEDGE_META_PATH ||
    path === KENJI_KNOWLEDGE_LIST_PATH ||
    path === KENJI_KNOWLEDGE_DRAFT_PATH ||
    path === KENJI_KNOWLEDGE_PUBLISHED_PATH ||
    path === KENJI_KNOWLEDGE_RETRIEVE_PATH ||
    isKenjiKnowledgeWorkflowRequest(path, "GET") ||
    isKenjiKnowledgeWorkflowRequest(path, "POST") ||
    isKnowledgeDetailPath(path);
}

export async function handleKenjiKnowledgeRequest(request, env = {}, options = {}) {
  const url = new URL(request.url);
  const path = normalizePath(url.pathname);
  const method = request.method.toUpperCase();
  const cors = corsHeaders(request, env);

  if (method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

  const originOk = isAllowedOrigin(request, env);
  if (!originOk) return withCors(json({ ok: false, error: "origin_not_allowed" }, 403, request), cors);

  if (!isKenjiKnowledgeRequest(path, method)) {
    return withCors(json({ ok: false, error: "not_found" }, 404, request), cors);
  }

  const authed = await resolveAuthorization(request, env, options);
  if (!authed) {
    return withCors(json({ ok: false, authenticated: false, error: "unauthorized" }, 401, request), cors);
  }

  if (isKenjiKnowledgeWorkflowRequest(path, method)) {
    const workflowResponse = await handleKenjiKnowledgeWorkflowRequest(request, env, {
      actor: options.actor,
    });
    return withCors(workflowResponse, cors);
  }

  if (path === KENJI_KNOWLEDGE_AUTH_ME_PATH) {
    return withCors(jsonForMethod(request, {
      ok: true,
      authenticated: true,
      worker: "admin-worker",
      scope: "internal_admin",
      source: "admin-worker",
      mode: "kenji_knowledge_runtime_auth",
    }), cors);
  }

  if (path === KENJI_KNOWLEDGE_META_PATH) {
    const storage = storageStatus(env);
    return withCors(jsonForMethod(request, {
      ok: true,
      source: "admin-worker",
      mode: "kenji_knowledge_runtime",
      storage,
      table: storage.table,
      supports: {
        list: true,
        detail: true,
        draft_persist: storage.persisted,
        published_runtime: true,
        internal_published_retrieval: true,
        fallback_static_cards: true,
      },
      static_count: STATIC_CANONICAL_CARDS.length,
    }), cors);
  }

  if (path === KENJI_KNOWLEDGE_LIST_PATH) {
    const query = parseListQuery(url.searchParams);
    const result = await loadKnowledgeCards(env, { ...query, publishedOnly: false });
    return withCors(jsonForMethod(request, {
      ok: true,
      source: "admin-worker",
      mode: "kenji_knowledge_list",
      data_status: result.cards.length ? result.data_status : "empty",
      storage: result.storage,
      query,
      cards: result.cards,
      items: result.cards,
      count: result.cards.length,
      total: result.cards.length,
      has_more: false,
    }, result.status), cors);
  }

  if (path === KENJI_KNOWLEDGE_PUBLISHED_PATH) {
    const result = await loadKnowledgeCards(env, { publishedOnly: true, limit: 100 });
    result.cards = await withLiveMembershipPrices(result.cards, env);
    return withCors(jsonForMethod(request, {
      ok: true,
      source: "admin-worker",
      mode: "published_runtime",
      data_status: result.cards.length ? result.data_status : "empty",
      storage: result.storage,
      cards: result.cards,
      items: result.cards,
      count: result.cards.length,
      total: result.cards.length,
      has_more: false,
    }, result.status), cors);
  }

  if (path === KENJI_KNOWLEDGE_RETRIEVE_PATH) {
    if (method === "HEAD") {
      return withCors(jsonForMethod(request, {
        ok: true,
        source: "admin-worker",
        mode: "kenji_internal_published_retrieval",
      }), cors);
    }
    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return withCors(json({ ok: false, error: "invalid_json" }, 400, request), cors);
    const queryText = clean(parsed.data.query || parsed.data.text || parsed.data.customer_message);
    if (!queryText) return withCors(json({ ok: false, error: "query_required" }, 400, request), cors);
    const result = await loadKnowledgeCards(env, {
      publishedOnly: true,
      language: clean(parsed.data.language || "th") || "th",
      limit: 100,
    });
    const matches = rankKenjiKnowledgeForInternalDraft(await withLiveMembershipPrices(result.cards, env), {
      query: queryText,
      category: parsed.data.category,
      limit: parsed.data.limit || 6,
    });
    return withCors(json({
      ok: true,
      source: "admin-worker",
      mode: "kenji_internal_published_retrieval",
      data_status: matches.length ? result.data_status : "empty",
      context_only: true,
      live_truth_wins: true,
      customer_delivery_allowed: false,
      storage: result.storage,
      query: queryText,
      matches,
      items: matches,
      count: matches.length,
    }, result.status), cors);
  }

  if (path === KENJI_KNOWLEDGE_DRAFT_PATH) {
    if (method === "HEAD") {
      return withCors(jsonForMethod(request, { ok: true, source: "admin-worker", mode: "kenji_knowledge_draft" }), cors);
    }
    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return withCors(json({ ok: false, error: "invalid_json" }, 400, request), cors);
    const result = await persistDraft(env, parsed.data);
    return withCors(json({
      ok: result.ok,
      source: "admin-worker",
      mode: "kenji_knowledge_draft",
      draft_received: true,
      storage: result.storage,
      card: result.card || null,
      record_id: result.record_id || null,
      error: result.error || undefined,
    }, result.status), cors);
  }

  if (isKnowledgeDetailPath(path)) {
    const id = path.slice(KENJI_KNOWLEDGE_DETAIL_PREFIX.length);
    if (!isSafeId(id)) return withCors(json({ ok: false, error: "invalid_id", id }, 400, request), cors);
    const result = await loadKnowledgeCards(env, { publishedOnly: false, q: id, limit: 100 });
    const card = result.cards.find((item) => item.id === id || item.knowledge_id === id);
    if (!card) return withCors(json({ ok: false, source: "admin-worker", mode: "kenji_knowledge_read", error: "not_found", id, storage: result.storage }, 404, request), cors);
    return withCors(jsonForMethod(request, { ok: true, source: "admin-worker", mode: "kenji_knowledge_read", storage: result.storage, card }), cors);
  }

  return withCors(json({ ok: false, error: "not_found" }, 404, request), cors);
}

async function loadKnowledgeCards(env, query = {}) {
  const storage = storageStatus(env);
  let cards = [];
  let dataStatus = "static_fallback";

  if (storage.persisted) {
    try {
      cards = await fetchAirtableCards(env, query);
      dataStatus = cards.length ? "live" : "empty";
    } catch (error) {
      return {
        status: 200,
        storage: { ...storage, persisted: false, reason: String(error?.message || error || "airtable_failed"), fallback: "static_canonical_cards" },
        data_status: "static_fallback",
        cards: filterCards(STATIC_CANONICAL_CARDS.map(normalizeStaticCard), query),
      };
    }
  } else {
    cards = STATIC_CANONICAL_CARDS.map(normalizeStaticCard);
  }

  return {
    status: 200,
    storage,
    data_status: dataStatus,
    cards: filterCards(cards, query),
  };
}

async function fetchAirtableCards(env, query = {}) {
  const baseId = knowledgeBaseId(env);
  const tableId = knowledgeTableId(env);
  const limit = clampLimit(query.limit || 100);
  const params = new URLSearchParams({
    maxRecords: String(limit),
    pageSize: String(Math.min(limit, 100)),
  });

  const formula = airtableFormula(query);
  if (formula) params.set("filterByFormula", formula);
  params.append("sort[0][field]", FIELD.effectiveFrom);
  params.append("sort[0][direction]", "desc");
  params.append("sort[1][field]", FIELD.title);
  params.append("sort[1][direction]", "asc");

  const response = await fetch(`${AIRTABLE_API}/${baseId}/${encodeURIComponent(tableId)}?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${env.AIRTABLE_API_KEY}`,
      "Content-Type": "application/json",
    },
  });
  if (!response.ok) throw new Error(`airtable_knowledge_${response.status}`);
  const payload = await response.json();
  const records = Array.isArray(payload.records) ? payload.records : [];
  return records.map(recordToCard).filter(Boolean);
}

async function persistDraft(env, body = {}) {
  const storage = storageStatus(env);
  const card = normalizeDraft(body);
  if (!storage.persisted) {
    return { ok: true, status: 200, storage, card, record_id: null };
  }

  const response = await fetch(`${AIRTABLE_API}/${knowledgeBaseId(env)}/${encodeURIComponent(knowledgeTableId(env))}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.AIRTABLE_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ records: [{ fields: cardToAirtableFields(card) }], typecast: true }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, status: response.status, storage, card, error: payload.error?.message || `airtable_create_${response.status}` };
  }
  const record = Array.isArray(payload.records) ? payload.records[0] : null;
  return { ok: true, status: 200, storage, card: record ? recordToCard(record) : card, record_id: record?.id || null };
}

function recordToCard(record = {}) {
  const fields = record.fields || {};
  const id = clean(fields[FIELD.knowledgeId]) || record.id;
  const payload = parsePayload(fields[FIELD.payloadJson]);
  return compact({
    id,
    knowledge_id: id,
    record_id: record.id,
    title: clean(fields[FIELD.title]) || id,
    category: clean(fields[FIELD.category]) || payload.category,
    language: clean(fields[FIELD.language]) || payload.language || "th",
    customer_answer: clean(fields[FIELD.customerAnswer]) || payload.customer_answer,
    answer: clean(fields[FIELD.customerAnswer]) || payload.customer_answer,
    internal_instruction: clean(fields[FIELD.internalInstruction]) || payload.internal_instruction,
    allowed_channels: arrayValue(fields[FIELD.allowedChannels]),
    allowed_audience: arrayValue(fields[FIELD.allowedAudience]),
    response_mode: clean(fields[FIELD.responseMode]) || payload.response_mode,
    risk_level: clean(fields[FIELD.riskLevel]) || payload.risk_level,
    status: clean(fields[FIELD.status]) || payload.status,
    effective_from: clean(fields[FIELD.effectiveFrom]),
    source_path: clean(fields[FIELD.sourcePath]) || payload.source_path,
    source_ref: clean(fields[FIELD.sourceRef]) || payload.source_ref,
    owner: clean(fields[FIELD.owner]) || payload.owner,
    reviewed_by: clean(fields[FIELD.reviewedBy]) || payload.reviewed_by,
    review_note: clean(fields[FIELD.reviewNote]) || payload.review_note,
    payload_json: payload,
    workflow_stage: clean(fields[FIELD.workflowStage]) || payload.workflow?.stage,
    workflow_version: Number(fields[FIELD.workflowVersion] || payload.workflow?.version || 1),
    last_command_id: clean(fields[FIELD.lastCommandId]),
    workflow_updated_at: clean(fields[FIELD.workflowUpdatedAt]),
    updated_at: clean(fields[FIELD.workflowUpdatedAt]) || record.createdTime || clean(fields.updated_at),
  });
}

function normalizeStaticCard(card) {
  return compact({
    ...card,
    knowledge_id: card.id,
    allowed_channels: ["LINE_OFC", "Webflow", "SIGIL Board", "Admin Console"],
    effective_from: "2026-08-20",
    owner: "Boss Per",
    reviewed_by: "Boss Per",
    payload_json: {},
  });
}

function normalizeDraft(body = {}) {
  const title = clean(body.title || body.name || "Kenji Knowledge Draft").slice(0, 180);
  const id = sanitizeId(body.knowledge_id || body.id || `kenji_draft_${Date.now().toString(36)}`);
  // Draft intake is intentionally incapable of changing Production behavior.
  // Review and Publish require separate explicit endpoints and audit policy.
  const status = "draft";
  return compact({
    id,
    knowledge_id: id,
    title,
    category: clean(body.category || "admin_policy"),
    language: clean(body.language || "th"),
    customer_answer: clean(body.customer_answer || body.answer || body.copy || body.content || ""),
    answer: clean(body.customer_answer || body.answer || body.copy || body.content || ""),
    internal_instruction: clean(body.internal_instruction || body.instruction || body.note || ""),
    allowed_channels: arrayValue(body.allowed_channels || body.channels || ["Admin Console"]),
    allowed_audience: arrayValue(body.allowed_audience || body.audience || []),
    response_mode: clean(body.response_mode || "draft_only"),
    risk_level: clean(body.risk_level || "medium"),
    status,
    effective_from: clean(body.effective_from || new Date().toISOString().slice(0, 10)),
    source_path: clean(body.source_path || "internal/admin/kenji-knowledge"),
    source_ref: clean(body.source_ref || "kenji-knowledge-runtime"),
    owner: clean(body.owner || "Boss Per"),
    reviewed_by: clean(body.reviewed_by || ""),
    review_note: clean(body.review_note || "Created through Kenji Knowledge runtime draft endpoint."),
    payload_json: {
      ...(body.payload_json && typeof body.payload_json === "object" ? body.payload_json : {}),
      workflow: {
        stage: "draft",
        version: 1,
        qa_snapshot: null,
        audit_log: [],
      },
    },
    workflow_stage: "draft",
    workflow_version: 1,
    workflow_updated_at: new Date().toISOString(),
  });
}

function cardToAirtableFields(card) {
  return compact({
    [FIELD.knowledgeId]: card.knowledge_id || card.id,
    [FIELD.title]: card.title,
    [FIELD.category]: card.category,
    [FIELD.language]: card.language,
    [FIELD.customerAnswer]: card.customer_answer,
    [FIELD.internalInstruction]: card.internal_instruction,
    [FIELD.allowedChannels]: card.allowed_channels,
    [FIELD.allowedAudience]: card.allowed_audience,
    [FIELD.responseMode]: card.response_mode,
    [FIELD.riskLevel]: card.risk_level,
    [FIELD.status]: card.status,
    [FIELD.effectiveFrom]: card.effective_from,
    [FIELD.sourcePath]: card.source_path,
    [FIELD.sourceRef]: card.source_ref,
    [FIELD.owner]: card.owner,
    [FIELD.reviewedBy]: card.reviewed_by,
    [FIELD.reviewNote]: card.review_note,
    [FIELD.payloadJson]: JSON.stringify(card.payload_json || {}, null, 2),
    [FIELD.workflowStage]: card.workflow_stage,
    [FIELD.workflowVersion]: card.workflow_version,
    [FIELD.workflowUpdatedAt]: card.workflow_updated_at,
  });
}

function airtableFormula(query = {}) {
  const filters = [];
  if (query.publishedOnly) {
    filters.push("OR({status} = 'active', {status} = 'approved')");
  } else if (query.status) {
    const status = query.status === "published" ? "active" : query.status;
    filters.push(`{status} = '${escapeFormula(status)}'`);
  }
  if (query.language) filters.push(`{language} = '${escapeFormula(query.language)}'`);
  if (query.category) filters.push(`{category} = '${escapeFormula(query.category)}'`);
  if (query.q) {
    const q = escapeFormula(query.q.toLowerCase());
    filters.push(`OR(FIND('${q}', LOWER({knowledge_id} & '')), FIND('${q}', LOWER({title} & '')), FIND('${q}', LOWER({customer_answer} & '')), FIND('${q}', LOWER({internal_instruction} & '')))`);
  }
  if (!filters.length) return "";
  return filters.length === 1 ? filters[0] : `AND(${filters.join(",")})`;
}

function filterCards(cards, query = {}) {
  let result = Array.isArray(cards) ? cards.slice() : [];
  if (query.publishedOnly) result = result.filter((card) => ["active", "approved", "published"].includes(clean(card.status).toLowerCase()) && !isUnverifiedKenjiPromotionKnowledge(card));
  if (query.status) result = result.filter((card) => clean(card.status).toLowerCase() === clean(query.status).toLowerCase() || (query.status === "published" && clean(card.status).toLowerCase() === "active"));
  if (query.language) result = result.filter((card) => clean(card.language).toLowerCase() === clean(query.language).toLowerCase());
  if (query.category) result = result.filter((card) => clean(card.category).toLowerCase() === clean(query.category).toLowerCase());
  if (query.q) {
    const needle = clean(query.q).toLowerCase();
    result = result.filter((card) => JSON.stringify(card).toLowerCase().includes(needle));
  }
  return result.slice(0, clampLimit(query.limit || 100));
}


export function rankKenjiKnowledgeForInternalDraft(cards = [], input = {}) {
  const query = normalizeRetrievalText(input.query || input.text || input.customer_message);
  if (!query) return [];
  const category = clean(input.category).toLowerCase();
  const limit = Math.max(1, Math.min(20, Number(input.limit) || 6));

  return (Array.isArray(cards) ? cards : [])
    .filter(isPublishedRetrievalCard)
    .filter((card) => !isUnverifiedKenjiPromotionKnowledge(card))
    .map((card) => {
      const payload = card?.payload_json && typeof card.payload_json === "object" && !Array.isArray(card.payload_json)
        ? card.payload_json
        : {};
      const correction = payload?.per_correction && typeof payload.per_correction === "object" && !Array.isArray(payload.per_correction)
        ? payload.per_correction
        : {};
      const correctionEligible =
        clean(correction.learning_rule) === "prefer_current_owner_correction_when_context_matches" &&
        correction.protected_truth_override === false &&
        Boolean(clean(correction.customer_example)) &&
        Boolean(clean(correction.corrected_answer));
      const genericHaystack = [
        card.title,
        card.knowledge_id,
        card.id,
        card.customer_answer,
        card.answer,
        card.internal_instruction,
        card.category,
      ].map(normalizeRetrievalText).filter(Boolean).join(" ");
      const genericScore = retrievalTextScore(genericHaystack, query);
      const correctionMatch = correctionEligible
        ? retrievalTextScore(normalizeRetrievalText(correction.customer_example), query)
        : 0;
      let score = genericScore;
      let matchReason = genericScore > 0 ? "published_knowledge" : "";
      if (correctionMatch > 0) {
        score += 60 + correctionMatch;
        matchReason = "published_per_correction";
      }
      if (category && clean(card.category).toLowerCase() === category) score += 8;
      if (!score) return null;
      const ownerCorrection = matchReason === "published_per_correction";
      return {
        knowledge_id: clean(card.knowledge_id || card.id),
        title: clean(card.title),
        category: clean(card.category),
        language: clean(card.language || "th"),
        customer_answer: clean(card.customer_answer || card.answer),
        response_mode: clean(card.response_mode),
        risk_level: clean(card.risk_level),
        workflow_stage: clean(card.workflow_stage || "published"),
        workflow_version: Number(card.workflow_version || 1),
        source_path: clean(card.source_path),
        source_ref: clean(card.source_ref),
        score,
        match_reason: matchReason,
        owner_correction: ownerCorrection,
        correction_policy: ownerCorrection ? "prefer_current_owner_correction_when_context_matches" : null,
        protected_truth_override: false,
        context_only: true,
        live_truth_wins: true,
        customer_delivery_allowed: false,
        requires_live_truth: ["critical", "high"].includes(clean(card.risk_level).toLowerCase()) ||
          ["payment", "membership", "booking", "model", "admin_policy"].includes(clean(card.category).toLowerCase()),
        updated_at: clean(card.workflow_updated_at || card.updated_at),
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || String(b.updated_at || "").localeCompare(String(a.updated_at || "")))
    .slice(0, limit);
}

function isPublishedRetrievalCard(card = {}) {
  const status = clean(card.status).toLowerCase();
  const stage = clean(card.workflow_stage || card?.payload_json?.workflow?.stage).toLowerCase();
  if (stage && stage !== "published") return false;
  return ["active", "approved", "published"].includes(status) || stage === "published";
}

function normalizeRetrievalText(value) {
  return clean(value)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function retrievalTextScore(haystack, query) {
  if (!haystack || !query) return 0;
  const h = normalizeRetrievalText(haystack);
  const q = normalizeRetrievalText(query);
  if (!h || !q) return 0;
  const hc = h.replace(/\s+/g, "");
  const qc = q.replace(/\s+/g, "");
  let score = 0;
  if (h === q) score += 36;
  else if (hc === qc) score += 32;
  else if (h.includes(q) || q.includes(h)) score += 20;
  else if (hc.includes(qc) || qc.includes(hc)) score += 16;

  const tokens = Array.from(new Set(q.split(/\s+/).filter((token) => token.length > 1)));
  let hits = 0;
  for (const token of tokens) {
    if (h.includes(token)) {
      hits += 1;
      score += token.length >= 4 ? 4 : 2;
    }
  }
  if (tokens.length && hits === tokens.length) score += 8;
  else if (tokens.length > 1 && hits / tokens.length >= 0.6) score += 4;
  return score;
}

function parseListQuery(params) {
  return {
    q: clean(params.get("q")) || null,
    status: clean(params.get("status")) || null,
    language: clean(params.get("language")) || null,
    category: clean(params.get("category") || params.get("lane")) || null,
    limit: clampLimit(params.get("limit") || 25),
  };
}

function storageStatus(env = {}) {
  const configured = Boolean(env.AIRTABLE_API_KEY && knowledgeBaseId(env) && knowledgeTableId(env));
  return configured
    ? { persisted: true, provider: "airtable", base_id: knowledgeBaseId(env), table: knowledgeTableId(env) }
    : { persisted: false, reason: "missing_airtable_env", fallback: "static_canonical_cards" };
}

function knowledgeBaseId(env = {}) {
  return clean(env.AIRTABLE_KENJI_KNOWLEDGE_BASE_ID || env.AIRTABLE_BASE_ID || DEFAULT_BASE_ID);
}

function knowledgeTableId(env = {}) {
  return clean(env.AIRTABLE_KENJI_KNOWLEDGE_TABLE_ID || env.AIRTABLE_KNOWLEDGE_TABLE_ID || DEFAULT_TABLE_ID);
}

function isAllowedOrigin(request, env = {}) {
  const origin = request.headers.get("Origin") || "";
  if (!origin) return true;
  const allowed = clean(env.ALLOWED_ORIGINS)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (!allowed.length) return true;
  return allowed.includes(origin);
}

async function resolveAuthorization(request, env = {}, options = {}) {
  if (typeof options.isAuthed === "function") {
    try {
      return Boolean(await options.isAuthed(request, env));
    } catch (_) {
      return false;
    }
  }
  return isAuthed(request, env);
}

function isAuthed(request, env = {}) {
  const authorization = request.headers.get("Authorization") || "";
  const bearer = authorization.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || "";
  if (bearer && ((env.ADMIN_BEARER && bearer === env.ADMIN_BEARER) || (env.INTERNAL_TOKEN && bearer === env.INTERNAL_TOKEN))) return true;

  const confirmKey = request.headers.get("X-Confirm-Key") || "";
  if (confirmKey && env.CONFIRM_KEY && confirmKey === env.CONFIRM_KEY) return true;

  const session = readAdminGateSession(request);
  if (!session || session.ok !== true) return false;
  if (!session.baseUrl || !ADMIN_GATE_ALLOWED_BASE_URLS.has(session.baseUrl)) return false;
  if (!Number.isFinite(session.at) || Date.now() - session.at > ADMIN_GATE_TTL_MS) return false;
  const sessionBearer = clean(session.bearer);
  if (sessionBearer && ((env.ADMIN_BEARER && sessionBearer === env.ADMIN_BEARER) || (env.INTERNAL_TOKEN && sessionBearer === env.INTERNAL_TOKEN))) return true;
  const sessionConfirmKey = clean(session.confirmKey);
  if (sessionConfirmKey && env.CONFIRM_KEY && sessionConfirmKey === env.CONFIRM_KEY) return true;
  return false;
}

function readAdminGateSession(request) {
  const raw = parseCookieMap(request.headers.get("Cookie") || "").get(ADMIN_GATE_SESSION_COOKIE);
  if (!raw) return null;
  try {
    return JSON.parse(atob(decodeURIComponent(raw)));
  } catch (_) {
    return null;
  }
}

function parseCookieMap(header = "") {
  const map = new Map();
  for (const part of String(header || "").split(";")) {
    const [name, ...rest] = part.split("=");
    const key = clean(name);
    if (!key) continue;
    map.set(key, rest.join("=").trim());
  }
  return map;
}

function corsHeaders(request, env = {}) {
  const headers = new Headers();
  const origin = request.headers.get("Origin") || "";
  if (origin && isAllowedOrigin(request, env)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  }
  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set("Access-Control-Allow-Methods", "GET,POST,HEAD,OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Confirm-Key, Idempotency-Key");
  headers.set("Access-Control-Max-Age", "86400");
  return headers;
}

function withCors(response, cors) {
  const headers = new Headers(response.headers);
  cors.forEach((value, key) => headers.set(key, value));
  headers.set("Cache-Control", "no-store");
  headers.set("X-MMD-Kenji-Knowledge", "runtime-v1");
  return new Response(response.body, { status: response.status, headers });
}

function jsonForMethod(request, data, status = 200) {
  if (request.method.toUpperCase() === "HEAD") {
    return new Response(null, { status, headers: { "Content-Type": "application/json" } });
  }
  return json(data, status, request);
}

function json(data, status = 200, request = null) {
  const body = request && request.method.toUpperCase() === "HEAD" ? null : JSON.stringify(stripUndefined(data));
  return new Response(body, { status, headers: { "Content-Type": "application/json" } });
}

async function parseJsonObject(request) {
  try {
    const data = await request.json();
    return { ok: Boolean(data && typeof data === "object" && !Array.isArray(data)), data };
  } catch (_) {
    return { ok: false, data: null };
  }
}

function isKnowledgeDetailPath(path) {
  return path.startsWith(KENJI_KNOWLEDGE_DETAIL_PREFIX) && ![
    KENJI_KNOWLEDGE_META_PATH,
    KENJI_KNOWLEDGE_LIST_PATH,
    KENJI_KNOWLEDGE_DRAFT_PATH,
  ].includes(path);
}

function normalizePath(pathname = "") {
  const path = String(pathname || "/").replace(/\/{2,}/g, "/");
  return path.length > 1 ? path.replace(/\/+$/g, "") : path;
}

function clean(value) {
  return String(value == null ? "" : value).trim();
}

function arrayValue(value) {
  if (Array.isArray(value)) return value.map(clean).filter(Boolean);
  const text = clean(value);
  return text ? [text] : [];
}

function compact(obj) {
  return Object.fromEntries(Object.entries(obj || {}).filter(([, value]) => value !== undefined && value !== null && value !== ""));
}

function stripUndefined(value) {
  if (Array.isArray(value)) return value.map(stripUndefined);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => [key, stripUndefined(item)]));
  return value;
}

function parsePayload(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  const text = clean(value);
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function clampLimit(value) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) return 25;
  return Math.min(number, 100);
}

function sanitizeId(value) {
  const id = clean(value).toLowerCase().replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return isSafeId(id) ? id : `kenji_${Date.now().toString(36)}`;
}

function isSafeId(value) {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{2,79}$/.test(clean(value));
}

function escapeFormula(value) {
  return clean(value).replace(/'/g, "\\'");
}
