import { BUILT_IN_PRICES, PRICE_AUDIENCES, currentPrice, currentSpend, isPriceList, isPromotionList, isSpendList, priceHasEnded } from "../../shared/membership-promotions.mjs";
import { currentPrivateMembershipPromotion, PROMO_HONORED_BEFORE } from "../../shared/membership-promotion-policy.mjs";

// Promotions running now, from payments-worker. A quote is provisional: approval reads the
// schedule again with the paid time. null means unknown, and then no bonus is shown.
export async function readCurrentPromotions(env = {}) {
  return (await readCurrentOffers(env))?.items ?? null;
}
async function readCurrentOffers(env = {}) {
  if (typeof env.PAYMENTS_WORKER?.fetch !== "function") return { items: [], prices: [], spend_rules: [] };
  try {
    const response = await env.PAYMENTS_WORKER.fetch(new Request("https://payments-worker.internal/v1/membership/promotions/current", {
      headers: { accept: "application/json", "x-mmd-source": "member-pages-worker" } }));
    // An earlier payments-worker has no such path, and so no schedule either.
    if (response.status === 404) return { items: [], prices: [], spend_rules: [] };
    const body = await response.json();
    return response.ok && body?.ok === true && isPromotionList(body.items) && isPriceList(body.prices ?? []) && isSpendList(body.spend_rules ?? [])
      ? { items: body.items, prices: body.prices ?? [], spend_rules: body.spend_rules ?? [] } : null;
  } catch { return null; }
}

// Prices are the same for every customer, so the last list read may be shared by requests.
// The bundled page code reads them through membershipPrice() where it had a fixed number.
let knownPrices = [], knownSpend = [];
export const membershipMinSpend = (code, fallback) => currentSpend(knownSpend, code) ?? fallback;
export const membershipPrice = (audience, code, fallback) => currentPrice(knownPrices, audience, code) ?? fallback;
// An unpaid order keeps its own amount; a new price needs a new order.
export function orderPriceKey(audience, code) {
  const price = membershipPrice(audience, code);
  return price === undefined || price === BUILT_IN_PRICES[audience]?.[code] ? "" : ":thb-" + price;
}

function signupPromotions(items, now) {
  return ["standard", "premium"].flatMap(package_code => {
    const promotion = currentPrivateMembershipPromotion({ promotions: items, package_code, paid_at: new Date(now).toISOString(), action: "signup", existing_member: false });
    const bonus = { bonus_days: promotion?.bonus_days || 0, bonus_months: promotion?.bonus_months || 0, bonus_years: promotion?.bonus_years || 0 };
    return Object.values(bonus).some(Boolean) ? [{ package_code, ...bonus, starts_at: promotion.starts_at, ends_before: promotion.honored_before || PROMO_HONORED_BEFORE }] : [];
  });
}
// Built-in renewal rules keep their approved wording, so only scheduled ones carry dates here.
const renewalPromotions = items => items.filter(item => item.audience === "renewal")
  .map(({ package_code, starts_at, ends_at }) => ({ package_code, starts_at, ends_before: ends_at }));

const PRICED = /^\/member\/api\/liff\/(?:public-membership\/(?:catalog|purchase)|private-membership\/catalog|renewal\/(?:offer|purchase|eligibility)|package|payment-intent)\/?$/;
const PAYMENT_LIST = /^\/v1\/member\/payments\/?$/;
const READS_PRICES = /^\/(?:member\/api\/liff\/|api\/member\/|__internal\/kenji\/|my-mmd|v1\/member\/payments\/?$)/;

// My MMD keeps the last unpaid bill. Once its price has ended it has no pay button, only the reason.
const BILL_PACKAGES = { "MMD Member": "mmd_member", Elite: "elite", "Red Card": "red_card", "Standard Membership": "standard", "Premium Membership": "premium" };
function withoutEndedBills(records, prices) {
  return records.map(record => {
    const code = Object.hasOwn(BILL_PACKAGES, record?.title) ? BILL_PACKAGES[record.title] : "";
    if (!code || !record.customer_payment_url || !PRICE_AUDIENCES.some(audience => priceHasEnded(prices, audience, code, record.amount_thb))) return record;
    const { customer_payment_url, ...bill } = record;
    return { ...bill, customer_safe_reason: "ราคาของบิลนี้หมดเขตแล้ว กรุณาเปิดบิลใหม่เพื่อรับราคาปัจจุบันครับ หากโอนแล้วไม่ต้องโอนซ้ำ ให้ส่งสลิปทาง LINE ครับ" };
  });
}

// Wraps the whole worker: prices are read before a request that may quote or sell, and the
// signup catalog also says which promotions run now and until when.
export async function withMembershipOffers(request, env, next, now = Date.now()) {
  const path = new URL(request.url).pathname;
  if (!READS_PRICES.test(path)) return next();
  const offers = await readCurrentOffers(env);
  if (offers) [knownPrices, knownSpend] = [offers.prices, offers.spend_rules];
  else if (PRICED.test(path)) return Response.json({ ok: false, error: { code: "MEMBERSHIP_PRICES_UNAVAILABLE" } }, { status: 503, headers: { "cache-control": "no-store" } });
  const response = await next();
  if (request.method === "GET" && offers && response.ok && PAYMENT_LIST.test(path)) {
    const list = await response.clone().json().catch(() => null);
    if (!Array.isArray(list?.records)) return response;
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    return new Response(JSON.stringify({ ...list, records: withoutEndedBills(list.records, offers.prices) }), { status: response.status, headers });
  }
  if (request.method !== "GET" || !/\/public-membership\/catalog\/?$/.test(path) || !response.ok) return response;
  const body = await response.clone().json().catch(() => null);
  if (body?.ok !== true) return response;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(JSON.stringify({ ...body, signup_prices: ["mmd_member", "elite", "red_card", "standard", "premium"].map(package_code => ({ package_code, amount_thb: membershipPrice("signup", package_code) })),
    signup_promotions: signupPromotions(offers.items, now), renewal_promotions: renewalPromotions(offers.items),
    renewal_price_changed: ["standard", "premium"].filter(code => orderPriceKey("renewal", code)) }), { status: response.status, headers });
}
