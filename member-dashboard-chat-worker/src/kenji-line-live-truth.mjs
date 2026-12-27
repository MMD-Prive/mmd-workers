import { MMD_MEMBERSHIP_STATUS_COPY_TH } from "./mmd-i18n.mjs";

const MEMBER_TRUTH_URL = "https://member-pages-worker.internal/__internal/kenji/member-truth";
const MEMBER_SNAPSHOT_URL = "https://member-pages-worker.internal/__internal/kenji/member-reply-snapshot";
const AUTHORITY = "my_mmd_entitlement_resolver_v1";
const TIMEOUT_MS = 1600;
const MEMBERSHIP_TIMEOUT_MS = 4500;
const LIVE_TRUTH_INTENTS = new Set(["my_status", "membership_status", "membership_renewal", "points_status"]);
const POINTS_LIFF_URL = "https://miniapp.line.me/2010862595-yT4DCEMc/?intent=status&view=points";

function text(value) {
  return value == null ? "" : String(value).trim();
}

function lineUserIdOf(event = {}) {
  const value = event?.source?.type === "user" ? text(event?.source?.userId) : "";
  return /^U[0-9a-f]{32}$/i.test(value) ? value : "";
}

function safeLifecycle(value) {
  const lifecycle = text(value).toLowerCase();
  return ["active", "expiring_soon", "grace", "expired", "inactive", "pending", "revoked", "blocked"].includes(lifecycle)
    ? lifecycle
    : "unknown";
}

function safeLevel(value) {
  const level = text(value).toLowerCase();
  return ["black_card", "svip", "vip", "private_premium", "private_standard", "red_card", "public_member", "guest_pass", "none"].includes(level)
    ? level
    : "none";
}

function safeEnvelope(value) {
  const envelope = text(value).toLowerCase();
  return ["none", "standard", "premium", "vip", "svip", "black_card"].includes(envelope) ? envelope : "none";
}

function hasVerifiedPoints(points) {
  return points?.status === "verified" && Number.isSafeInteger(points.active_points) && points.active_points >= 0;
}

