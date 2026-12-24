import { currentPrivateMembershipPromotion, isProtectedPrivateMembership, PROMO_HONORED_BEFORE } from "../../shared/membership-promotion-policy.mjs";
import { changePrice, changePromotions, changeSpend, currentPrice, currentSpend, parsePromotions, promotionState, readPromotions, writePromotions, PromotionError } from "../../shared/membership-promotions.mjs";
import { ownerRenewalSessionId, withOwnerApproval } from "../../shared/owner-renewal-approval.mjs";
import { isOwnerActor } from "./owner-my-mmd-recovery-diagnostic.js";

// Pricing & Promotion page. The page and its data share one path because only existing
// Worker routes are used. The signup screen reads Standard and Premium prices from the packages
// table, so a new price is first saved here, where approval accepts it, and then put there.
export const PROMOTIONS_PATH = "/internal/admin/work/promotions";
const PACKAGES = "tblg2z8dENx75yHka", MIRRORED = ["standard", "premium"], PRICE_FIELD = { signup: "price", renewal: "renew_price" };
const MEMBERS = "tblgWc5VRon5o8Mhk", ENTITLEMENTS = "tblNImdF9PKAxhXGi", RENEWAL_SESSIONS = "tblXjQFwo0A2cHseh", PROOFS = "tblfJfM4Sqag9zrLi";
const BLOCKED = new Set(["blocked", "suspended", "revoked"]), state = value => String(value || "").trim().toLowerCase();
export const PRICES = Object.freeze([
  { package_code: "mmd_member", label: "MMD Member", audiences: ["signup", "renewal", "renewal_special"], term: "1 ปี" },
  { package_code: "standard", label: "Standard", audiences: ["signup", "renewal"], term: "1 ปี" },
  { package_code: "premium", label: "Premium", audiences: ["signup", "renewal"], term: "สมัครใหม่ 2 ปี · ต่ออายุ 1 ปี" },
  { package_code: "elite", label: "Elite", audiences: ["signup", "renewal", "renewal_special"], term: "2 ปี" },
  { package_code: "red_card", label: "Red Card", audiences: ["signup", "renewal", "renewal_special"], term: "365 วัน" },
]);

const json = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store, private", "x-content-type-options": "nosniff" } });

// What a customer who pays at this moment gets, from the same rule approval uses.
function appliesNow(items, now) {
  const paid_at = new Date(now).toISOString(), soon = new Date(now + 10 * 86400000).toISOString();
  return ["signup", "renewal"].flatMap(action => ["standard", "premium"].map(package_code => {
    const renewal = action === "renewal";
    const base = { package_code, paid_at, action, existing_member: renewal, prior_expire_at: renewal ? soon : "" };
    const promotion = currentPrivateMembershipPromotion({ ...base, promotions: items });
    const scheduled = items.find(item => item.audience === action && item.package_code === package_code && promotionState(item, now) === "active");
    const until = scheduled?.ends_at || (promotion ? PROMO_HONORED_BEFORE : null);
    return { audience: action, package_code, source: scheduled ? "scheduled" : promotion ? "built_in" : "none", name: scheduled?.name || null,
      days: promotion?.bonus_days || 0, months: promotion?.bonus_months || 0, years: promotion?.bonus_years || 0, until };
  }));
}

async function packagesRequest(env, path, init = {}) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) throw new PromotionError("packages_unavailable", 503);
  const url = `https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(env.AIRTABLE_TABLE_PACKAGES || PACKAGES)}${path}`;
  const call = new Request(url, { ...init, headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}`, "content-type": "application/json" }, signal: AbortSignal.timeout(8000) });
  const response = await (env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch(call) : fetch(call)).catch(() => null);
  if (!response?.ok) throw new PromotionError("packages_unavailable", 503);
  return response.json();
}
async function packageRow(env, code) {
  const { records } = await packagesRequest(env, "?maxRecords=2&filterByFormula=" + encodeURIComponent(`{code}="${code}"`));
  if (records?.length !== 1 || records[0].fields?.code !== code) throw new PromotionError("package_row_unclear", 409);
  return records[0];
}
async function putPackagePrice(env, { audience, package_code }, amount) {
  const field = PRICE_FIELD[audience], row = await packageRow(env, package_code);
  if (row.fields[field] === amount) return;
  await packagesRequest(env, "/" + row.id, { method: "PATCH", body: JSON.stringify({ fields: { [field]: amount } }) });
  if ((await packageRow(env, package_code)).fields[field] !== amount) throw new PromotionError("package_price_not_saved", 503);
}
// Prices as customers get them. "pending" marks a price that is saved here but not on the signup screen.
async function pricesNow(env, doc) {
  const shown = Object.fromEntries(await Promise.all(MIRRORED.map(async code => [code, await packageRow(env, code).then(row => row.fields.price, () => null)])));
  return PRICES.map(({ audiences, ...row }) => {
    const now = audience => audiences.includes(audience) ? currentPrice(doc.prices, audience, row.package_code) : null;
    const signup = now("signup");
    return { ...row, editable: audiences, signup_thb: signup, renewal_thb: now("renewal"), renewal_special_thb: now("renewal_special"),
      min_spend_thb: currentSpend(doc.spend_rules, row.package_code),
      pending: MIRRORED.includes(row.package_code) && shown[row.package_code] !== signup, shown_thb: shown[row.package_code] ?? null };
  });
}

// Renewal approval for one member, issued by the owner after reviewing the account. Only a
// member whose last entitlement expired more than 90 days ago can be issued a link here.
async function tableRequest(env, table, path = "", init = {}) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) throw new PromotionError("renewal_member_unavailable", 503);
  const url = `https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}${path}`;
  const call = new Request(url, { ...init, headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}`, "content-type": "application/json" }, signal: AbortSignal.timeout(8000) });
  const response = await (env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch(call) : fetch(call)).catch(() => null);
  if (!response?.ok) throw new PromotionError("renewal_member_unavailable", 503);
  return response.json();
}

