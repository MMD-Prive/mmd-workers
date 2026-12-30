import { isKenjiExplicitTopicChange, kenjiPositiveClause } from "./kenji-context-followup.mjs";
export { isCheckptsShortcut } from "./checkpts-command.mjs";

// A delivered menu reply opens a bounded conversation, not general auto-reply.
// State is stored in the existing Conversation Matrix and is never entitlement.
const WINDOW_MS = 30 * 60 * 1000;
const ENTRY = "https://miniapp.line.me/2010862595-yT4DCEMc/";
const pointsAnswer = () => pointsInChatAnswer();
const POINTS_AUTHORITY = "my_mmd_entitlement_resolver_v1";
const CARE_BACK_URL = "https://www.mmdbkk.com/promotion/6-years-care-back";
const RENEW_URL = "https://miniapp.line.me/2010862595-yT4DCEMc/?intent=renew&view=package";

function bangkokDate(now) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now instanceof Date ? now : new Date(now));
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function campaignOpen(now) {
  const today = bangkokDate(now);
  return today >= "2026-09-01" && today <= "2026-12-31";
}

// Phase 1 pre-renewal window stays separate from the campaign window.
function phase1RenewalOpen(now) {
  const today = bangkokDate(now);
  return today >= "2026-09-01" && today <= "2026-10-31";
}

function tierKey(membership = {}) {
  return [membership.level, membership.label].map(value => String(value || "").trim().toLowerCase()).join(" ");
}

function isCuratedTier(membership = {}) {
  return /(?:^|[ _-])(?:svip|vip|black\s*card|blackcard)(?:$|[ _-])/.test(tierKey(membership));
}

function isPaidPrivateTier(membership = {}) {
  const tier = tierKey(membership);
  return /(?:^|[ _-])private(?:$|[ _-])/.test(tier) &&
    /(?:^|[ _-])(?:standard|premium)(?:$|[ _-])/.test(tier);
}

function membershipStatus(membership = {}) {
  if (membership.member_blocked === true || membership.lifecycle === "blocked") return "ระงับการใช้งานครับ";
  if (membership.lifecycle === "revoked") return "สิทธิ์ถูกยกเลิกแล้วครับ";
  if (["active", "expiring_soon", "grace"].includes(membership.lifecycle)) {
    const label = String(membership.label || "").trim();
    return `${label || "สมาชิก MMD"} (${membership.lifecycle === "grace" ? "ช่วงผ่อนผัน" : "ใช้งานอยู่"}) ครับ`;
  }
  if (membership.lifecycle === "expired") return "หมดอายุแล้วครับ";
  return "ยังไม่พบสิทธิ์สมาชิกที่ใช้งานอยู่ครับ";
}