function boundedTruth(payload = {}, intent = "") {
  const owner = payload.owner_membership_context;
  if (intent === "my_status" && payload.ok === true && payload.authority === AUTHORITY &&
      payload.identity_status === "owner_oa_linked" && owner?.authority === "owner_per_rename_membership_context_v1" &&
      owner.membership_known === true && owner.access_verified === false && owner.source_record_id && !owner.conflict) {
    return { ok: true, authority: AUTHORITY, identity_status: "owner_oa_linked", owner_membership_context: owner };
  }
  const reviewed = owner?.renewal_offer;
  if (payload.ok === true && payload.authority === AUTHORITY && payload.identity_status === "owner_oa_linked" &&
    owner?.authority === "owner_per_rename_membership_context_v1" && owner.access_verified === false &&
    owner.level === "private_premium" && owner.status === "owner_confirmed_expiry" && !owner.conflict &&
    reviewed?.authority === "owner_reviewed_account_renewal_v1" && reviewed.status === "ready" &&
    reviewed.source_record_id === owner.source_record_id && reviewed.approval_ref &&
    reviewed.package_code === "premium" && reviewed.amount_thb === 2500 && reviewed.membership_years === 1 && reviewed.bonus_years === 1 &&
    reviewed.grants_access === false && reviewed.requires_verified_payment === true &&
    Date.now() >= Date.parse(reviewed.approved_at) && Date.now() < Date.parse(reviewed.valid_before)) {
    return { ok: true, authority: AUTHORITY, identity_status: "owner_oa_linked", owner_membership_context: owner,
      membership: {level: "private_premium", label: "Premium", lifecycle: "expired", expire_at: owner.expire_at,
        public_service_access:false, private_visibility_envelope:"none", member_blocked:false},
      points:{status:"unavailable",active_points:null},renewal:{...reviewed} };
  }
  if (payload?.ok !== true || payload?.authority !== AUTHORITY || payload?.identity_status !== "resolved") return null;
  const history = payload.service_history;
  const serviceHistory = history?.status === "verified" && Array.isArray(history.dates)
    ? { status: "verified", dates: history.dates.slice(0, 3) }
    : { status: "unavailable" };
  if (intent === "my_status" && payload.customer_status === "prospect") {
    return { ok: true, authority: AUTHORITY, identity_status: "resolved",
      customer_status: "prospect", service_history: serviceHistory };
  }
  const membership = payload?.membership && typeof payload.membership === "object" ? payload.membership : {};
  const former = payload?.former_private_membership && typeof payload.former_private_membership === "object" ? payload.former_private_membership : null;
  const points = payload?.points && typeof payload.points === "object" ? payload.points : {};
  const current = intent === "my_status" && membership.member_blocked === false
    && ["active", "expiring_soon"].includes(membership.lifecycle);
  const showSummary = current || (intent === "my_status" && membership.member_blocked === false
    && ["expired", "grace"].includes(membership.lifecycle));
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
  const amount = payload.wallet?.available_thb;
  const wallet = current && payload.wallet?.status === "verified" && payload.wallet.authority === "verified_client_credits_v1"
    && Number.isFinite(amount) && amount >= 0 && Number.isSafeInteger(Math.round(amount * 100))
    && Math.round(amount * 100) / 100 === amount
      ? {status: "verified", available_thb: amount} : {status: "unavailable"};
  const verifiedPoints = hasVerifiedPoints(points) && (intent !== "my_status" || showSummary) &&
    (intent !== "my_status" || points.authority === "canonical_paid_points_source_guard_v1");
  const renewalPromotion = payload.renewal?.promotion || payload.renewal || {};
  return {
    ok: true,
    authority: AUTHORITY,
    identity_status: "resolved",
    display_name: text(payload.display_name).slice(0, 120),
    membership: {
      level: safeLevel(membership.level),
      label: text(membership.label).slice(0, 40),
      lifecycle: safeLifecycle(membership.lifecycle),
      expire_at: /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(text(membership.expire_at)) ? text(membership.expire_at) : "",
      public_service_access: membership.public_service_access === true,
      private_visibility_envelope: safeEnvelope(membership.private_visibility_envelope),
      member_blocked: membership.member_blocked === true,
    },
    former_private_membership: former && ["expired", "grace"].includes(safeLifecycle(former.lifecycle)) &&
      ["black_card", "svip", "vip", "private_premium", "private_standard"].includes(safeLevel(former.level))
      ? {
        level: safeLevel(former.level),
        label: text(former.label).slice(0, 40),
        lifecycle: safeLifecycle(former.lifecycle),
        expire_at: /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(text(former.expire_at)) ? text(former.expire_at) : "",
      } : null,
    points: {
      status: verifiedPoints ? "verified" : "unavailable",
      active_points: verifiedPoints ? points.active_points : null,
      ...(showSummary && verifiedPoints ? {pending_points: count(points.pending_points), expired_points: count(points.expired_points),
        carry_thb: Number.isSafeInteger(points.carry_thb) && points.carry_thb >= 0 && points.carry_thb < 100 ? points.carry_thb : null} : {}),
    },
    ...(intent === "my_status" ? { wallet, service_history: showSummary ? serviceHistory : {status:"unavailable"} } : {}),
    renewal: payload.renewal?.status === "ready" && payload.membership?.member_blocked !== true &&
      ({private_standard:"standard",private_premium:"premium"})[membership.level] === payload.renewal.package_code &&
      Number.isSafeInteger(payload.renewal.amount_thb) && payload.renewal.amount_thb > 0 &&
      Number.isSafeInteger(payload.renewal.membership_years) && payload.renewal.membership_years > 0 &&
      payload.renewal.discount_verified === true
      ? { status: "ready", package_code: payload.renewal.package_code,
        amount_thb: payload.renewal.amount_thb, membership_years: payload.renewal.membership_years, discount_verified: true,
        bonus_years: Number.isSafeInteger(renewalPromotion.bonus_years) && renewalPromotion.bonus_years > 0 ? renewalPromotion.bonus_years : 0,
        bonus_months: Number.isSafeInteger(renewalPromotion.bonus_months) && renewalPromotion.bonus_months > 0 ? renewalPromotion.bonus_months : 0,
        bonus_days: Number.isSafeInteger(renewalPromotion.bonus_days) && renewalPromotion.bonus_days > 0 ? renewalPromotion.bonus_days : 0 }
      : { status: "review_required" },
  };
}