function validCheckoutLink(value) {
  try {
    const url = new URL(String(value || ""));
    const keys = [...url.searchParams.keys()];
    return url.protocol === "https:" && url.hostname === "mmdbkk.com" && !url.port && !url.username && !url.password
      && ["/sigil/pay", "/pay/checkout"].includes(url.pathname) && keys.length === 1 && keys[0] === "t" && Boolean(url.searchParams.get("t"));
  } catch { return false; }
}

async function resolveOwnerRenewalMember(env, identifier, packageCode, now) {
  const value = String(identifier || "").trim();
  const isLine = /^U[0-9a-f]{32}$/i.test(value), isMember = /^[A-Za-z0-9_-]{1,128}$/.test(value);
  if (!isLine && !isMember) throw new PromotionError("member_lookup_invalid", 400);
  const formula = isLine ? `{line_id}="${value}"` : `{member_id}="${value}"`;
  const found = await tableRequest(env, env.AIRTABLE_TABLE_MEMBERS_ID || MEMBERS, "?maxRecords=2&filterByFormula=" + encodeURIComponent(formula));
  const records = Array.isArray(found?.records) ? found.records : [];
  if (records.length !== 1 || !records[0]?.fields) throw new PromotionError(records.length > 1 ? "member_lookup_ambiguous" : "member_not_found", records.length > 1 ? 409 : 404);
  const f = records[0].fields;
  if (isProtectedPrivateMembership(f["Membership Tier"] || f.tier)) throw new PromotionError("protected_member_review_only", 409);
  if (BLOCKED.has(state(f["Membership Status"] || f.membership_status))) throw new PromotionError("member_blocked", 409);
  const memberId = String(f.member_id || "").trim(), lineUserId = String(f.line_id || f.line_user_id || "").trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(memberId) || !/^U[0-9a-f]{32}$/i.test(lineUserId)) throw new PromotionError("member_identity_incomplete", 409);
  // Approval stops when one LINE account has two member rows, so find that out before selling.
  const sameLine = await tableRequest(env, env.AIRTABLE_TABLE_MEMBERS_ID || MEMBERS, "?maxRecords=2&filterByFormula=" + encodeURIComponent(`{line_id}="${lineUserId}"`));
  if ((sameLine?.records || []).length > 1) throw new PromotionError("member_lookup_ambiguous", 409);
  const ent = await tableRequest(env, env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS_ID || ENTITLEMENTS,
    "?maxRecords=100&filterByFormula=" + encodeURIComponent(`OR({member_id}="${memberId}",{line_user_id}="${lineUserId}")`));
  const rows = Array.isArray(ent?.records) ? ent.records : [];
  // Approval refuses these rows after the money is recorded, so no link may be sold for them.
  if (rows.some(({ fields: e = {} }) => [e.member_lifecycle_status, e.member_status, e.access_status].some(value => BLOCKED.has(state(value))))) throw new PromotionError("member_blocked", 409);
  if (rows.some(({ fields: e = {} }) => [e.entitlement_level, e.package_code, e.capability].some(isProtectedPrivateMembership))) throw new PromotionError("protected_member_review_only", 409);
  const latest = rows.map(row => ({ at: Date.parse(String(row.fields?.expire_at || row.fields?.["Expiry Date"] || "")), code: String(row.fields?.package_code || "").trim().toLowerCase() }))
    .filter(item => Number.isFinite(item.at)).sort((a, b) => b.at - a.at)[0];
  if (!latest) throw new PromotionError("membership_history_not_found", 409);
  if (latest.at > now - 90 * 86400000) throw new PromotionError("membership_not_expired_over_90_days", 409);
  if (!["standard", "premium"].includes(latest.code)) throw new PromotionError("member_package_not_supported", 409);
  if (latest.code !== packageCode) throw new PromotionError("member_package_mismatch", 409);
  return { member_id: memberId, line_user_id: lineUserId };
}

