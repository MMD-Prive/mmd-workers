import { isPromotionList } from "../../shared/membership-promotions.mjs";

// Promotions running now, from payments-worker. A quote is provisional: approval reads the
// schedule again with the paid time. null means unknown, and then no bonus is shown.
export async function readCurrentPromotions(env = {}) {
  if (typeof env.PAYMENTS_WORKER?.fetch !== "function") return [];
  try {
    const response = await env.PAYMENTS_WORKER.fetch(new Request("https://payments-worker.internal/v1/membership/promotions/current", {
      headers: { accept: "application/json", "x-mmd-source": "member-pages-worker" } }));
    // An earlier payments-worker has no such path, and so no schedule either.
    if (response.status === 404) return [];
    const body = await response.json();
    return response.ok && body?.ok === true && isPromotionList(body.items) ? body.items : null;
  } catch { return null; }
}
