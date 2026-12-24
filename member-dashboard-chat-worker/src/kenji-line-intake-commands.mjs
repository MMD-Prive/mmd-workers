import { interestCommand, resolveInterestIntake, nicknameQuestion, nicknameAnswer, thaiSpellingQuestion } from "./kenji-interest-intake.mjs";
// Bare renewal commands belong to native OA and the existing SUPPORT route.
const renewal = /^(?:สนใจ|ขอ|อยาก|ต้องการ)ต่ออายุสมาชิก(?:ครับ|ค่ะ|คะ)?$/;
const WINDOW_MS = 30 * 60 * 1000;
const ENTRY = "line_intake_command_v1";
const COMMANDS = new Set(["package", "regis", "apply", "interest", "private_info"]);
const INTENTS = { package: "membership_package", regis: "private_membership_signup", apply: "model_application" };
const normalize = value => String(value ?? "").normalize("NFKC").replace(/[\u200B\uFEFF]/g, "").trim().toLowerCase();
// Set only by the signature-verified Seed intake, never by webhook JSON/headers.
export const APPLY_PROFILE_IMAGES = Symbol("apply_profile_images");
const imageKey = event => `${event.source?.userId}:${event.message?.id}`;

export function isApplyProfileImage(event = {}, continuity = {}, now = Date.now()) {
  const state = continuity.matrix?.payload_json?.rich_menu_v1;
  const expires = Date.parse(state?.expires_at);
  const age = now - Number(event.timestamp);
  return event.type === "message" && event.message?.type === "image" &&
    event.source?.type === "user" && /^U[a-f0-9]{32}$/i.test(String(event.source.userId || "")) &&
    typeof event.message.id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(event.message.id) &&
    event.mode !== "standby" && event.deliveryContext?.isRedelivery !== true && Number.isFinite(age) && age >= -60000 && age <= 300000 &&
    continuity.available === true && continuity.decision !== "stale_refresh" &&
    state?.entry === ENTRY && state.topic === "apply" &&
    Number.isFinite(expires) && expires > now && expires <= now + WINDOW_MS;
}

export function markApplyProfileImage(keys, event) { keys.add(imageKey(event)); }
export function isMarkedApplyProfileImage(env, event) {
  return env[APPLY_PROFILE_IMAGES] instanceof Set && env[APPLY_PROFILE_IMAGES].has(imageKey(event));
}

export function lineIntakeCommand(event = {}, allowNicknameEntry = true) {
  if (event.type !== "message" || event.message?.type !== "text" || event.source?.type !== "user") return "";
  const value = normalize(event.message.text);
  if (allowNicknameEntry && (renewal.test(value) || /^(?:ขอ|อยาก|ต้องการ)?สมัครสมาชิก(?:ครับ|ค่ะ|คะ)?$/.test(value))) return "regis";
  return ["package", "regis", "apply"].includes(value) ? value : interestCommand(value);
}

export function lineIntakeTopic(event = {}, continuity = {}, now = Date.now(), allowNicknameEntry = true) {
  const command = lineIntakeCommand(event, allowNicknameEntry);
  if (command) return command;
  const state = continuity.matrix?.payload_json?.rich_menu_v1;
  const expires = Date.parse(state?.expires_at);
  const profileImage = isApplyProfileImage(event, continuity, now);
  if (event.type !== "message" || (!profileImage && event.message?.type !== "text") || event.source?.type !== "user" ||
      !continuity.available || continuity.decision === "stale_refresh" || continuity.matrix?.handoff_required === true ||
      state?.entry !== ENTRY || state.closed === true || !COMMANDS.has(state.topic) ||
      !Number.isFinite(expires) || expires <= now || expires > now + WINDOW_MS ||
      (!profileImage && (!normalize(event.message.text) || String(event.message.text).length > 600))) return "";
  return state.topic;
}

// Reuse the existing read-only catalog contract; never derive prices from chat.
export async function readLineIntakeCatalog(env = {}, event = {}) {
  const userId = String(event.source?.userId || "");
  if (!/^U[a-f0-9]{32}$/i.test(userId) || !env.MEMBER_PAGES_WORKER?.fetch) return null;
  try {
    const response = await env.MEMBER_PAGES_WORKER.fetch(new Request("https://member-pages-worker.internal/__internal/kenji/member-truth", {
      method: "POST", headers: { "content-type": "application/json", "x-mmd-internal-call": "true", "x-mmd-service-binding": "member-dashboard-chat-worker" },
      body: JSON.stringify({ line_user_id: userId, intent: "private_interest" }), signal: AbortSignal.timeout(1600),
    }));
    const body = response.ok ? await response.json() : null;
    if (body?.ok !== true || body.authority !== "my_mmd_entitlement_resolver_v1") return null;
    return body.private_signup_catalog || null;
  } catch { return null; }
}