async function issueOwnerRenewal(env, doc, etag, bucket, command, actor, now) {
  const packageCode = String(command.package_code || "").trim().toLowerCase();
  if (!["standard", "premium"].includes(packageCode)) throw new PromotionError("package_invalid", 400);
  const amount = Number(command.amount_thb);
  if (!Number.isSafeInteger(amount) || amount < 100 || amount > 50000) throw new PromotionError("price_invalid", 400);
  const member = await resolveOwnerRenewalMember(env, command.member, packageCode, now);
  const approvals = doc.renewal_approvals || [];
  // The same member, package and price reuses its live link instead of making a second payment,
  // until the payment link is near its own 30-day expiry.
  const existing = approvals.find(row => !row.superseded_at && row.member_id === member.member_id && row.package_code === packageCode
    && row.amount_thb === amount && row.customer_payment_url && now - Date.parse(row.issued_at) < 25 * 86400000);
  if (existing) return doc;
  const id = "ra_" + crypto.randomUUID().replace(/-/g, "").slice(0, 12), sessionId = ownerRenewalSessionId(id);
  const issued_at = new Date(now).toISOString();
  const approval = { id, member_id: member.member_id, line_user_id: member.line_user_id, package_code: packageCode,
    amount_thb: amount, session_id: sessionId, issued_at, issued_by: String(actor.id).slice(0, 120) };
  const previous = approvals.filter(row => !row.superseded_at && row.member_id === member.member_id && row.package_code === packageCode);
  // Replacing a link the member already paid on would leave that slip with no way to be approved.
  for (const { payment_ref } of previous.filter(row => row.payment_ref)) {
    const proofs = await tableRequest(env, env.AIRTABLE_TABLE_PAYMENT_PROOFS_ID || PROOFS, "?maxRecords=10&filterByFormula=" + encodeURIComponent(`{payment_ref}="${payment_ref}"`));
    if ((proofs?.records || []).some(row => state(row.fields?.status) !== "rejected")) throw new PromotionError("renewal_slip_waiting", 409);
  }
  const table = env.AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS_ID || env.AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS || RENEWAL_SESSIONS;
  const cancel = async recordId => { if (recordId) await tableRequest(env, table, "/" + encodeURIComponent(recordId), { method: "PATCH", body: JSON.stringify({ fields: { renewal_flow_status: "cancelled" } }) }).catch(() => {}); };
  const created = await tableRequest(env, table, "", { method: "POST", body: JSON.stringify({ records: [{ fields: {
    renewal_session_id: sessionId, payment_intent_session_id: sessionId, line_user_id: member.line_user_id,
    liff_intent: "renew", source_channel: "line_liff", requested_package: packageCode, renewal_amount_thb: amount,
  } }], typecast: false }) });
  const sessionRecordId = created?.records?.[0]?.id || "";
  if (!sessionRecordId) throw new PromotionError("renewal_session_create_failed", 503);
  try {
    if (typeof env.PAYMENTS_WORKER?.fetch !== "function") throw new PromotionError("renewal_payment_unavailable", 503);
    const response = await env.PAYMENTS_WORKER.fetch(new Request("https://payments.internal/v1/pay/verify", { method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "x-mmd-source": "admin-worker" },
      body: JSON.stringify({ session_id: sessionId, payment_stage: "membership", amount, package_code: packageCode,
        notes: `source=owner_renewal_link;approval=${id};official_verify_required=true` }) }));
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.ok !== true || !payload.payment_ref || !validCheckoutLink(payload.customer_payment_url)) {
      throw new PromotionError("renewal_payment_link_failed", 503);
    }
    approval.payment_ref = String(payload.payment_ref).slice(0, 220);
    approval.customer_payment_url = payload.customer_payment_url;
    approval.session_record_id = sessionRecordId;
    const saved0 = withOwnerApproval(doc, approval);
    const log = [...saved0.log, { at: issued_at, actor: String(actor.id).slice(0, 120), action: "issue_renewal",
      renewal: { id, member_id: member.member_id, package_code: packageCode, amount_thb: amount } }].slice(-300);
    const saved = parsePromotions(JSON.stringify({ ...saved0, revision: doc.revision + 1, log }));
    await writePromotions(bucket, saved, etag);
    for (const old of previous) await cancel(old.session_record_id);
    return saved;
  } catch (error) { await cancel(sessionRecordId); throw error; }
}

function view(doc, now, canEdit, prices) {
  return { ok: true, can_edit: canEdit, revision: doc.revision, prices, now: appliesNow(doc.items, now),
    items: doc.items.map(item => ({ ...item, state: promotionState(item, now) })).sort((a, b) => b.starts_at.localeCompare(a.starts_at)),
    renewal_approvals: canEdit ? (doc.renewal_approvals || []).map(row => ({ id: row.id, member_id: row.member_id,
      package_code: row.package_code, amount_thb: row.amount_thb, issued_at: row.issued_at, issued_by: row.issued_by,
      active: !row.superseded_at, link: row.superseded_at ? "" : row.customer_payment_url || "" })).reverse() : [],
    log: doc.log.slice(-20).reverse() };
}