export function kenjiLiveTruthRequired(intent = "") {
  return LIVE_TRUTH_INTENTS.has(text(intent).toLowerCase());
}

// Fixed vocabulary only: never log identity, response bodies or exception text.
function truthDiagnostic(intent, reason, status = null) {
  try {
    console.log(JSON.stringify({ kenji_member_truth: "failed", intent, reason,
      http_status: Number.isInteger(status) ? status : null }));
  } catch { /* diagnostics must not affect the customer reply */ }
}

export async function resolveKenjiLineLiveTruth({ env = {}, event = {}, intent = "" } = {}) {
  const effectiveIntent = text(intent).toLowerCase();
  if (!kenjiLiveTruthRequired(effectiveIntent)) {
    return { ok: false, status: "not_required", authority: AUTHORITY };
  }
  const lineUserId = lineUserIdOf(event);
  if (!lineUserId || !env.MEMBER_PAGES_WORKER?.fetch) {
    truthDiagnostic(effectiveIntent, !lineUserId ? "identity_invalid" : "binding_missing");
    return { ok: false, status: "unavailable", authority: AUTHORITY };
  }

  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort("kenji_live_truth_timeout");
      reject(new Error("kenji_live_truth_timeout"));
    }, ["my_status", "membership_status", "membership_renewal"].includes(effectiveIntent) ? MEMBERSHIP_TIMEOUT_MS : TIMEOUT_MS);
  });
  try {
    const payloadResult = await Promise.race([deadline, (async () => {
    const response = await env.MEMBER_PAGES_WORKER.fetch(new Request(MEMBER_TRUTH_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-internal-call": "true",
        "x-mmd-service-binding": "member-dashboard-chat-worker",
      },
      body: JSON.stringify({ line_user_id: lineUserId, intent: effectiveIntent }),
      signal: controller.signal,
    }));
    const payload = await response.json().catch(() => null);
    return { response, payload };
    })()]);
    const { response, payload } = payloadResult;
    // Expected unknown-identity/no-entitlement results use HTTP 200 too.
    // Preserve only our authority's bounded failure vocabulary.
    const failure = text(payload?.failure_class || payload?.status);
    if (payload?.ok === false && payload?.authority === AUTHORITY &&
      ["identity_unresolved", "no_entitlement", "upstream_error", "projection_invalid"].includes(failure)) {
      truthDiagnostic(effectiveIntent, failure, response.status);
      return { ok: false, status: failure, failure_class: failure, authority: AUTHORITY };
    }
    if (!response.ok) {
      truthDiagnostic(effectiveIntent, "upstream_http_error", response.status);
      return { ok: false, status: "upstream_error", failure_class: "upstream_error", authority: AUTHORITY };
    }
    const truth = boundedTruth(payload || {}, effectiveIntent);
    if (!truth) truthDiagnostic(effectiveIntent, "contract_invalid", response.status);
    return truth || { ok: false, status: "unavailable", authority: AUTHORITY };
  } catch {
    truthDiagnostic(effectiveIntent, controller.signal.aborted ? "timeout" : "transport_error");
    if (controller.signal.aborted) return { ok: false, status: "upstream_error", failure_class: "upstream_error", failure_reason: "timeout", authority: AUTHORITY };
    return { ok: false, status: "unavailable", authority: AUTHORITY };
  } finally {
    clearTimeout(timer);
  }
}

