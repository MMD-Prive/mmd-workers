const AIRTABLE_API = "https://api.airtable.com/v0";
const DEFAULT_BASE_ID = "appsV1ILPRfIjkaYg";
const CLIENTS_TABLE = "tblVv58TCbwh5j1fS";
const CLIENT_CREDITS_TABLE = "tblKvhl2zZm9yYBmT";
const SESSION_COOKIE = "__Host-mmd_liff_session";
const ROUTE = "/api/member/app/credits";
const ACTIVE_STATUSES = new Set(["available", "partially_used"]);
const VERIFIED_CREDIT_STATUS = "verified";
const VERIFIED_CREDIT_SOURCE = "payment_authority";
const CAMPAIGN_CREDIT_SOURCE = "campaign_worker";
const DOUBLE_MOMENT_CAMPAIGN = "promo_double_moment_sep2026";
const DOUBLE_MOMENT_PAID_AMOUNT = 20000;
const DOUBLE_MOMENT_BONUS_AMOUNT = 3500;
const DOUBLE_MOMENT_MINIMUM_SERVICE = 20000;
const MONEY_TOLERANCE = 0.001;

function clean(value, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}
function normalized(value) {
  return clean(value, 80).toLowerCase().replace(/[\s-]+/g, "_");
}
function asNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
function response(payload, status = 200) {
  return Response.json(payload, { status, headers: { "cache-control": "no-store", "x-mmd-member-app-api": "v1" } });
}
function cookieValue(request, name) {
  const raw = String(request.headers.get("cookie") || "");
  for (const part of raw.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}
async function hmacHex(secret, value) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function readVerifiedSession(request, env = {}) {
  const token = cookieValue(request, SESSION_COOKIE);
  const secret = clean(env.LIFF_SESSION_SECRET, 1000);
  const store = env.LIFF_IDENTITY_KV;
  if (!token || secret.length < 32 || !store?.get) return null;
  try {
    const hash = await hmacHex(secret, `session:${token}`);
    const session = await store.get(`liff:session:${hash}`, "json");
    if (!session || Number(session.expires_at || 0) <= Date.now()) return null;
    const lineUserId = clean(session.line_user_id, 160);
    if (!/^U[a-f0-9]{32}$/i.test(lineUserId)) return null;
    return { lineUserId, memberId: clean(session.member_id, 160) };
  } catch {
    return null;
  }
}
function formulaString(value) {
  return `'${String(value || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}
async function fetchAirtablePage(env, tableId, query = {}, signal) {
  const token = clean(env.AIRTABLE_API_KEY || env.AIRTABLE_TOKEN, 1000);
  const baseId = clean(env.AIRTABLE_BASE_ID, 40) || DEFAULT_BASE_ID;
  if (!token || !baseId) throw new Error("AIRTABLE_CONFIG_MISSING");
  const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(baseId)}/${encodeURIComponent(tableId)}`);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  const timeoutMs = Math.max(1500, Math.min(12000, Number(env.AIRTABLE_REQUEST_TIMEOUT_MS || 10000)));
  const controller = new AbortController();
  const timer = signal ? undefined : setTimeout(() => controller.abort(), timeoutMs);
  try {
    const init = { headers: { authorization: `Bearer ${token}`, accept: "application/json" }, signal: signal || controller.signal };
    const result = env.AIRTABLE_HTTP?.fetch
      ? await env.AIRTABLE_HTTP.fetch(new Request(url, init)) : await fetch(url.toString(), init);
    const payload = await result.json().catch(() => null);
    if (!result.ok || !payload || !Array.isArray(payload.records)) throw new Error(`AIRTABLE_${result.status}`);
    return payload;
  } finally {
    clearTimeout(timer);
  }
}
async function listAirtable(env, tableId, query = {}, signal) {
  const records = [];
  let offset = "";
  do {
    if (signal?.aborted) throw new Error("WALLET_TIMEOUT");
    const payload = await fetchAirtablePage(env, tableId, { ...query, ...(offset ? { offset } : {}) }, signal);
    records.push(...payload.records);
    offset = clean(payload.offset, 300);
  } while (offset);
  return records;
}
async function resolveCanonicalClient(env, lineUserId) {
  const records = await listAirtable(env, CLIENTS_TABLE, { pageSize: 3, filterByFormula: `{line_user_id}=${formulaString(lineUserId)}` });
  if (records.length !== 1) return { state: records.length === 0 ? "unresolved" : "ambiguous", clientId: null };
  if (clean(records[0]?.fields?.line_user_id) !== lineUserId) return { state: "unresolved", clientId: null };
  const clientId = clean(records[0]?.id, 40);
  return /^rec[A-Za-z0-9]{14}$/.test(clientId) ? { state: "resolved", clientId } : { state: "unresolved", clientId: null };
}
function creditFields(record) {
  return record?.fields && typeof record.fields === "object" ? record.fields : {};
}
export function isVerifiedClientCreditRecord(record) {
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
  const amountsValid = originalAmount > 0
    && availableAmount <= originalAmount + MONEY_TOLERANCE
    && appliedAmount <= originalAmount + MONEY_TOLERANCE
    && reservedAmount <= originalAmount + MONEY_TOLERANCE
    && availableAmount + appliedAmount + reservedAmount <= originalAmount + MONEY_TOLERANCE;

  if (verificationStatus !== VERIFIED_CREDIT_STATUS || !amountsValid) return false;

  if (creditAuthority === 'double_moment_coordinator' || ['v2','v3'].includes(policyVersion)) {
    if(['Original Amount THB','Available Amount THB','Applied Amount THB','Reserved Amount THB','Verified Amount THB','Backing Payment Amount THB','Minimum Service Amount THB','Bonus Sequence'].some(key=>typeof fields[key]!=='number'||!Number.isFinite(fields[key])||fields[key]<0))return false;
    const expected=creditType==='paid_credit'?10000:creditType==='bonus_credit'?3500:0;
    return ['v2','v3'].includes(policyVersion) && creditAuthority==='double_moment_coordinator'
      && verificationSource===VERIFIED_CREDIT_SOURCE && campaignId===DOUBLE_MOMENT_CAMPAIGN
      && campaignClaimId.length>0 && [1,2].includes(bonusSequence) && originalAmount===expected && expected>0
      && backingPaymentAmount===DOUBLE_MOMENT_PAID_AMOUNT && minimumServiceAmount===DOUBLE_MOMENT_MINIMUM_SERVICE
      && (creditType!=='paid_credit'||verifiedAmount===expected)
      && Number.isFinite(Date.parse(fields['Issued At'])) && Number.isFinite(Date.parse(fields['Expires At']))
      && availableAmount+appliedAmount+reservedAmount===expected;
  }

  if (creditType === "bonus_credit") {
    return creditAuthority === CAMPAIGN_CREDIT_SOURCE
      && verificationSource === VERIFIED_CREDIT_SOURCE
      && campaignId === DOUBLE_MOMENT_CAMPAIGN
      && campaignClaimId.length > 0
      && policyVersion === "v1"
      && originalAmount === DOUBLE_MOMENT_BONUS_AMOUNT
      && backingPaymentAmount + MONEY_TOLERANCE >= DOUBLE_MOMENT_PAID_AMOUNT
      && [1, 2].includes(bonusSequence)
      && minimumServiceAmount === DOUBLE_MOMENT_MINIMUM_SERVICE;
  }

  return creditAuthority === VERIFIED_CREDIT_SOURCE
    && verificationSource === VERIFIED_CREDIT_SOURCE
    && verifiedAmount + MONEY_TOLERANCE >= originalAmount;
}
function safeCredit(record, now) {
  const fields = creditFields(record);
  let status = normalized(fields.Status) || "unknown";
  const expiryValue = clean(fields["Expires At"], 80);
  const expiryMs = expiryValue ? Date.parse(expiryValue) : null;
  const hasInvalidExpiry = !!expiryValue && !Number.isFinite(expiryMs);
  if (ACTIVE_STATUSES.has(status)) {
    if (hasInvalidExpiry) status = "unknown";
    else if (expiryMs !== null && (fields['Policy Version']==='v3'?now>=expiryMs:now>expiryMs)) status = "expired";
  }
  const creditType = normalized(fields["Credit Type"]) || null;
  // A historical carry-forward record can be legitimate without carrying the
  // modern cancellation deadline. Do not infer a cancellation-specific notice
  // until the live record provides one valid, customer-safe expiry.
  const isCancellationCarry = Number.isFinite(expiryMs)
    && creditType === "carried_forward_deposit"
    && ["client_cancel_no_penalty", "client_cancel_gt_48h"].includes(normalized(fields.Reason));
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
    campaignClaimId: clean(fields['Campaign Claim ID'],160) || null,
    policyVersion: clean(fields['Policy Version'],80) || null,
    bonusSequence: asNumber(fields["Bonus Sequence"]),
    minimumServiceAmountThb: Math.max(0, asNumber(fields["Minimum Service Amount THB"]) || 0),
    issuedAt: clean(fields["Issued At"], 80) || clean(fields["Created At"], 80) || null,
    expiresAt: clean(fields["Expires At"], 80) || null,
    refundable: fields.Refundable === true,
    note: clean(fields["Customer Display Note"], 500) || null,
    customerDisplayNote: clean(fields["Customer Display Note"], 500) || null,
    createdAt: clean(fields["Created At"], 80) || null,
  };
}
export function verifiedCreditsFromRecords(records = [], now = Date.now()) {
  const sets=new Map();
  for(const row of records){
    const f=creditFields(row);
    if(!['v2','v3'].includes(f['Policy Version'])&&f['Credit Authority']!=='double_moment_coordinator')continue;
    if(!isVerifiedClientCreditRecord(row))throw Error('DOUBLE_MOMENT_CREDIT_UNCONFIRMED');
    const group=sets.get(f['Campaign Claim ID'])||[];group.push(row);sets.set(f['Campaign Claim ID'],group);
  }
  for(const [claim,rows] of sets){
    const expected=new Set(['paid:1','paid:2','bonus:1','bonus:2'].map(s=>claim+':'+s));
    if(rows.length!==4||rows.some(r=>!expected.delete(r.fields.credit_id))||expected.size||new Set(rows.map(r=>r.fields['Expires At'])).size!==1||new Set(rows.map(r=>r.fields['Issued At'])).size!==1||new Set(rows.map(r=>r.fields['Policy Version'])).size!==1)throw Error('DOUBLE_MOMENT_CREDIT_UNCONFIRMED');
  }
  const items = records
    .filter(isVerifiedClientCreditRecord)
    .map((record) => safeCredit(record, now))
    .filter((item) => ["available", "partially_used", "used", "refunded", "expired", "unknown"].includes(item.status))
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  const availableBalanceThb = items
    .filter((item) => item.verified === true && ACTIVE_STATUSES.has(item.status))
    .reduce((sum, item) => sum + item.availableAmountThb, 0);
  const buckets = items
    .filter((item) => item.verified === true && ACTIVE_STATUSES.has(item.status))
    .reduce((summary, item) => {
      if (item.creditType === "paid_credit") summary.paidAvailableThb += item.availableAmountThb;
      else if (item.creditType === "bonus_credit") summary.bonusAvailableThb += item.availableAmountThb;
      else summary.carriedForwardAvailableThb += item.availableAmountThb;
      return summary;
    }, { paidAvailableThb: 0, bonusAvailableThb: 0, carriedForwardAvailableThb: 0 });
  return { items, availableBalanceThb, buckets };
}
async function readCredits(env, clientId, { memberId, signal } = {}) {
  const records = await listAirtable(env, CLIENT_CREDITS_TABLE, { pageSize: 100, filterByFormula: `{client_record_id}=${formulaString(clientId)}` }, signal);
  const seen = new Set();
  for (const {id, fields:f} of records) {
    const key = clean(f.credit_id) || id;
    if (!id || !key || seen.has(key) || !Array.isArray(f.Client) || f.Client.length !== 1 || f.Client[0] !== clientId
        || (f.client_record_id && clean(f.client_record_id) !== clientId)
        || (memberId && f.member_id && (typeof f.member_id !== "string" || clean(f.member_id) !== memberId))
        || !Number.isFinite(f["Available Amount THB"]) || f["Available Amount THB"] < 0) throw Error("CREDIT_REVIEW");
    seen.add(key);
  }
  const credits = verifiedCreditsFromRecords(records);
  if (credits.items.length !== records.length || credits.items.some(item => item.status === "unknown")) throw Error("CREDIT_REVIEW");
  return credits;
}