export async function handleMembershipPromotionsAdmin(request, env, actor, now = Date.now()) {
  if (!actor?.id || !["owner", "admin"].includes(actor.role)) return json({ ok: false, error: "forbidden" }, 403);
  const url = new URL(request.url), canEdit = isOwnerActor(actor);
  const bucket = env.LINE_SLIP_EVIDENCE;
  if (["GET", "HEAD"].includes(request.method) && !url.searchParams.has("data")) return page(request);
  try {
    if (!bucket?.get || !bucket?.put) throw new PromotionError("promotions_unavailable", 503);
    if (request.method === "GET") {
      const { doc } = await readPromotions(bucket);
      return json(view(doc, now, canEdit, await pricesNow(env, doc)));
    }
    if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
    if (request.headers.get("origin") !== url.origin || !/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) return json({ ok: false, error: "origin_required" }, 403);
    if (!canEdit) return json({ ok: false, error: "owner_required" }, 403);
    const command = await request.json().catch(() => null);
    const { doc, etag } = await readPromotions(bucket);
    // The page sends the revision it showed, so nobody changes a schedule they have not seen.
    if (command?.revision !== doc.revision) throw new PromotionError("promotions_changed_reload", 409);
    if (command.action === "issue_renewal") {
      const saved = await issueOwnerRenewal(env, doc, etag, bucket, command, actor, now);
      return json(view(saved, now, canEdit, await pricesNow(env, saved)));
    }
    if (command.action === "set_price") {
      const { audience, package_code, amount_thb } = command;
      // The same price again finishes a save that did not reach the packages table.
      const again = MIRRORED.includes(package_code) && Object.hasOwn(PRICE_FIELD, audience) && currentPrice(doc.prices, audience, package_code) === amount_thb;
      const saved = again ? doc : changePrice(doc, command, { now, actor: actor.id });
      if (!again) await writePromotions(bucket, saved, etag);
      if (MIRRORED.includes(package_code)) await putPackagePrice(env, command, amount_thb);
      return json(view(saved, now, canEdit, await pricesNow(env, saved)));
    }
    if (command.action === "set_spend") {
      const saved = changeSpend(doc, command, { now, actor: actor.id });
      await writePromotions(bucket, saved, etag);
      return json(view(saved, now, canEdit, await pricesNow(env, saved)));
    }
    const next = changePromotions(doc, command, { now, actor: actor.id, id: "pr_" + crypto.randomUUID().replace(/-/g, "").slice(0, 12) });
    await writePromotions(bucket, next, etag);
    return json(view(next, now, canEdit, await pricesNow(env, next)));
  } catch (error) {
    if (error instanceof PromotionError) return json({ ok: false, error: error.code }, error.status);
    console.error("membership_promotions_admin_failed", error?.name);
    return json({ ok: false, error: "promotions_unavailable" }, 503);
  }
}

function page(request) {
  const nonce = crypto.randomUUID().replace(/-/g, "");
  return new Response(request.method === "HEAD" ? null : HTML.replaceAll("__NONCE__", nonce), { headers: {
    "content-type": "text/html; charset=utf-8", "cache-control": "no-store, private",
    "content-security-policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; font-src https://cdn.prod.website-files.com; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "x-robots-tag": "noindex, nofollow",
  } });
}