function membershipExpiry(membership = {}) {
  const lifecycle = String(membership.lifecycle || "").trim().toLowerCase();
  if (!/^(?:active|expiring_soon|grace|expired)$/.test(lifecycle)) return "ยังไม่มีวันที่ยืนยันได้ครับ";
  const match = String(membership.expire_at || "").match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/);
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12 || Number(match[3]) < 1 || Number(match[3]) > 31)
    return "ยังไม่มีวันที่ยืนยันได้ครับ";
  const day = `${match[1]}-${match[2]}-${match[3]}`;
  const parsed = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== day)
    return "ยังไม่มีวันที่ยืนยันได้ครับ";
  return `${match[3]}/${match[2]}/${match[1]} ครับ`;
}
function checkptsCta(liveTruth = {}, now = Date.now()) {
  const membership = liveTruth.membership || {};
  const lifecycle = String(membership.lifecycle || "").trim().toLowerCase();
  const open = campaignOpen(now);
  const renewalOpen = phase1RenewalOpen(now);
  const campaign = open
    ? `CARE BACK ถึง 31 ธ.ค. 2569: บันทึก Birthday Wish สำเร็จแล้วจึงรับคูปองส่วนตัวสูงสุด 10% ใช้ได้ 1 ครั้ง; ส่วนลดจริงขึ้นกับระดับนายแบบและรูปแบบบริการ. รายละเอียดและโปสเตอร์: ${CARE_BACK_URL}`
    : `ดูสิทธิ์และเงื่อนไขล่าสุดได้ที่ ${CARE_BACK_URL}`;

  if (liveTruth.ok !== true || liveTruth.authority !== POINTS_AUTHORITY || liveTruth.identity_status !== "resolved") {
    return "";
  }
  if (["active", "expiring_soon", "grace"].includes(lifecycle)) {
    if (isCuratedTier(membership)) {
      return `CTA: สิทธิ์ ${String(membership.label || "สมาชิก")} ต้องให้เปอร์ดูแลเป็นรายบุคคลครับ ยังไม่แสดงแพ็กเกจต่ออายุทั่วไป. ${campaign}`;
    }
    if (isPaidPrivateTier(membership) && renewalOpen) {
      return `CTA: สมาชิกยังใช้งานอยู่ ต่ออายุล่วงหน้าได้ถึง 31 ต.ค. 2569 เท่านั้นครับ. ดูแพ็กเกจต่ออายุ: ${RENEW_URL}. Verify CARE BACK เพิ่มสมาชิก 1 ปีจากวันหมดอายุจริง; Standard ที่เข้าเงื่อนไขเพิ่ม 180 วัน, Premium เพิ่ม 1 ปี. ${campaign}`;
    }
    if (isPaidPrivateTier(membership)) {
      return `CTA: ต่ออายุล่วงหน้าได้ครับ นับต่อจากวันหมดอายุเดิม ตรวจราคาและโบนัสของบัญชีก่อนโอน: ${RENEW_URL}. ${campaign}`;
    }
    return `CTA: การต่ออายุของแพ็กเกจนี้ต้องให้เปอร์ตรวจก่อนครับ ส่งคำว่า “คุยกับเปอร์” หากต้องการให้ตรวจทางเลือกต่อไป. ${campaign}`;
  }
  if (lifecycle === "expired") {
    if (!renewalOpen && isPaidPrivateTier(membership)) {
      return `CTA: สถานะหมดอายุแล้วครับ ตรวจสิทธิ์ต่ออายุด้วย LINE บัญชีเดิมก่อนโอน: ${RENEW_URL}. หากหมดอายุเกิน 90 วัน เปอร์จะตรวจให้เป็นรายบุคคลครับ. ${campaign}`;
    }
    return renewalOpen
      ? `CTA: สถานะหมดอายุแล้วครับ ยืนยันบัญชีเดิมผ่านหน้า CARE BACK ภายใน 31 ต.ค. เพื่อรับสิทธิ์ต่อสมาชิก 1 ปีนับจากวันที่ Verify สำเร็จ; การสมัครแพ็กเกจภายหลังเป็นอีกขั้นตอนหนึ่ง. ${campaign}`
      : `CTA: สถานะหมดอายุแล้วครับ ส่งคำว่า “คุยกับเปอร์” เพื่อให้ตรวจสิทธิ์กลับมาเป็นรายบุคคลได้ครับ. ${campaign}`;
  }
  if (["blocked", "revoked"].includes(lifecycle)) {
    return `CTA: สถานะนี้ต้องให้เปอร์ตรวจเป็นรายบุคคลก่อนครับ. ${campaign}`;
  }
  return `CTA: สถานะยังแยกไม่ได้ว่า active หรือหมดอายุ กรุณายืนยันบัญชีผ่าน LINE ก่อนครับ. ${campaign}`;
}

