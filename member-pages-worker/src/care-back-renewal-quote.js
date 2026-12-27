// The Premium renewal quote, on the page and in chat, shows Premium 1+1 and the +90 days only to
// members who may still have them, by the same rule payments-worker applies at approval. It runs
// around the whole worker because the page is served by the bundled baseline. Read only. If the
// member's records cannot be read, neither bonus is shown; approval checks again.
import { careBackPromotion } from "../../shared/care-back-premium-90.mjs";
import { addBangkokCalendarYears, applyMembershipPromotion } from "../../shared/membership-promotion-policy.mjs";
import { readCurrentPromotions } from "./membership-promotions-client.js";
import { readMemberAppSession } from "./member-app-api.js";

const OFFER = /^\/member\/api\/liff\/renewal\/offer\/?$/, CHAT = "/__internal/kenji/member-truth";
const FROM = Date.parse("2026-11-27T00:00:00+07:00"), BEFORE = Date.parse("2027-01-01T00:00:00+07:00");
const MEMBERS = "tblgWc5VRon5o8Mhk", ENTITLEMENTS = "tblNImdF9PKAxhXGi";

export async function withCareBackQuote(request, env, next, now = Date.now()) {
  const path = new URL(request.url).pathname, page = request.method === "GET" && OFFER.test(path), chat = request.method === "POST" && path === CHAT;
  // Outside these dates neither rule applies and the quote is already right.
  if (!page && !chat || now < FROM || now >= BEFORE) return next();
  const asked = chat ? request.clone() : request, response = await next();
  if (!response.ok) return response;
  const body = await response.clone().json().catch(() => null), offer = page ? body : body?.renewal;
  if (offer?.status !== "ready" || offer.package_code !== "premium" || /^signup_terms/.test(offer.price_rule || "")) return response;
  const paid_at = new Date(now).toISOString(), prior_expire_at = page ? offer.current_expires_at : body.membership?.expire_at;
  let promotion = null;
  try {
    const who = page ? await readMemberAppSession(request, env) : null;
    const line = page ? who?.lineUserId : (await asked.json()).line_user_id;
    const [promotions, member] = await Promise.all([readCurrentPromotions(env), memberRecords(env, line, page ? who.memberId : "")]);
    if (promotions) ({ promotion } = careBackPromotion({ promotions, package_code: "premium", paid_at, action: "renewal", existing_member: true, prior_expire_at }, member));
  } catch { /* unknown records: no bonus is promised */ }
  const quote = page ? { ...body, ...shown(offer, promotion, now) } : { ...body, renewal: { ...offer, promotion } };
  const headers = new Headers(response.headers);
  headers.delete("content-length"); headers.delete("etag");
  return new Response(JSON.stringify(quote), { status: response.status, headers });
}

function shown(offer, promotion, now) {
  const bonus = { bonus_years: promotion?.bonus_years || 0, bonus_months: promotion?.bonus_months || 0, bonus_days: promotion?.bonus_days || 0 };
  const parts = [[bonus.bonus_years, "ปี"], [bonus.bonus_months, "เดือน"], [bonus.bonus_days, "วัน"]].filter(([amount]) => amount).map(part => part.join(" "));
  const base = addBangkokCalendarYears(new Date(offer.renewal_starts_at), Number(offer.membership_years));
  return { ...bonus, promotion_label: parts.length ? "โปรต่ออายุ: เพิ่ม " + parts.join(" + ") : "",
    promotion_ends_before: Date.parse(promotion?.ends_before) > now ? promotion.ends_before : null,
    new_expires_at: (applyMembershipPromotion(new Date(base), promotion, { start_at: offer.renewal_starts_at }) || base).toISOString() };
}

async function memberRecords(env, lineUserId, memberId) {
  if (!/^U[0-9a-f]{32}$/i.test(lineUserId || "") || memberId && !/^[A-Za-z0-9_-]{1,128}$/.test(memberId)) throw new Error("member_identity_required");
  const members = await read(env, env.AIRTABLE_TABLE_MEMBERS_ID || MEMBERS, `{line_id}="${lineUserId}"`);
  const member = members.find(row => !memberId || row.fields?.member_id === memberId);
  const id = memberId || String(member?.fields?.member_id || "").trim();
  if (members.length !== 1 || !member || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error("member_identity_required");
  const byMember = /^[A-Za-z0-9_-]{1,128}$/.test(id) ? `{member_id}="${id}"` : "";
  const rows = await read(env, env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS || ENTITLEMENTS,
    byMember ? `OR(${byMember},{line_user_id}="${lineUserId}")` : `{line_user_id}="${lineUserId}"`);
  if (rows.some(r => !r?.fields || (r.fields.member_id && r.fields.member_id !== id))) throw new Error("member_history_conflict");
  return { rows, date_joined: member?.fields?.["Date Joined"] };
}

async function read(env, table, formula) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) throw new Error("airtable_unavailable");
  const params = new URLSearchParams({ filterByFormula: formula, pageSize: "100" });
  const response = await (env.AIRTABLE_HTTP?.fetch?.bind(env.AIRTABLE_HTTP) || fetch)(new Request(
    `https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}?${params}`,
    { headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}` }, signal: AbortSignal.timeout(5000) }));
  if (!response.ok) throw new Error("airtable_unavailable");
  const body = await response.json();
  if (!Array.isArray(body?.records) || body.offset) throw new Error("airtable_unavailable");
  return body.records;
}