// One deadline for all pages. Only the balance may cross the service boundary.
export async function readVerifiedWalletBalance(env, clientId, memberId) {
  const unavailable = {status: "unavailable"};
  if (!env.AIRTABLE_BASE_ID || !memberId || !/^rec[A-Za-z0-9]{14}$/.test(clientId)) return unavailable;
  const controller = new AbortController();
  let timer;
  try {
    const deadline = new Promise(resolve => {
      timer = setTimeout(() => { controller.abort(); resolve(null); }, 1500);
    });
    const result = await Promise.race([readCredits(env, clientId, {memberId, signal:controller.signal}), deadline]);
    const thb = result?.availableBalanceThb;
    if (!Number.isFinite(thb) || thb < 0 || !Number.isSafeInteger(Math.round(thb * 100))) return unavailable;
    return {status: "verified", authority: "verified_client_credits_v1", available_thb: Math.round(thb * 100) / 100};
  } catch {
    return unavailable;
  } finally {
    clearTimeout(timer);
  }
}
export function isMemberClientCreditsRequest(request) {
  try {
    const path = new URL(request.url).pathname;
    return path === ROUTE || path === `${ROUTE}/`;
  } catch {
    return false;
  }
}
export async function handleMemberClientCredits(request, env = {}) {
  if (request.method !== "GET") return response({ ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "GET required." } }, 405);
  const session = await readVerifiedSession(request, env);
  if (!session) return response({ ok: false, error: { code: "MEMBER_SESSION_REQUIRED", message: "Verified member session required." } }, 401);
  try {
    const client = await resolveCanonicalClient(env, session.lineUserId);
    if (client.state !== "resolved") {
      return response({ state: "checking", balance: null, items: [], error: { code: client.state === "ambiguous" ? "CLIENT_IDENTITY_AMBIGUOUS" : "CLIENT_IDENTITY_UNRESOLVED" } }, 503);
    }
    const credits = await readCredits(env, client.clientId, {memberId: session.memberId});
    return response({
      state: "resolved",
      verificationState: "verified_only",
      balance: { currency: "THB", available: credits.availableBalanceThb, ...credits.buckets },
      items: credits.items,
    });
  } catch {
    return response({ state: "checking", balance: null, items: [], error: { code: "CLIENT_CREDIT_READ_UNAVAILABLE" } }, 503);
  }
}