// Retry only a pending exact Checkpts snapshot against the canonical payment-backed
// ledger. Conflicting verified membership snapshots never share a Points balance.
export async function resolveKenjiCheckptsTruth({ env = {}, event = {}, useSnapshot = true } = {}) {
  if (!useSnapshot) return resolveKenjiLineLiveTruth({ env, event, intent: "points_status" });
  const snapshot = await resolveKenjiLineSnapshotTruth({ env, event });
  if (snapshot.ok === true && snapshot.authority === AUTHORITY &&
      snapshot.identity_status === "resolved" && hasVerifiedPoints(snapshot.points)) return snapshot;
  const fresh = await resolveKenjiLineLiveTruth({ env, event, intent: "points_status" });
  if (fresh.ok === true && fresh.authority === AUTHORITY && fresh.identity_status === "resolved" &&
      hasVerifiedPoints(fresh.points)) {
    if (snapshot.ok !== true) return fresh;
    const fingerprint = (v) => [v?.membership?.level, v?.membership?.lifecycle,
      v?.membership?.expire_at].map(text).join("|");
    if (snapshot.authority === AUTHORITY && snapshot.identity_status === "resolved" &&
        fingerprint(snapshot) === fingerprint(fresh)) return fresh;
    return { ...snapshot, points: { status: "unavailable", active_points: null } };
  }
  // Preserve independently confirmed membership even when Points remain pending.
  return snapshot.ok === true ? snapshot : fresh;
}

export async function resolveKenjiLineSnapshotTruth({ env = {}, event = {} } = {}) {
  const lineUserId = lineUserIdOf(event);
  if (!lineUserId || !env.MEMBER_PAGES_WORKER?.fetch) {
    return { ok: false, status: "unavailable", authority: AUTHORITY };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("kenji_snapshot_timeout"), 900);
  try {
    const response = await env.MEMBER_PAGES_WORKER.fetch(new Request(MEMBER_SNAPSHOT_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-internal-call": "true",
        "x-mmd-service-binding": "member-dashboard-chat-worker",
      },
      body: JSON.stringify({ line_user_id: lineUserId }),
      signal: controller.signal,
    }));
    if (!response.ok) return { ok: false, status: "unavailable", authority: AUTHORITY };
    return boundedTruth(await response.json().catch(() => null)) ||
      { ok: false, status: "unavailable", authority: AUTHORITY };
  } catch {
    return { ok: false, status: "unavailable", authority: AUTHORITY };
  } finally {
    clearTimeout(timer);
  }
}

function formatThaiDate(value = "") {
  const raw = text(value).slice(0, 10);
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  const months = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const month = months[Number(match[2]) - 1];
  if (!month) return "";
  return `${Number(match[3])} ${month} ${Number(match[1]) + 543}`;
}

function membershipStatusText(membership = {}) {
  const label = text(membership.label) || "สมาชิก MMD";
  const lifecycle = safeLifecycle(membership.lifecycle);
  const expiry = formatThaiDate(membership.expire_at);
  if (lifecycle === "active") return `ตอนนี้สถานะที่ยืนยันได้คือ ${label} และยัง Active อยู่ครับ${expiry ? ` หมดอายุ ${expiry}` : ""}`;
  if (lifecycle === "expiring_soon") return `ตอนนี้สถานะที่ยืนยันได้คือ ${label} และยัง Active อยู่ครับ${expiry ? ` หมดอายุ ${expiry}` : ""}`;
  if (lifecycle === "grace") return `ตอนนี้สถานะที่ยืนยันได้คือ ${label} และอยู่ในช่วง Grace ครับ${expiry ? ` โดยรอบสิทธิ์เดิมสิ้นสุด ${expiry}` : ""}`;
  if (lifecycle === "expired") return `ตอนนี้สถานะ ${label} หมดอายุแล้วครับ${expiry ? ` ตั้งแต่ ${expiry}` : ""}`;
  if (lifecycle === "blocked" || membership.member_blocked === true) return "ตอนนี้บัญชีสมาชิกมีสถานะระงับการใช้งานครับ";
  if (lifecycle === "revoked") return "ตอนนี้สิทธิ์สมาชิกเดิมถูกยกเลิกแล้วครับ";
  return "ตอนนี้ยังไม่พบสิทธิ์สมาชิกที่ Active อยู่ครับ";
}