function packageText(catalog) {
  const rows = Array.isArray(catalog?.packages) ? catalog.packages : [];
  const standard = rows.filter(row => row?.code === "standard");
  const premium = rows.filter(row => row?.code === "premium");
  const verified = catalog?.authority === "canonical_private_signup_catalog_v1" && catalog.status === "verified" &&
    rows.length === 2 && standard.length === 1 && premium.length === 1 &&
    standard[0].base_years === 1 && premium[0].base_years === 2 &&
    rows.every(row => row && typeof row === "object" && !Array.isArray(row) && Number.isSafeInteger(row.price_thb) && row.price_thb > 0 && row.price_thb <= 250000);
  return [
    "Private มีแพ็กเกจหลัก 2 แบบครับ",
    verified ? `• Standard ${standard[0].price_thb.toLocaleString("th-TH")} บาท / 1 ปี` : "• Standard อายุสมาชิกพื้นฐาน 1 ปี",
    verified ? `• Premium ${premium[0].price_thb.toLocaleString("th-TH")} บาท / 2 ปีรวม` : "• Premium อายุสมาชิกพื้นฐาน 2 ปี",
    "ค่าสมาชิกแยกจากค่าจองนายแบบครับ กลุ่มนายแบบที่ดูได้ขึ้นอยู่กับแพ็กเกจและสิทธิ์ที่ตรวจแล้ว ไม่ได้รวมสิทธิ์พิเศษทุกระดับ",
    verified ? "ราคานี้เป็นข้อมูลสมัครใหม่ทั่วไป ถ้าเคยเป็นสมาชิก ผมจะตรวจสิทธิ์เดิมก่อนแจ้งยอดครับ" : "ราคาล่าสุดยังตรวจไม่ได้ เดี๋ยวผมเช็กยอดให้ก่อนโอนครับ",
  ].join("\n");
}

function careBack(now) {
  if (now < Date.parse("2026-10-01T00:00:00+07:00") || now >= Date.parse("2027-01-01T00:00:00+07:00")) return "";
  if (now < Date.parse("2026-11-01T00:00:00+07:00")) {
    return "\n\nเดือนนี้มี CARE BACK ถึง 31 ต.ค. 2569 ครับ สมาชิกเดิมสอบถามต่ออายุล่วงหน้าได้ เปอร์จะตรวจสถานะและเงื่อนไขก่อนสรุปโบนัสให้ คูปองบริการสูงสุด 10% หลังอวยพรและผ่านเงื่อนไข แยกจากค่าสมาชิกครับ";
  }
  const xmas = now >= Date.parse("2026-12-23T00:00:00+07:00");
  return "\n\nCARE BACK ถึง 31 ธ.ค. 2569 ครับ สมาชิกเดิมตรวจสิทธิ์ต่ออายุผ่าน LINE ก่อนโอน (Standard รับ +180 วัน · Premium รับ +1 ปีตามเงื่อนไข และ +90 วันครั้งเดียวต่อบัญชี) คูปองบริการสูงสุด 10% หลังอวยพรและผ่านเงื่อนไข แยกจากค่าสมาชิกครับ"
    + (xmas ? " ช่วง X'MAS สมัครใหม่ 23–31 ธ.ค. 2569: Standard รับ 1 ปี + 180 วัน · Premium รับ 2 ปี + 180 วันครับ" : "");
}