function pointsInChatAnswer(liveTruth = {}, now = Date.now(), includeCta = false) {
  if (liveTruth.ok !== true || liveTruth.authority !== POINTS_AUTHORITY || liveTruth.identity_status !== "resolved") {
    return "ตอนนี้เปอร์ยังดึงข้อมูลจากระบบมายืนยันให้ไม่ได้ครับ\n\nชื่อสมาชิก: ยังตรวจสอบไม่ได้\nประเภทสมาชิก: ยังตรวจสอบไม่ได้\nสถานะสมาชิก: ยังตรวจสอบไม่ได้\nPoints: ยังยืนยันยอดไม่ได้\nวันหมดอายุสมาชิก: ยังตรวจสอบไม่ได้\nการสมัคร/ต่ออายุ: ยังยืนยันผลไม่ได้\n\nผลนี้ยังไม่ได้หมายความว่าสมาชิกหมดอายุหรือ Points เป็นศูนย์นะครับ หากเคยส่ง Wish หรือยืนยัน LINE แล้ว ไม่ต้องทำซ้ำ ฝากข้อความไว้ในแชตนี้ให้เปอร์ตรวจต่อได้ครับ";
  }
  const cta = includeCta ? "\n" + checkptsCta(liveTruth, now) : "";
  const points = liveTruth.points || {};
  const verified = points.status === "verified" && Number.isSafeInteger(points.active_points) && points.active_points >= 0;
  const pointText = verified ? `${points.active_points.toLocaleString("th-TH")} Points ครับ` : "ยังยืนยันยอดไม่ได้ครับ";
  const name = String(liveTruth.display_name || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  // This read contract has no completed signup/renewal transaction evidence.
  // A current entitlement or a renewal offer does not prove either event.
  const memberType = String(liveTruth.membership?.label || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 40);
  return `ชื่อสมาชิก: ${name || "ยังตรวจสอบไม่ได้ครับ"}\nประเภทสมาชิก: ${memberType || "ยังตรวจสอบไม่ได้ครับ"}\nสถานะสมาชิก: ${membershipStatus(liveTruth.membership)}\nPoints: ${pointText}\nวันหมดอายุ: ${membershipExpiry(liveTruth.membership)}\nการสมัคร/ต่ออายุ: ยังยืนยันผลไม่ได้ครับ ให้เปอร์ตรวจหลักฐานต่อในแชตนี้ได้ครับ` + cta;
}
const TOPICS = {
  guest: ["membership", "models", "booking", "services", "stories", "support"],
  public: ["support", "models", "booking", "membership", "membership", "support"],
  private: ["support", "models", "booking", "membership", "membership", "support"],
};

export function richMenuConversationStart(navigation, now = Date.now()) {
  const topic = TOPICS[navigation?.menu]?.[navigation?.button];
  return topic ? { topic, expires_at: new Date(now + WINDOW_MS).toISOString() } : null;
}

export function resolveCheckptsShortcut(liveTruth = {}, now = Date.now(), includeCta = true) {
  const verified = liveTruth.ok === true && liveTruth.authority === POINTS_AUTHORITY && liveTruth.identity_status === "resolved" &&
    liveTruth.points?.status === "verified" && Number.isSafeInteger(liveTruth.points.active_points) && liveTruth.points.active_points >= 0;
  return {
    text: pointsInChatAnswer(liveTruth, now, includeCta), intent: "points_status", inferred_intent: "points_status",
    reply_source: "my_mmd_points_shortcut_v2", model_attempted: false,
    truth_authority: POINTS_AUTHORITY,
    truth_status: verified ? "verified" : liveTruth.ok === true &&
      liveTruth.authority === POINTS_AUTHORITY && liveTruth.identity_status === "resolved" ? "partial" : "unavailable",
    live_truth_used: liveTruth.ok === true, live_truth_verified: verified,
    handoff_required: false, cta_appended: includeCta && liveTruth.ok === true &&
      liveTruth.authority === POINTS_AUTHORITY && liveTruth.identity_status === "resolved",
  };
}

export function resolveRichMenuConversation(event = {}, continuity = {}, now = Date.now()) {
  const state = continuity.matrix?.payload_json?.rich_menu_v1;
  const expires = Date.parse(state?.expires_at);
  if (!continuity.available || continuity.decision === "stale_refresh" ||
      continuity.matrix?.handoff_required === true || state?.closed === true ||
      !Number.isFinite(expires) || expires <= now || expires > now + WINDOW_MS ||
      !Object.values(TOPICS).some(topics => topics.includes(state?.topic))) return null;
  if (event.type !== "message" || event.message?.type !== "text" || event.source?.type !== "user") return null;
  const fullText = String(event.message.text || "").trim();
  if (!fullText || fullText.length > 600 || isKenjiExplicitTopicChange(fullText)) return null;
  const raw = kenjiPositiveClause(fullText) ?? fullText;

  let answer, intent = "support", handoff = false;
  const route = (intent, view) => `${ENTRY}?intent=${intent}&view=${view}`;
  // Sensitive topics take precedence over membership keywords and remembered topics.
  if (/(สลิป|ชำระ|โอน(?:เงิน)?|จ่าย(?:เงิน)?|คืนเงิน|refund|payment|paid|ร้องเรียน|ข้อมูลส่วนตัว|บัตรดำ|black\s*card|svip|\bvip\b)/i.test(raw)) {
    answer = "รับข้อความแล้วครับ เรื่องการชำระเงิน สิทธิ์ หรือข้อมูลส่วนตัวต้องให้ MMD ตรวจสอบก่อน รอเปอร์ดูแลต่อในแชตนี้ครับ ข้อความนี้ยังไม่ยืนยันการชำระเงินหรือเปิดสิทธิ์ครับ";
    intent = "manual_review";
    handoff = true;
  } else if (/(standard|premium|สแตนดาร์ด|พรีเมียม|คุยกับ\s*(?:เปอร์|per)|ติดต่อ\s*(?:เปอร์|per)|เจ้าหน้าที่|คุยกับคน)/i.test(raw)) {
    answer = "รับข้อความแล้วครับ พิมพ์รายละเอียดที่อยากให้เปอร์ช่วยดูต่อในแชตนี้ได้เลย เรื่อง Standard / Premium ต้องรอเปอร์ตรวจตัวเลือกและเงื่อนไขก่อน ยังไม่มีการสมัคร ชำระเงิน หรือเปิดสิทธิ์จากข้อความนี้ครับ";
    intent = "human_handoff";
    handoff = true;
  } else if (/(ต่ออายุ|renew)/i.test(raw)) {
    answer = `เริ่มตรวจตัวเลือกต่ออายุของบัญชีเดิมได้ที่ ${route("renew", "package")} ครับ สถานะจะเปลี่ยนหลังการตรวจสอบทางการเท่านั้นครับ`;
    intent = "membership_renewal";
  } else if (/(คะแนน|แต้ม|points?)/i.test(raw)) {
    answer = pointsAnswer();
    intent = "points_status";
  } else if (/(สถานะ|หมดอายุ|สิทธิ์|status)/i.test(raw)) {
    answer = `ตรวจสถานะของบัญชีนี้ผ่าน MY MMD ได้ที่ ${route("status", "overview")} ครับ การกดเมนูหรือส่งข้อความไม่ได้เปิดสิทธิ์สมาชิกครับ`;
    intent = "membership_status";
  } else if (/(สมัคร|สมาชิก|แพ็กเกจ|membership)/i.test(raw) ||
      (state.topic === "membership" && /(ราคา|เรท|เท่าไหร่|เท่าไร)/i.test(raw)) ||
      (state.topic === "membership" && /^(?:สนใจ|ขอรายละเอียด|รายละเอียด|ยังไง)(?:ครับ|ค่ะ|คะ|นะ)?$/.test(raw))) {
    answer = `ดูตัวเลือกสมาชิกได้ที่ ${route("signup", "signup")} ครับ ถ้าสนใจ Standard / Premium พิมพ์ชื่อแพ็กเกจในแชตนี้เพื่อให้เปอร์ตรวจเงื่อนไขต่อได้ครับ`;
    intent = "membership_signup";
  } else if (/^(?:สวัสดี|hi|hello|เคนจิ|kenji|แนะนำหน่อย|ช่วยหน่อย)[\s!]*(?:ครับ|ค่ะ|คะ|นะ)?$/i.test(raw)) {
    answer = "สอบถามเรื่องสมาชิก ต่ออายุ หรือสถานะได้เลยครับ ถ้าต้องการให้เปอร์ดูแล พิมพ์ “คุยกับเปอร์” ได้ครับ";
  } else {
    // Unbounded text and booking/model requests remain in the existing inbound
    // queue for Per. Do not infer availability or start another model runtime.
    answer = "รับรายละเอียดแล้วครับ เพิ่มวัน เวลา พื้นที่ หรือเรื่องที่ต้องการให้ช่วยได้ในแชตนี้ รอเปอร์ตรวจและตอบกลับก่อนยืนยันราคา คิว หรือการจองครับ";
    intent = "human_handoff";
    handoff = true;
  }
  return {
    text: answer, intent, inferred_intent: intent,
    reply_source: "rich_menu_conversation_v1", model_attempted: false,
    handoff_required: handoff, handoff_reason: handoff ? "rich_menu:owner_review" : "",
    rich_menu_state: { ...state, closed: handoff },
    continuity_topic: state.topic, cta_appended: false,
  };
}