function privateEnvelopeLabel(value = "") {
  const envelope = safeEnvelope(value);
  if (envelope === "standard") return "Private Standard";
  if (envelope === "premium") return "Private Premium";
  if (envelope === "vip") return "VIP";
  if (envelope === "svip") return "SVIP";
  if (envelope === "black_card") return "Black Card";
  return "";
}

function membershipRightsText(membership = {}) {
  const lifecycle = safeLifecycle(membership.lifecycle);
  if (!["active", "expiring_soon", "grace"].includes(lifecycle) || membership.member_blocked === true) return "";

  const parts = [];
  parts.push(membership.public_service_access === true ? "Public Service: ใช้ได้" : "Public Service: ยังไม่เปิด");
  const privateLabel = privateEnvelopeLabel(membership.private_visibility_envelope);
  parts.push(privateLabel ? `Private visibility: ${privateLabel}` : "Private visibility: ยังไม่เปิด");

  return `\nสิทธิ์ที่ยืนยันได้ตอนนี้ — ${parts.join(" · ")}\nการเข้าถึง GWs/EMs และ Model รายบุคคลยังตรวจแยกตามสิทธิ์ของบัญชีและการอนุญาต ไม่ได้เปิดทั้งหมดจากระดับสมาชิกเพียงอย่างเดียวครับ`;
}

function knownIdentity(continuity = {}) {
  return Boolean(text(continuity.client_record_id || continuity?.matrix?.client_record_id));
}

