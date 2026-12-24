// A Public renewal payment may only be opened for the record member-pages-worker saved for a
// customer whose LINE account it verified. The price must be a renewal price of that level.
import { isPublicRenewalPrice, publicRenewalPackage } from "../shared/public-renewal.mjs";
import { paymentPrices } from "./membership-promotions-read.js";
import { formulaValue } from "./lib/payment-primitives.js";

const clean = value => String(value ?? "").trim();

// "" when the intent may continue, otherwise the reason it is refused.
export async function publicRenewalIntentProblem(env, intent) {
  const sessionId = clean(intent?.session_id), code = publicRenewalPackage(sessionId), amount = Number(intent?.amount);
  if (clean(intent?.package_code || intent?.package).toLowerCase() !== code
    || clean(intent?.payment_stage || intent?.payment_type).toLowerCase() !== "membership"
    || !Number.isFinite(amount)) return "public_renewal_order_invalid";
  try { if (!isPublicRenewalPrice(code, amount, await paymentPrices(env))) return "public_renewal_order_invalid"; }
  catch { return "public_renewal_check_unavailable"; }
  if (!clean(env.AIRTABLE_API_KEY) || !clean(env.AIRTABLE_BASE_ID)) return "public_renewal_check_unavailable";
  const table = clean(env.AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS_ID || env.AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS || "tblXjQFwo0A2cHseh");
  const url = new URL(`https://api.airtable.com/v0/${encodeURIComponent(clean(env.AIRTABLE_BASE_ID))}/${encodeURIComponent(table)}`);
  url.searchParams.set("filterByFormula", `{renewal_session_id}='${formulaValue(sessionId)}'`);
  url.searchParams.set("maxRecords", "2");
  try {
    const request = new Request(url, { headers: { Authorization: `Bearer ${clean(env.AIRTABLE_API_KEY)}` } });
    const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(request) : await fetch(request);
    const data = await response.json();
    if (!response.ok || !Array.isArray(data.records)) return "public_renewal_check_unavailable";
    const row = data.records[0]?.fields || {};
    return data.records.length === 1 && row.renewal_session_id === sessionId && row.payment_intent_session_id === sessionId
      && row.liff_intent === "renew" && /^U[0-9a-f]{32}$/i.test(clean(row.line_user_id))
      && Number(row.renewal_amount_thb) === amount ? "" : "public_renewal_verified_account_required";
  } catch { return "public_renewal_check_unavailable"; }
}
