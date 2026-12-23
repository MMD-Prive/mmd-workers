import { currentPromotions, emptyPromotions, readPromotions } from "../shared/membership-promotions.mjs";

export const CURRENT_PROMOTIONS_PATH = "/v1/membership/promotions/current";

// Throws when the schedule cannot be read: approval stops and can be tried again.
export async function paymentPromotions(env = {}) {
  if (!env.PAYMENT_SLIP_EVIDENCE?.get) return [];
  return (await readPromotions(env.PAYMENT_SLIP_EVIDENCE)).doc.items;
}

export async function paymentPrices(env = {}) {
  if (!env.PAYMENT_SLIP_EVIDENCE?.get) return [];
  return (await readPromotions(env.PAYMENT_SLIP_EVIDENCE)).doc.prices;
}

// Read by other workers through their service binding; this path has no public route.
export async function handleCurrentPromotions(env = {}, now = Date.now()) {
  const headers = { "cache-control": "no-store" };
  try {
    const doc = env.PAYMENT_SLIP_EVIDENCE?.get ? (await readPromotions(env.PAYMENT_SLIP_EVIDENCE)).doc : emptyPromotions();
    return Response.json({ ok: true, items: currentPromotions(doc.items, now), prices: doc.prices }, { headers });
  } catch (error) {
    return Response.json({ ok: false, error: error?.code || "promotions_unavailable" }, { status: 503, headers });
  }
}