export function buildKenjiLiveTruthDecision(intent = "", liveTruth = {}, continuity = {}) {
  const value = text(intent).toLowerCase();
  if (!kenjiLiveTruthRequired(value)) return null;
  if (value === "membership_status" && boundedTruth(liveTruth)?.identity_status === "owner_oa_linked") {
    return buildKenjiLiveTruthDecision("membership_renewal", liveTruth, continuity);
  }

  if (value === "membership_renewal") {
    const trusted = boundedTruth(liveTruth);
    const quote = trusted?.renewal;
    const ready = quote?.status === "ready";
    const extraTerm = ready ? [
      quote.bonus_months ? `CARE BACK เพิ่ม ${quote.bonus_months} เดือน` : "",
      quote.bonus_days ? `CARE BACK เพิ่ม ${quote.bonus_days} วัน` : "",
    ].filter(Boolean).join("\n") : "";
    return {
      text: ready ? `${membershipStatusText(trusted.membership)}\n${MMD_MEMBERSHIP_STATUS_COPY_TH.renewal_offer({
        label: quote.package_code === "standard" ? "Standard" : "Premium",
        amount: quote.amount_thb.toLocaleString("th-TH"), years: quote.bonus_years ? MMD_MEMBERSHIP_STATUS_COPY_TH.renewal_term_bonus({years:quote.membership_years,bonus:quote.bonus_years}) : quote.membership_years,
      })}${extraTerm ? "\n" + extraTerm : ""}\n${MMD_MEMBERSHIP_STATUS_COPY_TH.renewal_payment_pending}` : MMD_MEMBERSHIP_STATUS_COPY_TH.renewal_pending,
      reply_source: ready ? "live_truth" : "live_truth_unavailable",
      truth_status: ready ? "verified" : "unavailable", truth_authority: AUTHORITY,
      handoff_required: true, handoff_reason: ready ? "renewal:payment_destination_required" : "renewal:evidence_required",
      guard_blocked: false, live_truth_used: ready, live_truth_verified: ready,
    };
  }

  if (liveTruth?.ok === true && liveTruth.authority === AUTHORITY && liveTruth.identity_status === "resolved") {
    if (value === "membership_status") {
      return {
        text: `${membershipStatusText(liveTruth.membership || {})}${membershipRightsText(liveTruth.membership || {})}`,
        reply_source: "live_truth",
        guard_blocked: false,
        guard_reason: "",
        handoff_required: false,
        handoff_reason: "",
        truth_authority: AUTHORITY,
        truth_status: "verified",
        live_truth_used: true,
        live_truth_verified: true,
      };
    }
    if (value === "points_status" && hasVerifiedPoints(liveTruth.points)) {
      const points = liveTruth.points.active_points;
      const name = text(liveTruth.display_name);
      return {
        text: `${name ? `คุณ${name} ` : ""}ตอนนี้มี ${points.toLocaleString("th-TH")} Points ครับ\nดูรายละเอียดใน My MMD > Points ได้ที่นี่ครับ → ${POINTS_LIFF_URL}`,
        reply_source: "live_truth",
        guard_blocked: false,
        guard_reason: "",
        handoff_required: false,
        handoff_reason: "",
        truth_authority: AUTHORITY,
        truth_status: "verified",
        live_truth_used: true,
        live_truth_verified: true,
      };
    }
  }

  if (value === "points_status") {
    return {
      text: `ตอนนี้ยังอ่านยอดล่าสุดจากระบบไม่ได้ครับ เลยยังไม่ยืนยันตัวเลขให้ผิด เปิด My MMD > Points เพื่อตรวจสอบได้ที่นี่ครับ → ${POINTS_LIFF_URL}`,
      reply_source: "live_truth_unavailable",
      guard_blocked: false,
      guard_reason: knownIdentity(continuity) ? "live_truth_unavailable_known_identity" : "live_truth_unavailable",
      handoff_required: knownIdentity(continuity),
      handoff_reason: knownIdentity(continuity) ? `${value}:live_truth_unavailable` : "",
      truth_authority: AUTHORITY,
      truth_status: "unavailable",
      live_truth_used: false,
      live_truth_verified: false,
    };
  }

  const failureClass = text(liveTruth?.failure_class || liveTruth?.status).toLowerCase();
  if (value === "membership_status" && ["identity_unresolved", "no_entitlement", "upstream_error", "projection_invalid"].includes(failureClass)) {
    const message = MMD_MEMBERSHIP_STATUS_COPY_TH[failureClass];
    return {
      text: message,
      reply_source: "live_truth_unavailable",
      guard_blocked: false,
      guard_reason: `membership_status:${failureClass}`,
      handoff_required: false,
      handoff_reason: "",
      truth_authority: AUTHORITY,
      truth_status: failureClass,
      live_truth_used: false,
      live_truth_verified: false,
    };
  }

  if (knownIdentity(continuity)) {
    return {
      text: "ผมเจอบัญชีที่ผูกไว้แล้วครับ แต่สถานะล่าสุดยังอ่านจากตัวตรวจสิทธิ์ไม่สำเร็จ เลยยังไม่ยืนยันระดับหรือวันหมดอายุให้ผิดครับ",
      reply_source: "live_truth_unavailable",
      guard_blocked: false,
      guard_reason: "live_truth_unavailable_known_identity",
      handoff_required: true,
      handoff_reason: `${value}:live_truth_unavailable`,
      truth_authority: AUTHORITY,
      truth_status: "unavailable",
      live_truth_used: false,
      live_truth_verified: false,
    };
  }

  // A missing Client link is not permission to bypass the canonical result and
  // fall through to legacy status copy (or infer identity from a typed name).
  return {
    text: "ตอนนี้ยังอ่านสิทธิ์สมาชิกจากบัญชี LINE นี้ไม่สำเร็จครับ จึงยังไม่ยืนยันระดับหรือวันหมดอายุได้",
    reply_source: "live_truth_unavailable",
    guard_blocked: false,
    guard_reason: "live_truth_unavailable",
    handoff_required: true,
    handoff_reason: `${value}:live_truth_unavailable`,
    truth_authority: AUTHORITY,
    truth_status: "unavailable",
    live_truth_used: false,
    live_truth_verified: false,
  };
}

export const KENJI_LIVE_TRUTH_AUTHORITY = AUTHORITY;