const HTML = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><title>ราคาและโปรโมชัน</title>
<style nonce="__NONCE__">
@font-face{font-family:"LINE Seed Sans TH";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd598baf067153fd1cc_LINESeedSansTH_W_Rg.woff2") format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"LINE Seed Sans TH";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd4dc8d84b48cc84959_LINESeedSansTH_W_Bd.woff2") format("woff2");font-weight:700;font-display:swap}
:root{--ink:#252824;--muted:#646a60;--line:#dddfd5;--canvas:#f3f2ed;--dark:#202822;--green:#276648;--red:#9d403a;--gold:#84632e}
*{box-sizing:border-box}body{margin:0;background:var(--canvas);color:var(--ink);font:16px/1.6 "LINE Seed Sans TH","Noto Sans Thai",system-ui,sans-serif}
main{max-width:880px;margin:0 auto;padding:20px 16px 64px}nav{display:flex;gap:18px;flex-wrap:wrap}a{color:var(--gold)}
h1{font-size:28px;line-height:1.3;margin:20px 0 4px}h2{font-size:19px;margin:0 0 4px}p{margin:0}.muted{color:var(--muted);font-size:14px}
section{background:#fff;border:1px solid var(--line);border-radius:14px;padding:18px;margin-top:16px}
.scroll{overflow-x:auto}table{width:100%;border-collapse:collapse;margin-top:10px}th,td{text-align:left;padding:9px 12px 9px 0;border-top:1px solid var(--line);vertical-align:top}th{font-size:13px;color:var(--muted);border-top:0}td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}
form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-top:12px}label{display:grid;gap:4px;font-size:14px;color:var(--muted)}.wide{grid-column:1/-1}
input,select,button{font:inherit;min-height:46px;border-radius:10px;border:1px solid #b9bdb1;background:#fff;color:var(--ink);padding:8px 12px;width:100%;min-width:0}
button{width:auto;cursor:pointer}button.primary{background:var(--dark);border-color:var(--dark);color:#fff;font-weight:700}button.danger{color:var(--red);border-color:var(--red)}button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:3px solid #b98b3e;outline-offset:2px}
.promo{border-top:1px solid var(--line);padding:14px 0}.promo:first-child{border-top:0}.promo strong{display:block}.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;align-items:end}.actions input{width:170px}
.tag{display:inline-block;font-size:13px;border-radius:99px;padding:1px 10px;background:#e9ebe3}.active{background:#dcecdf;color:var(--green)}.scheduled{background:#f5e9d2;color:#6f4d12}
#message{position:sticky;top:8px;z-index:2;background:var(--dark);color:#fff;border-radius:10px;padding:10px 14px;margin-top:14px}#message.bad{background:var(--red)}[hidden]{display:none!important}
@media(max-width:560px){form{grid-template-columns:1fr}}
</style></head><body><main>
<nav><a href="/internal/admin/console">หน้าหลักแอดมิน</a><a href="/internal/admin/payments">รับเงิน</a></nav>
<h1>ราคาและโปรโมชัน</h1><p class="muted">โปรคิดจากวันเวลาที่ลูกค้าโอน ไม่ใช่วันที่อนุมัติ</p>
<div id="message" role="status" hidden></div>
<section><h2>ถ้าลูกค้าโอนตอนนี้ ได้วันเพิ่มเท่าไร</h2><div class="scroll"><table><thead><tr><th>รายการ</th><th>วันเพิ่ม</th><th>ใช้ถึง</th><th>มาจาก</th></tr></thead><tbody id="now"><tr><td colspan="4">กำลังโหลด…</td></tr></tbody></table></div></section>
<section id="create" hidden><h2>ตั้งโปรใหม่</h2><p class="muted">โปรที่ตั้งจะใช้แทนโปรเดิมของรายการนั้นเฉพาะช่วงวันที่เลือก</p>
<form id="form"><label class="wide">ชื่อโปร<input name="name" maxlength="80" required placeholder="เช่น โปรปีใหม่ Standard"></label>
<label>ใช้กับ<select name="audience"><option value="signup">สมัครใหม่</option><option value="renewal">ต่ออายุ</option></select></label>
<label>แพ็กเกจ<select name="package_code"><option value="standard">Standard</option><option value="premium">Premium</option></select></label>
<label>แบบวันเพิ่ม<select name="unit"><option value="days">เพิ่มเป็นวัน</option><option value="months">เพิ่มเป็นเดือน</option><option value="years">เพิ่ม 1 ปี</option><option value="none">ไม่แถม (ปิดโปรเดิม)</option></select></label>
<label id="amount-label">จำนวน<input name="amount" type="number" inputmode="numeric" min="1" max="365" value="30" required></label>
<label>วันแรก (เร็วสุดพรุ่งนี้)<input name="first_day" type="date" required></label><label>วันสุดท้าย (ใช้ได้ถึง 23:59 น.)<input name="last_day" type="date" required></label>
<div class="wide"><button class="primary">บันทึกโปร</button></div></form></section>
<section><h2>โปรที่ตั้งไว้</h2><p class="muted">โปรที่เริ่มแล้วแก้ได้เฉพาะวันสุดท้าย คนที่โอนในช่วงโปรยังได้ตามเดิม</p><div id="items"></div></section>
<section><h2>ราคา</h2><p class="muted">เปลี่ยนแล้วใช้ทันทีในหน้าสมัครและต่ออายุใน LINE ลูกค้าที่เปิดรายการจ่ายไว้แล้วจ่ายราคาเดิมได้</p>
<form id="price-form" hidden><label>รายการ<select name="lane"></select></label><label>ราคาใหม่ (บาท)<input name="amount" type="number" inputmode="numeric" min="100" max="50000" step="1" required></label><div class="wide"><button class="primary">เปลี่ยนราคา</button></div></form><div class="scroll"><table><thead><tr><th>แพ็กเกจ</th><th class="num">สมัครใหม่</th><th class="num">ต่ออายุ</th><th class="num">ต่ออายุราคาพิเศษ</th><th class="num">ใช้บริการครบ</th><th>อายุปกติ</th></tr></thead><tbody id="prices"></tbody></table></div>
<p class="muted">ใช้บริการครบ คือยอดที่ตรวจแล้วใน 365 วันล่าสุด Standard และ Premium ต้องครบยอดนี้จึงได้ราคาต่ออายุ ส่วน MMD Member, Elite และ Red Card ครบแล้วได้ราคาพิเศษ ไม่ครบจ่ายราคาต่ออายุปกติ การต่ออายุ 3 แพ็กเกจหลังมีผลเมื่อเปิดระบบต่ออายุ Public แล้ว</p></section>
<section id="spend" hidden><h2>เกณฑ์ยอดใช้บริการ</h2><p class="muted">เปลี่ยนแล้วใช้ทันทีกับรายการใหม่ รายการที่เปิดไว้แล้วใช้ราคาเดิม</p>
<form id="spend-form"><label>แพ็กเกจ<select name="package_code"></select></label><label>ยอดใช้บริการขั้นต่ำ (บาท)<input name="amount" type="number" inputmode="numeric" min="0" max="1000000" step="1" required></label><div class="wide"><button class="primary">เปลี่ยนเกณฑ์</button></div></form></section>
<section id="renewal" hidden><h2>อนุมัติต่ออายุรายคน (หมดอายุเกิน 90 วัน)</h2><p class="muted">เปอร์ตรวจประวัติแล้วออกลิงก์ชำระให้สมาชิกหนึ่งคน ลิงก์ใช้กับรายการเดียวและราคานี้ใช้ตอนอนุมัติ</p>
<form id="renewal-form"><label>รหัสสมาชิก (member_id) หรือ LINE User ID<input name="member" maxlength="128" required placeholder="mem_... หรือ U..."></label>
<label>แพ็กเกจ<select name="package_code"><option value="standard">Standard</option><option value="premium">Premium</option></select></label>
<label>ราคา (บาท)<input name="amount_thb" type="number" inputmode="numeric" min="100" max="50000" step="1" required></label>
<div class="wide"><button class="primary">ออกลิงก์ชำระ</button></div></form><div id="renewals"></div></section>
<section><h2>ประวัติการแก้</h2><div id="log" class="muted"></div></section>
</main><script nonce="__NONCE__">
(()=>{'use strict';
const $=id=>document.getElementById(id),URL_='${PROMOTIONS_PATH}?data=1',form=$('form'),field=form.elements;let revision=null,busy=false;
const who={signup:'สมัครใหม่',renewal:'ต่ออายุ',renewal_special:'ต่ออายุราคาพิเศษ'},pack={mmd_member:'MMD Member',standard:'Standard',premium:'Premium',elite:'Elite',red_card:'Red Card'},baht=v=>v==null?'—':v.toLocaleString('th-TH'),states={scheduled:'ยังไม่เริ่ม',active:'ใช้อยู่',ended:'จบแล้ว'},did={create:'ตั้งโปร',delete:'ลบโปร',set_last_day:'แก้วันสุดท้าย',set_price:'เปลี่ยนราคา',set_spend:'เปลี่ยนเกณฑ์ยอดใช้บริการ',issue_renewal:'ออกลิงก์ต่ออายุ'};const priceForm=$('price-form'),spendForm=$('spend-form'),renewalForm=$('renewal-form');
const errors={price_invalid:'ราคาต้องเป็นจำนวนเต็ม 100 ถึง 50,000 บาท',price_unchanged:'ราคานี้ใช้อยู่แล้ว',special_above_regular:'ราคาพิเศษต้องไม่สูงกว่าราคาต่ออายุปกติ',spend_invalid:'ยอดต้องเป็นจำนวนเต็ม 0 ถึง 1,000,000 บาท',spend_unchanged:'เกณฑ์นี้ใช้อยู่แล้ว',price_means_another_package:'ราคานี้ใช้กับแพ็กเกจหรือรายการอื่นอยู่ ระบบจะแยกสลิปไม่ออก กรุณาใช้ตัวเลขอื่น',packages_unavailable:'บันทึกแล้ว แต่ราคายังไม่ขึ้นหน้าสมัคร กรุณากดเปลี่ยนราคาเดิมอีกครั้ง',package_price_not_saved:'บันทึกแล้ว แต่ราคายังไม่ขึ้นหน้าสมัคร กรุณากดเปลี่ยนราคาเดิมอีกครั้ง',package_row_unclear:'ข้อมูลแพ็กเกจใน Airtable ไม่ชัดเจน ราคายังไม่ขึ้นหน้าสมัคร',promotion_overlaps:'มีโปรของรายการนี้ในช่วงวันเดียวกันอยู่แล้ว',promotions_changed_reload:'มีคนแก้ข้อมูลไปก่อนหน้านี้ โหลดข้อมูลใหม่ให้แล้ว กรุณาตรวจและกดอีกครั้ง',first_day_too_early:'วันแรกต้องเป็นพรุ่งนี้หรือหลังจากนั้น',last_day_before_first:'วันสุดท้ายต้องไม่ก่อนวันแรก และต้องไม่ผ่านไปแล้ว',period_too_long:'ตั้งโปรได้ครั้งละไม่เกิน 400 วัน',bonus_invalid:'จำนวนวันเพิ่มไม่ถูกต้อง (วันไม่เกิน 365 เดือนไม่เกิน 12)',name_invalid:'กรุณาใส่ชื่อโปร ไม่เกิน 80 ตัวอักษร',date_invalid:'กรุณาเลือกวันที่',owner_required:'บัญชีนี้ดูได้อย่างเดียว',promotion_already_ended:'โปรนี้จบแล้ว',promotion_already_started:'โปรนี้เริ่มแล้ว ลบไม่ได้ ให้กดจบสิ้นวันนี้แทน',member_lookup_invalid:'กรุณาใส่รหัสสมาชิกหรือ LINE User ID ให้ถูกต้อง',member_not_found:'ไม่พบสมาชิก',member_lookup_ambiguous:'พบสมาชิกมากกว่าหนึ่งรายการ',member_identity_incomplete:'สมาชิกไม่มี member_id หรือ LINE ID',membership_history_not_found:'ไม่พบประวัติสิทธิ์สมาชิก',membership_not_expired_over_90_days:'สมาชิกยังไม่หมดอายุเกิน 90 วัน',member_package_not_supported:'แพ็กเกจเดิมของสมาชิกนี้ไม่อยู่ในรายการที่ออกลิงก์ได้',member_package_mismatch:'แพ็กเกจไม่ตรงกับสิทธิ์เดิมของสมาชิก',protected_member_review_only:'สมาชิก VIP/Black Card ต้องตรวจแยก',member_blocked:'สมาชิกถูกระงับหรือยกเลิก',renewal_slip_waiting:'ลูกค้าส่งสลิปของลิงก์เดิมแล้ว กรุณาตรวจสลิปนั้นก่อนออกลิงก์ใหม่',renewal_payment_link_failed:'สร้างลิงก์ชำระไม่สำเร็จ',renewal_member_unavailable:'อ่านข้อมูลสมาชิกไม่สำเร็จ',package_invalid:'กรุณาเลือกแพ็กเกจ'};
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
const day=(v,options)=>new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',day:'numeric',month:'short',year:'numeric',...options}).format(new Date(v));
const last=v=>day(Date.parse(v)-1),iso=v=>new Date((typeof v==='number'?v:Date.parse(v))+25200000).toISOString().slice(0,10);
const bonus=b=>b.unit==='none'?'ไม่แถม':'+'+b.amount+' '+{days:'วัน',months:'เดือน',years:'ปี'}[b.unit];
function say(text,bad){const m=$('message');m.textContent=text;m.className=bad?'bad':'';m.hidden=!text}
function row(cells,nums=[]){const tr=el('tr');cells.forEach((c,i)=>tr.append(el('td',c,nums.includes(i)?'num':'')));return tr}
function render(d){revision=d.revision;$('create').hidden=!d.can_edit;
$('now').replaceChildren(...d.now.map(x=>{const parts=[x.years&&x.years+' ปี',x.months&&x.months+' เดือน',x.days&&x.days+' วัน'].filter(Boolean);return row([who[x.audience]+' '+pack[x.package_code],parts.length?'+'+parts.join(' '):'ไม่มี',x.until&&x.source!=='none'?last(x.until):'—',x.source==='scheduled'?x.name:x.source==='built_in'?'โปรเดิมในระบบ':'—'])}));
$('prices').replaceChildren(...d.prices.map(x=>row([x.label,baht(x.signup_thb),baht(x.renewal_thb),baht(x.renewal_special_thb),baht(x.min_spend_thb),x.term+(x.pending?' · หน้าสมัครแสดง '+(x.shown_thb===null?'ไม่ทราบ':x.shown_thb.toLocaleString('th-TH')):'')],[1,2,3,4])));
$('spend').hidden=!d.can_edit;const level=spendForm.elements.package_code.value;spendForm.elements.package_code.replaceChildren(...d.prices.map(x=>{const o=el('option',x.label+' (ตอนนี้ '+baht(x.min_spend_thb)+')');o.value=x.package_code;return o}));if(level)spendForm.elements.package_code.value=level;
priceForm.hidden=!d.can_edit;const chosen=priceForm.elements.lane.value;priceForm.elements.lane.replaceChildren(...d.prices.flatMap(x=>x.editable.map(a=>{const o=el('option',who[a]+' '+x.label);o.value=a+':'+x.package_code;return o})));if(chosen)priceForm.elements.lane.value=chosen;
$('items').replaceChildren(...d.items.map(x=>{const box=el('div',null,'promo');box.append(el('strong',x.name),el('span',states[x.state],'tag '+x.state),el('p',who[x.audience]+' '+pack[x.package_code]+' · '+bonus(x.bonus)+' · '+day(x.starts_at)+' ถึง '+last(x.ends_at)));
if(d.can_edit&&x.state!=='ended'){const a=el('div',null,'actions'),l=el('label','วันสุดท้าย'),i=el('input'),b=el('button','บันทึกวันสุดท้าย');i.type='date';i.value=iso(Date.parse(x.ends_at)-1);l.append(i);b.type='button';b.onclick=()=>send({action:'set_last_day',id:x.id,last_day:i.value},'บันทึกวันสุดท้ายแล้ว');
const live=x.state==='active',c=el('button',live?'จบสิ้นวันนี้':'ลบ','danger');c.type='button';c.onclick=()=>{if(c.dataset.sure){send(live?{action:'set_last_day',id:x.id,last_day:iso(Date.now())}:{action:'delete',id:x.id},live?'โปรนี้จะจบสิ้นวันนี้':'ลบโปรแล้ว')}else{c.dataset.sure='1';c.textContent=live?'กดอีกครั้งเพื่อจบสิ้นวันนี้':'กดอีกครั้งเพื่อลบ'}};a.append(l,b,c);box.append(a)}return box}));
if(!d.items.length)$('items').append(el('p','ยังไม่มีโปรที่ตั้งเอง ระบบใช้โปรเดิมตามตารางด้านบน'));
$('renewal').hidden=!d.can_edit;if(d.can_edit){const list=d.renewal_approvals||[];$('renewals').replaceChildren(...list.map(x=>{const box=el('div',null,'promo');box.append(el('strong',pack[x.package_code]+' · '+Number(x.amount_thb).toLocaleString('th-TH')+' บาท · '+x.member_id),el('span',x.active?'ใช้ได้':'ยกเลิกแล้ว','tag '+(x.active?'active':'ended')),el('p','ออกโดย '+x.issued_by+' · '+day(x.issued_at,{hour:'2-digit',minute:'2-digit'})));if(x.link){const i=el('input');i.readOnly=true;i.value=x.link;i.style.maxWidth='100%';i.onclick=()=>i.select();box.append(i)}return box}));if(!list.length)$('renewals').append(el('p','ยังไม่มีลิงก์อนุมัติต่ออายุ','muted'))}
$('log').replaceChildren(...d.log.map(x=>el('p',day(x.at,{hour:'2-digit',minute:'2-digit'})+' · '+x.actor+' · '+did[x.action]+' · '+(x.price?who[x.price.audience]+' '+pack[x.price.package_code]+' '+x.price.from_thb.toLocaleString('th-TH')+' → '+x.price.amount_thb.toLocaleString('th-TH'):x.spend?pack[x.spend.package_code]+' '+baht(x.spend.from_thb)+' → '+baht(x.spend.min_spend_thb):x.renewal?pack[x.renewal.package_code]+' '+x.renewal.member_id+' '+Number(x.renewal.amount_thb).toLocaleString('th-TH')+' บาท':x.promotion.name))));if(!d.log.length)$('log').textContent='ยังไม่มีการแก้'}
async function call(init){const r=await fetch(URL_,{credentials:'same-origin',cache:'no-store',...init});if(r.redirected||r.status===401){location.href='/internal/admin/login?next='+encodeURIComponent(location.pathname);throw Error('login')}const d=await r.json();if(!d.ok)throw Object.assign(Error(d.error),{code:d.error});return d}
async function load(){try{render(await call())}catch(e){say('โหลดข้อมูลโปรไม่ได้ กรุณาลองเปิดหน้านี้ใหม่',true)}}
async function send(command,done){if(busy)return false;busy=true;document.querySelectorAll('button').forEach(b=>b.disabled=true);let ok=false;try{render(await call({method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...command,revision})}));say(done);ok=true}catch(e){if(e.code==='promotions_changed_reload'||/^package/.test(e.code||''))await load();say(errors[e.code]||(e.code?'บันทึกไม่ได้ · '+e.code:'ยังไม่ทราบผลการบันทึก กรุณาเปิดหน้านี้ใหม่เพื่อตรวจ'),true)}finally{busy=false;document.querySelectorAll('button').forEach(b=>b.disabled=false)}return ok}
field.unit.onchange=()=>{const u=field.unit.value,a=field.amount;$('amount-label').hidden=u==='none'||u==='years';a.max=u==='months'?12:365;if(Number(a.value)>Number(a.max))a.value=a.max;if(u==='none'||u==='years')a.value=1};
form.onsubmit=async e=>{e.preventDefault();const unit=field.unit.value;if(await send({action:'create',name:field.name.value,audience:field.audience.value,package_code:field.package_code.value,bonus:{unit,amount:unit==='none'?0:unit==='years'?1:Number(field.amount.value)},first_day:field.first_day.value,last_day:field.last_day.value},'บันทึกโปรแล้ว')){form.reset();field.unit.onchange()}};
const priceButton=priceForm.querySelector('button'),unsure=()=>{delete priceButton.dataset.sure;priceButton.textContent='เปลี่ยนราคา'};priceForm.oninput=unsure;
priceForm.onsubmit=async e=>{e.preventDefault();const [audience,package_code]=priceForm.elements.lane.value.split(':'),amount_thb=Number(priceForm.elements.amount.value),name=priceForm.elements.lane.selectedOptions[0].textContent;
if(!priceButton.dataset.sure){priceButton.dataset.sure='1';priceButton.textContent='กดอีกครั้งเพื่อเปลี่ยน '+name+' เป็น '+amount_thb.toLocaleString('th-TH')+' บาท';return}
unsure();if(await send({action:'set_price',audience,package_code,amount_thb},'เปลี่ยนราคา '+name+' แล้ว'))priceForm.elements.amount.value=''};
const spendButton=spendForm.querySelector('button'),spendUnsure=()=>{delete spendButton.dataset.sure;spendButton.textContent='เปลี่ยนเกณฑ์'};spendForm.oninput=spendUnsure;
spendForm.onsubmit=async e=>{e.preventDefault();const f=spendForm.elements,package_code=f.package_code.value,min_spend_thb=Number(f.amount.value);
if(!spendButton.dataset.sure){spendButton.dataset.sure='1';spendButton.textContent='กดอีกครั้งเพื่อเปลี่ยนเกณฑ์ '+pack[package_code]+' เป็น '+baht(min_spend_thb)+' บาท';return}
spendUnsure();if(await send({action:'set_spend',package_code,min_spend_thb},'เปลี่ยนเกณฑ์ '+pack[package_code]+' แล้ว'))f.amount.value=''};
renewalForm.onsubmit=async e=>{e.preventDefault();const f=renewalForm.elements;if(await send({action:'issue_renewal',member:f.member.value.trim(),package_code:f.package_code.value,amount_thb:Number(f.amount_thb.value)},'ออกลิงก์ชำระแล้ว')){f.member.value='';f.amount_thb.value=''}};
load()})();
</script></body></html>`;
