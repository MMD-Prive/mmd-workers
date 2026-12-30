// Gate for web membership bills: the shared rules decide, payments-worker only ever sees the rebuilt request.
import { acceptedPrices } from "../shared/membership-promotions.mjs";
import { webMembershipIntent, webMembershipOrder } from "../shared/web-membership-order.mjs";
import { paymentPrices } from "./membership-promotions-read.js";

export async function prepareWebMembershipIntent(request, env, body) {
  const order = webMembershipOrder(body?.session_id);
  if (!order) return { response: refuse(request, env, "web_membership_session_invalid", 400) };
  let price;
  // The newest saved price is the one in force; without one, the built-in price is.
  try {
    const saved = (await paymentPrices(env)).filter(row => row.audience === order.audience && row.package_code === order.package_code);
    price = saved.at(-1)?.amount_thb ?? [...acceptedPrices([], order.audience, order.package_code)][0];
  }
  catch { return { response: refuse(request, env, "web_membership_price_unavailable", 503) }; }
  const intent = webMembershipIntent(body, price);
  if (intent.error) return { response: refuse(request, env, intent.error, /_changed$|_closed$/.test(intent.error) ? 409 : 400) };
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json");
  return { request: new Request(request.url, { method: "POST", headers, body: JSON.stringify(intent.body) }) };
}

function refuse(request, env, error, status) {
  const origin = request.headers.get("origin") || "";
  const allowed = String(env.ALLOWED_ORIGINS || "").split(",").map(value => value.trim());
  return Response.json({ ok: false, error, authority: "payments-worker" }, { status, headers: { "cache-control": "no-store",
    ...(origin && allowed.includes(origin) ? { "access-control-allow-origin": origin, vary: "Origin" } : {}) } });
}
