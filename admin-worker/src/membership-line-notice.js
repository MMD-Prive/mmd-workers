import { dispatchPaymentNotification, drainPaymentNotifications, notificationDigest, readPaymentNotification } from "../../shared/payment-notification-outbox.mjs";
import { sendTelegram } from "./payment-approved-job-link-dispatch.js";

// Tells a customer on LINE that their membership was approved: package, expiry, verified points
// and the MY STATUS link. Off until the owner has tested it with a QA account. This never changes
// money, points or membership; a failed notice cannot undo or block an approval.
export const MY_STATUS_URL = "https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22";
export const NOTICE_LANE = "membership-line-notice", TEST_LANE = "membership-line-notice-test";
const SETTINGS_KEY = "membership-line-notice/v1/settings.json";
const EMPTY = Object.freeze({ schema: "mmd.membership_line_notice.v1", revision: 0, mode: "off", qa: null, log: [] });
export const NOTICE_MODES = Object.freeze(["off", "qa", "live"]);
const LABELS = Object.freeze({ mmd_member: "MMD Member", standard: "Standard", premium: "Premium", elite: "Elite", elite_membership: "Elite", red_card: "Red Card" });
const ENTITLEMENTS = "tblNImdF9PKAxhXGi", PAYMENTS = "tblWGGJJOx5eBvBZJ";
const LAST_ATTEMPT = 12; // the shared outbox stops here
const EARLY_ALERT = 3; // about three minutes after approval
const REASONS = Object.freeze({
  entitlement_not_found: "ยังไม่พบสิทธิ์สมาชิกของรายการนี้", entitlement_not_active: "สิทธิ์สมาชิกยังใช้ไม่ได้",
  payment_not_verified: "ยอดนี้ยังไม่ยืนยัน", package_unknown: "ไม่รู้จักแพ็กเกจนี้", expiry_missing: "ไม่มีวันหมดอายุ",
  line_identity_missing: "ไม่มีบัญชี LINE ของลูกค้า", line_not_reachable: "ลูกค้าบล็อกหรือยังไม่ได้เพิ่มเพื่อน LINE OA",
  line_token_missing: "ระบบยังไม่ได้เชื่อม LINE", source_unavailable: "อ่านข้อมูลสมาชิกไม่ได้", notice_paused: "ปิดการส่งอยู่",
});

export class NoticeError extends Error {
  constructor(code, { status = 409, retryable = true } = {}) { super(code); this.code = code; this.status = status; this.retryable = retryable; }
}
const text = value => value == null ? "" : String(value).trim();
const lower = value => text(value?.name ?? value).toLowerCase();
const validRef = value => typeof value === "string" && /^[A-Za-z0-9_-]{6,120}$/.test(value);
const lineId = value => /^U[0-9a-f]{32}$/.test(text(value)) ? text(value) : "";
const reasonText = code => REASONS[code] || (/^line_http_/.test(code) ? "LINE ไม่รับข้อความ (" + code.slice(10) + ")" : "ส่งไม่สำเร็จ");

export async function readNoticeSettings(bucket) {
  const object = await bucket.get(SETTINGS_KEY);
  if (!object) return { doc: EMPTY, etag: null };
  const doc = JSON.parse(await object.text());
  if (doc?.schema !== EMPTY.schema || !NOTICE_MODES.includes(doc.mode) || !Number.isSafeInteger(doc.revision) || !Array.isArray(doc.log)) throw new NoticeError("settings_unreadable", { status: 503 });
  return { doc, etag: object.etag };
}
export async function writeNoticeSettings(bucket, doc, etag) {
  const saved = await bucket.put(SETTINGS_KEY, JSON.stringify(doc), {
    onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: "*" }, httpMetadata: { contentType: "application/json" } });
  if (!saved?.etag) throw new NoticeError("settings_changed_reload");
}