export function resolveLineIntakeReply(event = {}, continuity = {}, catalog = null, now = Date.now()) {
  const topic = lineIntakeTopic(event, continuity, now);
  if (!topic) return null;
  const command = lineIntakeCommand(event);
  const raw = event.message?.type === "text" ? normalize(event.message.text) : "";
  const profileImage = isApplyProfileImage(event, continuity, now);
  const prior = continuity.matrix?.payload_json?.rich_menu_v1 || {};
  const state = command ? { entry: ENTRY, topic, expires_at: new Date(now + WINDOW_MS).toISOString() } : { ...prior };
  if (["interest", "private_info"].includes(topic) && !/(สลิป|ชำระ|โอน|จ่าย|คืนเงิน|refund|payment|paid|black\s*card|บัตรดำ|svip|\bvip\b|ร้องเรียน)/i.test(raw)) {
    const reply = resolveInterestIntake(event, prior, command, now);
    if (reply && command === "private_info") reply.text = packageText(catalog) + careBack(now) + "\n\n" + reply.text;
    return reply;
  }
  let answer, handoff = false;
  if (!command && /(สลิป|ชำระ|โอน|จ่าย|คืนเงิน|refund|payment|paid|black\s*card|บัตรดำ|svip|\bvip\b|ร้องเรียน)/i.test(raw)) {
    answer = "ได้ครับ เดี๋ยวเปอร์ตรวจรายการและเงื่อนไขให้ก่อนนะครับ ถ้าโอนหรือส่งสลิปแล้ว ยังไม่ต้องโอนซ้ำครับ ข้อความนี้ยังไม่ยืนยันการชำระ สมาชิก หรือการจองครับ";
    handoff = true;
  } else if (!command && topic === "regis" && prior.awaiting_nickname === true) {
    const nickname = nicknameAnswer(event.message.text);
    if (nickname === null) {
      answer = thaiSpellingQuestion;
    } else {
      state.answers = { nickname };
      state.awaiting_nickname = false;
      answer = prior.renewal_request
        ? "พิมพ์ MY STATUS เพื่อดูสถานะและวันหมดอายุของสมาชิกได้เลยครับ ยังไม่ต้องโอนซ้ำครับ"
        : "เคยเป็นสมาชิกกับ MMD มาก่อนไหมครับ";
    }
  } else if (topic === "apply") {
    answer = profileImage
      ? "รับรูปสมัครนายแบบในแชตนี้แล้วครับ เดี๋ยวเปอร์ดูโปรไฟล์และแจ้งขั้นตอนต่อให้ ถ้ามีข้อมูลเพิ่มเติมส่งต่อไว้ในแชตนี้ได้เลยครับ ยังไม่ถือว่าผ่านการคัดเลือกนะครับ"
      : command
      ? "สนใจสมัครเป็นนายแบบกับ MMD ใช่ไหมครับ 📸\nส่งชื่อที่สะดวกใช้ติดต่อกับจังหวัดที่อยู่มาได้เลยครับ ถ้ามีโปรไฟล์อยู่แล้วส่งประกอบในแชตนี้ได้ เปอร์จะดูและแจ้งขั้นตอนต่อให้ครับ"
      : "รับข้อมูลเบื้องต้นแล้วครับ ถ้ามีรูปหรือโปรไฟล์เพิ่มเติมส่งต่อในแชตนี้ได้เลย เดี๋ยวเปอร์ดูรายละเอียดและแจ้งขั้นตอนสมัครให้ครับ ยังไม่ถือว่าผ่านการคัดเลือกนะครับ";
    handoff = !command;
  } else if (!command && /(ต่ออายุ|หมดอายุ|เคย|สมาชิกเดิม|renew)/i.test(raw) && !/(ไม่เคย|ยังไม่เคย)/.test(raw)) {
    answer = "ถ้าเคยเป็นสมาชิก ให้พิมพ์ My Status เพื่อดูสถานะสมาชิกและวันหมดอายุในแชตได้เลยครับ ไม่ต้องสมัครซ้ำหรือโอนก่อนครับ";
  } else if (topic === "package" && (command || /^(ต่างกันยังไง|ต่างกันอย่างไร|รายละเอียด|ขอรายละเอียด|ราคา|ราคาเท่าไหร่|ราคาเท่าไร|สิทธิประโยชน์)(ครับ|ค่ะ|คะ)?[.!?]*$/.test(raw))) {
    answer = packageText(catalog) + careBack(now) + "\n\nเคยเป็นสมาชิกกับ MMD มาก่อนไหมครับ?";
  } else if (command === "regis" || /^(?:สมัคร(?:สมาชิก)?|regis|standard|premium|สแตนดาร์ด|พรีเมียม)(?:ครับ|ค่ะ|คะ)?[.!?]*$/.test(raw)) {
    state.topic = "regis";
    state.selected_package = /standard|สแตนดาร์ด/.test(raw) ? "standard" : /premium|พรีเมียม/.test(raw) ? "premium" : "";
    state.awaiting_nickname = command === "regis";
    state.renewal_request = renewal.test(raw);
    answer = state.renewal_request ? nicknameQuestion :
      (state.selected_package ? `สนใจ ${state.selected_package === "standard" ? "Standard" : "Premium"} ได้ครับ` : packageText(catalog) + careBack(now)) +
      "\n\n" + (state.awaiting_nickname ? nicknameQuestion : "เคยเป็นสมาชิกกับ MMD มาก่อนไหมครับ? คุยและส่งข้อมูลต่อในแชตนี้ได้เลย ยังไม่ต้องเข้าแอปหรือโอนเงินก่อนครับ");
  } else {
    answer = "ได้ครับ เดี๋ยวเปอร์ตรวจข้อมูลเดิมและสรุปแพ็กเกจ ยอด พร้อมบัญชีรับเงินที่ถูกต้องให้ในแชตนี้ก่อนโอนครับ ถ้ามีรายการชำระอยู่แล้วไม่ต้องโอนซ้ำนะครับ";
    handoff = true;
  }
  return { text: answer, intent: INTENTS[state.topic], inferred_intent: INTENTS[state.topic],
    reply_source: "line_intake_command_v1", model_attempted: false, live_truth_used: false,
    handoff_required: handoff, handoff_reason: handoff ? profileImage ? "line_intake:model_profile_image" : "line_intake:per_review" : "",
    profile_image_received: profileImage,
    rich_menu_state: { ...state, closed: handoff }, cta_appended: false };
}
