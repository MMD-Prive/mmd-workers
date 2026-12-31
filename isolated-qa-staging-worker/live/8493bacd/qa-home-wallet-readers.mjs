// ../../../../../../private/tmp/mmd-home-wallet-fix/member-app-client-credits.js
var ACTIVE_STATUSES = /* @__PURE__ */ new Set(["available", "partially_used"]);
var VERIFIED_CREDIT_STATUS = "verified";
var VERIFIED_CREDIT_SOURCE = "payment_authority";
var CAMPAIGN_CREDIT_SOURCE = "campaign_worker";
var DOUBLE_MOMENT_CAMPAIGN = "promo_double_moment_sep2026";
var DOUBLE_MOMENT_PAID_AMOUNT = 2e4;
var DOUBLE_MOMENT_BONUS_AMOUNT = 3500;
var DOUBLE_MOMENT_MINIMUM_SERVICE = 2e4;
var MONEY_TOLERANCE = 1e-3;
function clean(value, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}
function normalized(value) {
  return clean(value, 80).toLowerCase().replace(/[\s-]+/g, "_");
}
function asNumber(value) {
  if (value === null || value === void 0 || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
function creditFields(record) {
  return record?.fields && typeof record.fields === "object" ? record.fields : {};
}
function isVerifiedClientCreditRecord(record) {
  const fields = creditFields(record);
  const verificationStatus = normalized(fields["Verification Status"]);
  const verificationSource = normalized(fields["Verification Source"]);
  const creditAuthority = normalized(fields["Credit Authority"]) || verificationSource;
  const creditType = normalized(fields["Credit Type"]) || "carried_forward_deposit";
  const campaignId = clean(fields["Campaign ID"], 120);
  const campaignClaimId = clean(fields["Campaign Claim ID"], 160);
  const policyVersion = clean(fields["Policy Version"], 80);
  const verifiedAmount = Math.max(0, asNumber(fields["Verified Amount THB"]) || 0);
  const backingPaymentAmount = Math.max(0, asNumber(fields["Backing Payment Amount THB"]) || 0);
  const originalAmount = Math.max(0, asNumber(fields["Original Amount THB"]) || 0);
  const availableAmount = Math.max(0, asNumber(fields["Available Amount THB"]) || 0);
  const appliedAmount = Math.max(0, asNumber(fields["Applied Amount THB"]) || 0);
  const reservedAmount = Math.max(0, asNumber(fields["Reserved Amount THB"]) || 0);
  const bonusSequence = asNumber(fields["Bonus Sequence"]);
  const minimumServiceAmount = Math.max(0, asNumber(fields["Minimum Service Amount THB"]) || 0);
  const amountsValid = originalAmount > 0 && availableAmount <= originalAmount + MONEY_TOLERANCE && appliedAmount <= originalAmount + MONEY_TOLERANCE && reservedAmount <= originalAmount + MONEY_TOLERANCE && availableAmount + appliedAmount + reservedAmount <= originalAmount + MONEY_TOLERANCE;
  if (verificationStatus !== VERIFIED_CREDIT_STATUS || !amountsValid) return false;
  if (creditAuthority === "double_moment_coordinator" || ["v2", "v3"].includes(policyVersion)) {
    if (["Original Amount THB", "Available Amount THB", "Applied Amount THB", "Reserved Amount THB", "Verified Amount THB", "Backing Payment Amount THB", "Minimum Service Amount THB", "Bonus Sequence"].some((key) => typeof fields[key] !== "number" || !Number.isFinite(fields[key]) || fields[key] < 0)) return false;
    const expected = creditType === "paid_credit" ? 1e4 : creditType === "bonus_credit" ? 3500 : 0;
    return ["v2", "v3"].includes(policyVersion) && creditAuthority === "double_moment_coordinator" && verificationSource === VERIFIED_CREDIT_SOURCE && campaignId === DOUBLE_MOMENT_CAMPAIGN && campaignClaimId.length > 0 && [1, 2].includes(bonusSequence) && originalAmount === expected && expected > 0 && backingPaymentAmount === DOUBLE_MOMENT_PAID_AMOUNT && minimumServiceAmount === DOUBLE_MOMENT_MINIMUM_SERVICE && (creditType !== "paid_credit" || verifiedAmount === expected) && Number.isFinite(Date.parse(fields["Issued At"])) && Number.isFinite(Date.parse(fields["Expires At"])) && availableAmount + appliedAmount + reservedAmount === expected;
  }
  if (creditType === "bonus_credit") {
    return creditAuthority === CAMPAIGN_CREDIT_SOURCE && verificationSource === VERIFIED_CREDIT_SOURCE && campaignId === DOUBLE_MOMENT_CAMPAIGN && campaignClaimId.length > 0 && policyVersion === "v1" && originalAmount === DOUBLE_MOMENT_BONUS_AMOUNT && backingPaymentAmount + MONEY_TOLERANCE >= DOUBLE_MOMENT_PAID_AMOUNT && [1, 2].includes(bonusSequence) && minimumServiceAmount === DOUBLE_MOMENT_MINIMUM_SERVICE;
  }
  return creditAuthority === VERIFIED_CREDIT_SOURCE && verificationSource === VERIFIED_CREDIT_SOURCE && verifiedAmount + MONEY_TOLERANCE >= originalAmount;
}
function safeCredit(record, now) {
  const fields = creditFields(record);
  let status = normalized(fields.Status) || "unknown";
  const expiryValue = clean(fields["Expires At"], 80);
  const expiryMs = expiryValue ? Date.parse(expiryValue) : null;
  const hasInvalidExpiry = !!expiryValue && !Number.isFinite(expiryMs);
  if (ACTIVE_STATUSES.has(status)) {
    if (hasInvalidExpiry) status = "unknown";
    else if (expiryMs !== null && (fields["Policy Version"] === "v3" ? now >= expiryMs : now > expiryMs)) status = "expired";
  }
  const creditType = normalized(fields["Credit Type"]) || null;
  const isCancellationCarry = Number.isFinite(expiryMs) && creditType === "carried_forward_deposit" && ["client_cancel_no_penalty", "client_cancel_gt_48h"].includes(normalized(fields.Reason));
  return {
    creditId: clean(fields.credit_id, 120) || null,
    status,
    verified: true,
    verificationState: VERIFIED_CREDIT_STATUS,
    verificationStatus: VERIFIED_CREDIT_STATUS,
    verifiedAmountThb: Math.max(0, asNumber(fields["Verified Amount THB"]) || 0),
    creditType,
    expiresAt: Number.isFinite(expiryMs) ? new Date(expiryMs).toISOString() : null,
    expiryState: hasInvalidExpiry ? "checking" : expiryMs === null ? "not_set" : "confirmed",
    noticeType: isCancellationCarry ? "cancelled_deposit_credit" : null,
    originalAmountThb: Math.max(0, asNumber(fields["Original Amount THB"]) || 0),
    availableAmountThb: ACTIVE_STATUSES.has(status) ? Math.max(0, asNumber(fields["Available Amount THB"]) || 0) : 0,
    appliedAmountThb: Math.max(0, asNumber(fields["Applied Amount THB"]) || 0),
    reservedAmountThb: Math.max(0, asNumber(fields["Reserved Amount THB"]) || 0),
    creditType: normalized(fields["Credit Type"]) || "carried_forward_deposit",
    campaignId: clean(fields["Campaign ID"], 120) || null,
    campaignClaimId: clean(fields["Campaign Claim ID"], 160) || null,
    policyVersion: clean(fields["Policy Version"], 80) || null,
    bonusSequence: asNumber(fields["Bonus Sequence"]),
    minimumServiceAmountThb: Math.max(0, asNumber(fields["Minimum Service Amount THB"]) || 0),
    issuedAt: clean(fields["Issued At"], 80) || clean(fields["Created At"], 80) || null,
    expiresAt: clean(fields["Expires At"], 80) || null,
    refundable: fields.Refundable === true,
    note: clean(fields["Customer Display Note"], 500) || null,
    customerDisplayNote: clean(fields["Customer Display Note"], 500) || null,
    createdAt: clean(fields["Created At"], 80) || null
  };
}
function verifiedCreditsFromRecords(records = [], now = Date.now()) {
  const sets = /* @__PURE__ */ new Map();
  for (const row of records) {
    const f = creditFields(row);
    if (!["v2", "v3"].includes(f["Policy Version"]) && f["Credit Authority"] !== "double_moment_coordinator") continue;
    if (!isVerifiedClientCreditRecord(row)) throw Error("DOUBLE_MOMENT_CREDIT_UNCONFIRMED");
    const group = sets.get(f["Campaign Claim ID"]) || [];
    group.push(row);
    sets.set(f["Campaign Claim ID"], group);
  }
  for (const [claim, rows] of sets) {
    const expected = new Set(["paid:1", "paid:2", "bonus:1", "bonus:2"].map((s) => claim + ":" + s));
    if (rows.length !== 4 || rows.some((r) => !expected.delete(r.fields.credit_id)) || expected.size || new Set(rows.map((r) => r.fields["Expires At"])).size !== 1 || new Set(rows.map((r) => r.fields["Issued At"])).size !== 1 || new Set(rows.map((r) => r.fields["Policy Version"])).size !== 1) throw Error("DOUBLE_MOMENT_CREDIT_UNCONFIRMED");
  }
  const items = records.filter(isVerifiedClientCreditRecord).map((record) => safeCredit(record, now)).filter((item) => ["available", "partially_used", "used", "refunded", "expired", "unknown"].includes(item.status)).sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  const availableBalanceThb = items.filter((item) => item.verified === true && ACTIVE_STATUSES.has(item.status)).reduce((sum, item) => sum + item.availableAmountThb, 0);
  const buckets = items.filter((item) => item.verified === true && ACTIVE_STATUSES.has(item.status)).reduce((summary, item) => {
    if (item.creditType === "paid_credit") summary.paidAvailableThb += item.availableAmountThb;
    else if (item.creditType === "bonus_credit") summary.bonusAvailableThb += item.availableAmountThb;
    else summary.carriedForwardAvailableThb += item.availableAmountThb;
    return summary;
  }, { paidAvailableThb: 0, bonusAvailableThb: 0, carriedForwardAvailableThb: 0 });
  return { items, availableBalanceThb, buckets };
}

// ../../../../../../private/tmp/mmd-home-wallet-fix/care-back-claim-store.js
var TABLE_DEFAULTS = Object.freeze({
  CLAIMS: "MMD \u2014 Campaign Claims",
  PROMO_CODES: "MMD \u2014 Promo Codes",
  BENEFIT_APPLICATIONS: "MMD \u2014 Campaign Benefit Applications"
});
function resolveApprovedDiscount({ modelLevel, jobFormat, publicModelPercent = null } = {}) {
  const level = normalizeModelLevel(modelLevel);
  const format = normalizeJobFormat(jobFormat);
  if (!level || !format) return null;
  return approvedDiscountFor(level, format, publicModelPercent) || null;
}
function normalizeModelLevel(value) {
  const key = String(value || "").trim().toLowerCase().replace(/[\s_-]+/g, " ");
  if (["public", "public model", "public models"].includes(key)) return "Public Models";
  if (["standard", "standard model", "standard models"].includes(key)) return "Standard Models";
  if (["premium", "premium model", "premium models"].includes(key)) return "Premium";
  if (["em", "ems", "exclusive model", "exclusive models"].includes(key)) return "EMs";
  if (["gw", "gws", "gorgeous world", "gorgeous worlds"].includes(key)) return "GWs";
  return "";
}
function normalizeJobFormat(value) {
  const key = String(value || "").trim().toUpperCase();
  return key === "PN" || key === "VIP" ? key : "";
}
function approvedDiscountFor(modelLevel, jobFormat, publicModelPercent = null) {
  if (modelLevel === "Public Models") {
    const candidate = Number(publicModelPercent);
    return Number.isFinite(candidate) && candidate >= 3 && candidate <= 5 ? candidate : 0;
  }
  if (modelLevel === "Standard Models") return jobFormat === "PN" ? 5 : jobFormat === "VIP" ? 7 : 0;
  if (["Premium", "EMs", "GWs"].includes(modelLevel)) return jobFormat === "PN" ? 5 : jobFormat === "VIP" ? 10 : 0;
  return 0;
}

// ../../../../../../private/tmp/mmd-home-wallet-fix/qa-coupon-presentation.js
var SESSION_COOKIE = "__Host-mmd_liff_session";
var LINE_ID_RE = /^U[0-9a-f]{32}$/i;
function normalizeRecovery(auth, promo) {
  const fields = auth.fields || {};
  const promoFields = promo.fields || {};
  const status = clean2(promoFields.status).toLowerCase();
  const activatedAt = safeTimestamp(promoFields.activated_at || fields.activated_at);
  const expiresAt = safeTimestamp(promoFields.expires_at || fields.expires_at);
  const usedCount = Math.max(0, Number(promoFields.used_count || 0) || 0);
  const now = Date.now();
  const expiredByClock = Boolean(expiresAt && Date.parse(expiresAt) <= now);
  const customerState = usedCount >= 1 || status === "used" ? "used" : status === "expired" || expiredByClock ? "expired" : ["revoked", "invalid"].includes(status) ? status : status === "active" ? "ready" : "unavailable";
  const approved = Number(promoFields.approved_discount_percent);
  return {
    recovery_record_id: auth.id,
    recovery_id: clean2(fields.recovery_id),
    line_user_id: clean2(fields.line_user_id),
    display_name: clean2(fields.display_name),
    evidence_kind: clean2(fields.evidence_kind),
    evidence_at: safeTimestamp(fields.approved_at),
    wish_text: clean2(fields.wish_text).slice(0, 600) || null,
    wish_equivalent_completed: fields.wish_equivalent_completed === true,
    code: clean2(promoFields.code || fields.coupon_code),
    code_status: status,
    customer_state: customerState,
    activated_at: activatedAt,
    expires_at: expiresAt,
    approved_discount_percent: Number.isFinite(approved) && approved > 0 && approved <= 10 ? approved : null,
    promo_record_id: promo.id,
    authorization_fields: fields
  };
}
function customerWallet(recovery) {
  return {
    status: recovery.customer_state,
    code: recovery.code,
    approved_discount_percent: recovery.approved_discount_percent,
    discount_percent: recovery.approved_discount_percent || 0,
    activated_at: recovery.activated_at,
    expires_at: recovery.expires_at,
    single_use: true,
    recovery: true
  };
}
async function readSignedLineSession(request, env) {
  const token = cookieValue(request, SESSION_COOKIE);
  const secret = clean2(env.LIFF_SESSION_SECRET);
  if (!token || secret.length < 32 || !env.LIFF_IDENTITY_KV?.get) return null;
  try {
    const hash = await hmacHex(secret, `session:${token}`);
    const session = await env.LIFF_IDENTITY_KV.get(`liff:session:${hash}`, "json");
    if (!session || Number(session.expires_at || 0) <= Date.now()) return null;
    const lineUserId = clean2(session.line_user_id);
    return LINE_ID_RE.test(lineUserId) ? { lineUserId } : null;
  } catch {
    return null;
  }
}
async function hmacHex(secret, value) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(value)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function cookieValue(request, name) {
  for (const part of String(request.headers.get("cookie") || "").split(";")) {
    const index = part.indexOf("=");
    if (index >= 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}
function safeTimestamp(value) {
  const text = clean2(value);
  return text && Number.isFinite(Date.parse(text)) ? new Date(text).toISOString() : null;
}
function clean2(value) {
  return String(value ?? "").trim();
}
var CARE_BACK_PHASE1_RECOVERY_INTERNALS = Object.freeze({
  normalizeRecovery,
  customerWallet,
  readSignedLineSession
});

// outputs/my-mmd-codexmin-candidate/app-review/home-qa/wallets/hosted/read-wallets.mjs
import {credits3534} from './qa-pr3534.mjs';
var qaBase = "appTHAbI1W34FPxUg";
var creditPath = "/api/member/app/credits";
var couponPath = "/member/api/liff/care-back/wallet";
var isWalletRoute = (path) => path === creditPath || path === couponPath;
// One delayed, read-only fallback for the *first* isolated Premium QA page.
// First HTTP response wins, including 403/429. Never retry a rejected response.
// Parent timeout also cancels the loser. No bearer, owner or URL in metrics.
async function firstCreditPage(url, init) {
  const started = Date.now();
  const controllers = [new AbortController(), new AbortController()];
  const cancel = () => controllers.forEach(c => c.abort());
  init.signal.throwIfAborted();
  init.signal.addEventListener('abort', cancel, {once:true});
  let timer, alternate = false, winner = -1;
  const attempt = async i => ({i, res:await fetch(url,{...init,signal:controllers[i].signal})});
  try {
    const first = attempt(0);
    const slow = new Promise(resolve => {
      timer = setTimeout(() => {
        if (init.signal.aborted) return;
        alternate = true;
        resolve(attempt(1));
      },750);
    });
    const {i,res} = await Promise.race([first,slow]);
    winner = i;
    controllers[1-i].abort();
    if (!res.ok) throw Error('QA wallet unavailable');
    const page = await res.json();
    init.signal.throwIfAborted();
    return page;
  } finally {
    clearTimeout(timer);
    init.signal.removeEventListener('abort',cancel);
    cancel();
    console.info('QA_WALLET_MS_V1',{elapsed:Date.now()-started, alternate, winner});
  }
}

async function readQaWallet(path, subject, env, signal, premiumChat = false) {
  if (!isWalletRoute(path) || env.QA_ENABLED !== "true" || env.AIRTABLE_BASE_ID && env.AIRTABLE_BASE_ID !== qaBase || !env.AIRTABLE_API_KEY || !/^U[a-f0-9]{32}$/i.test(subject) || !/^U[a-f0-9]{32}$/i.test(env.QA_LINE_SUBJECT))
    throw Error("QA wallet source unavailable");
  const owner = subject === env.QA_LINE_SUBJECT ? "qa-home-primary-v1" : await otherAccountKey(subject);
  const credits = path === creditPath;
  const table = credits ? "tbliqYa0SnUQLUtb1" : "tblNIDs54JCsjwJ8j";
  const url = new URL("https://api.airtable.com/v0/" + qaBase + "/" + table);
  url.searchParams.set("filterByFormula", "{qa_wallet_owner}='" + owner + "'");
  const records = [];
  const offsets = /* @__PURE__ */ new Set();
  while (true) {
    const init = {
      headers: { authorization: "Bearer " + env.AIRTABLE_API_KEY },
      redirect: "manual",
      signal: signal ?? AbortSignal.timeout(8e3)
    };
    let page;
    if (premiumChat && credits && subject !== env.QA_LINE_SUBJECT && offsets.size === 0) {
      page = await firstCreditPage(url, init);
    } else {
      const result = await fetch(url,init);
      if (!result.ok) throw Error("QA wallet source unavailable");
      page = await result.json();
    }
    if (!Array.isArray(page.records) || page.records.some((r) => r.fields?.qa_wallet_owner !== owner)) throw Error("QA wallet owner unresolved");
    records.push(...page.records);
    if (!page.offset) break;
    if (typeof page.offset !== "string" || offsets.has(page.offset)) throw Error("Invalid QA page");
    offsets.add(page.offset);
    url.searchParams.set("offset", page.offset);
  }
  if (credits) {
    const credit = credits3534(records);
    return { state: "resolved", verificationState: "verified_only", balance: { currency: "THB", available: credit.availableBalanceThb, ...credit.buckets }, items: credit.items };
  }
  if (!records.length) return { ok: true, wallet: { status: "wish_required", code: "", discount_percent: 0, single_use: true } };
  if (records.length !== 1) throw Error("Ambiguous QA coupon");
  const record = records[0], f = record.fields;
  if (f.campaign_code !== "6-years-care-back" || !/^[A-HJ-NP-Z2-9]{6}$/.test(f.code) || !["active", "expired", "used", "revoked", "invalid"].includes(f.status) || !Number.isFinite(Date.parse(f.expires_at)) || !Number.isSafeInteger(f.used_count) || f.used_count < 0 || !Number.isFinite(f.approved_discount_percent) || f.approved_discount_percent <= 0 || f.approved_discount_percent !== resolveApprovedDiscount({ modelLevel: f.model_level, jobFormat: f.job_format, publicModelPercent: f.approved_discount_percent }))
    throw Error("QA coupon unavailable");
  const wallet = customerWallet(normalizeRecovery({ fields: {} }, record));
  delete wallet.recovery;
  return { ok: true, wallet };
}
async function otherAccountKey(subject) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("qa-home-wallet-v1:" + subject));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
export {
  isWalletRoute,
  readQaWallet
};