async function rowsByRef(env, table, field, ref) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) throw new NoticeError("source_unavailable", { status: 503 });
  const url = new URL(`https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}`);
  url.searchParams.set("maxRecords", "2");
  url.searchParams.set("filterByFormula", `{${field}}="${ref}"`);
  const call = new Request(url, { headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}` }, signal: AbortSignal.timeout(8000) });
  const response = await (env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch(call) : fetch(call)).catch(() => null);
  const body = response?.ok ? await response.json().catch(() => null) : null;
  if (!Array.isArray(body?.records)) throw new NoticeError("source_unavailable", { status: 503 });
  return body.records.filter(row => text(row.fields?.[field]) === ref);
}

// Only what approval itself recorded for this exact payment.
async function approvedMembership(env, ref, now) {
  const [rights, payments] = await Promise.all([
    rowsByRef(env, env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS_ID || ENTITLEMENTS, "payment_ref", ref),
    rowsByRef(env, env.AIRTABLE_TABLE_PAYMENTS_ID || PAYMENTS, "Payment Reference", ref),
  ]);
  if (rights.length !== 1) throw new NoticeError("entitlement_not_found");
  const paid = payments[0]?.fields;
  if (payments.length !== 1 || lower(paid["Payment Status"]) !== "paid" || lower(paid["Verification Status"]) !== "verified") throw new NoticeError("payment_not_verified");
  const f = rights[0].fields, expire = Date.parse(f.expire_at);
  // Approval records MMD Member and Elite by label; the table has no package choice for them.
  const label = LABELS[(lower(f.package_code) || lower(f.target_package_label)).replace(/[^a-z0-9]+/g, "_")];
  if (!label) throw new NoticeError("package_unknown", { retryable: false });
  if (!Number.isFinite(expire)) throw new NoticeError("expiry_missing");
  if (lower(f.access_status) !== "active" || (f.member_status && lower(f.member_status) !== "active") || f.benefit_reversed_at || expire <= now) throw new NoticeError("entitlement_not_active");
  const to = lineId(f.line_user_id);
  if (!to) throw new NoticeError("line_identity_missing", { retryable: false });
  return { to, label, expire };
}

// null means "not confirmed": the notice then says so instead of showing a number.
async function verifiedPoints(env, lineUserId) {
  try {
    const response = await env.MEMBER_PAGES_MEMBER_WALLET.fetch(new Request("https://member-pages-worker.internal/__internal/hype/member-wallet", {
      method: "POST", headers: { "content-type": "application/json", "x-mmd-internal-call": "true", "x-mmd-service-binding": "admin-worker" },
      body: JSON.stringify({ line_user_id: lineUserId, scope: "points" }), signal: AbortSignal.timeout(6000) }));
    const points = response.ok ? (await response.json())?.points : null;
    return points?.status === "verified" && Number.isSafeInteger(points.active_points) && points.active_points >= 0 ? points.active_points : null;
  } catch { return null; }
}

export function noticeText({ label, expire, points }) {
  const date = new Intl.DateTimeFormat("th-TH-u-ca-buddhist", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Bangkok" })
    .formatToParts(new Date(expire)).filter(part => ["day", "month", "year"].includes(part.type)).map(part => part.value).join(" ");
  return ["ยืนยันสมาชิกเรียบร้อยแล้วค่ะ", "", "แพ็กเกจ: " + label, "วันหมดอายุ: " + date,
    "แต้มสะสม: " + (points === null ? "กำลังตรวจสอบ ดูยอดล่าสุดได้ที่ MY STATUS" : points.toLocaleString("en-US") + " แต้ม"),
    "", "MY STATUS", MY_STATUS_URL].join("\n");
}

export async function buildNotice(env, ref, now = Date.now()) {
  const member = await approvedMembership(env, ref, now);
  return { to: member.to, text: noticeText({ ...member, points: await verifiedPoints(env, member.to) }) };
}

async function pushLine(env, { to, text: message }, retryKey) {
  const token = text(env.LINE_CHANNEL_ACCESS_TOKEN);
  if (!token) throw new NoticeError("line_token_missing");
  // LINE answers 200 to a push for someone who blocked the account, but 404 for their profile.
  const profile = await fetch("https://api.line.me/v2/bot/profile/" + to, { headers: { authorization: "Bearer " + token }, signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (profile?.status === 404) throw new NoticeError("line_not_reachable", { retryable: false });
  const response = await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json", "x-line-retry-key": retryKey },
    body: JSON.stringify({ to, messages: [{ type: "text", text: message }] }), signal: AbortSignal.timeout(15000) });
  // 409 with this header: LINE already accepted this same message earlier.
  if (response.ok || (response.status === 409 && response.headers.get("x-line-accepted-request-id"))) return;
  throw new NoticeError("line_http_" + response.status, { retryable: response.status >= 500 || [408, 409, 429].includes(response.status) });
}

const retryKeyOf = id => `${id.slice(0, 8)}-${id.slice(8, 12)}-4${id.slice(13, 16)}-a${id.slice(17, 20)}-${id.slice(20, 32)}`;

async function alertAdmin(env, ref, code, final) {
  if (!env.TELEGRAM_CHAT_ID) return false;
  const result = await sendTelegram(env, {
    chat_id: text(env.TELEGRAM_CHAT_ID), message_thread_id: Number(env.TG_THREAD_PAYMENTS_MEMBERSHIP || env.TG_THREAD_MEMBERSHIP || 20),
    text: ["<b>แจ้งสมาชิกทาง LINE ไม่สำเร็จ</b>", "เหตุผล: " + reasonText(code), "รหัสชำระเงิน: <code>" + ref + "</code>",
      final ? "ระบบหยุดส่งแล้ว กรุณาแจ้งลูกค้าเอง" : "ระบบกำลังลองส่งใหม่เอง ยังไม่ต้องส่งซ้ำ",
      '<a href="https://mmdbkk.com' + LINE_NOTICE_PATH + '">เปิดหน้าแจ้งเตือน LINE</a>'].join("\n"),
  }).catch(() => null);
  return result?.ok === true;
}

const allowed = (doc, to) => doc.mode === "live" || (doc.mode === "qa" && Boolean(doc.qa) && doc.qa.line_user_id === to);
// The owner's manual log. A notice someone already handled by hand is never sent again.
async function handledByHand(bucket, ref) {
  const id = await notificationDigest("membership-result:@mmdprive:" + ref);
  return Boolean(await bucket.get("payment-notifications/v1/owner-membership-line/receipts/" + id + ".json"));
}

async function deliver(env, record, checkpoint) {
  const ref = record.payload.payment_ref, bucket = env.LINE_SLIP_EVIDENCE;
  let state = record.state || {};
  const save = async patch => { state = { ...state, ...patch }; await checkpoint(state); };
  let failure = state.failed ? new NoticeError(state.failed, { retryable: false }) : null;
  if (!failure) {
    try {
      if (await handledByHand(bucket, ref)) return { ok: true, result: { status: "handled_by_hand" } };
      const { doc } = await readNoticeSettings(bucket);
      if (doc.mode === "off") throw new NoticeError("notice_paused");
      // Saved before the first send, so every retry repeats the same message to the same person.
      if (!state.notice) await save({ notice: await buildNotice(env, ref) });
      if (!allowed(doc, state.notice.to)) throw new NoticeError("notice_paused");
      await pushLine(env, state.notice, retryKeyOf(record.id));
      return { ok: true, result: { status: "sent", sent_at: Date.now() } };
    } catch (error) {
      failure = error instanceof NoticeError ? error : new NoticeError("send_failed");
    }
  }
  const final = !failure.retryable || record.attempts >= LAST_ATTEMPT;
  let told = true;
  if (final ? state.alerted !== "final" : record.attempts >= EARLY_ALERT && !state.alerted) {
    told = await alertAdmin(env, ref, failure.code, final);
    if (told) await save({ alerted: final ? "final" : "early" });
  }
  // The send is over, but keep the job until an admin has been told.
  if (final && !told && record.attempts < LAST_ATTEMPT) {
    await save({ failed: failure.code });
    return { ok: false, error: failure.code, result: { status: "failed", reason: failure.code } };
  }
  return { ok: false, retryable: !final, error: failure.code, result: { status: final ? "failed" : "retrying", reason: failure.code } };
}

// Called after an approval is recorded. Never throws.
export async function notifyMembershipApproved(env, { payment_ref: ref, payment_stage: stage } = {}) {
  try {
    const bucket = env.LINE_SLIP_EVIDENCE;
    if (stage !== "membership" || !validRef(ref) || !bucket?.get || !bucket?.put) return { status: "not_applicable" };
    const { doc } = await readNoticeSettings(bucket);
    if (doc.mode === "off") return { status: "off" };
    // While testing, other customers never enter the queue.
    if (doc.mode === "qa" && !allowed(doc, (await approvedMembership(env, ref, Date.now())).to)) return { status: "qa_only" };
    const out = await dispatchPaymentNotification({ bucket, lane: NOTICE_LANE, eventKey: ref, payload: { payment_ref: ref },
      deliver: (record, checkpoint) => deliver(env, record, checkpoint) });
    return { status: out.delivered ? "sent" : out.queued ? "queued" : "failed", reason: out.result?.reason || null };
  } catch (error) {
    console.warn("membership_line_notice_failed", error instanceof NoticeError ? error.code : error?.name);
    return { status: "failed", reason: "notice_unavailable" };
  }
}

export function drainMembershipNotices(env, options = {}) {
  return drainPaymentNotifications({ ...options, bucket: env.LINE_SLIP_EVIDENCE, lane: NOTICE_LANE, deliver: (record, checkpoint) => deliver(env, record, checkpoint) });
}

export async function noticeStatus(env, ref) {
  const bucket = env.LINE_SLIP_EVIDENCE;
  const record = await readPaymentNotification({ bucket, lane: NOTICE_LANE, eventKey: ref });
  if (!record) return { status: await handledByHand(bucket, ref) ? "handled_by_hand" : "none" };
  const reason = record.result?.reason || record.last_error;
  return { status: record.status === "delivered" ? record.result?.status || "sent" : record.status === "manual_review" || record.state?.failed ? "failed" : "queued",
    at: record.updated_at || record.created_at, reason: reason ? reasonText(reason) : null };
}

// One press of the test button is one message, even if the browser repeats the request.
export async function sendQaTest(env, ref, nonce, qa) {
  const notice = await buildNotice(env, ref);
  if (!qa || notice.to !== qa.line_user_id) throw new NoticeError("not_the_qa_account");
  let failure;
  const out = await dispatchPaymentNotification({ bucket: env.LINE_SLIP_EVIDENCE, lane: TEST_LANE, eventKey: ref + ":" + nonce, payload: { payment_ref: ref },
    deliver: async record => {
      try { await pushLine(env, notice, retryKeyOf(record.id)); return { ok: true, result: { status: "sent" } }; }
      catch (error) { failure = error instanceof NoticeError ? error.code : "send_failed"; return { ok: false, retryable: false, error: failure }; }
    } });
  if (!out.delivered) throw new NoticeError(failure || "send_failed", { status: 502 });
}
export { approvedMembership, reasonText, validRef, REASONS };
export const LINE_NOTICE_PATH = "/internal/admin/work/line-notices";
