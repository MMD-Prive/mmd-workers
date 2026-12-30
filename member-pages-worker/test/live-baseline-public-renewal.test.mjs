// Public renewal through the bundled copy that serves the renewal page, not through src/.
import { register } from "node:module";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { withSpend } from "./fixtures/renewal-spend.mjs";
import { applyPublicRenewalPatch, isPublicRenewalPatched } from "../../scripts/member-pages-public-renewal-patch.mjs";
import { BASELINE } from "../../scripts/member-pages-promotions-patch.mjs";

// Node 20 and 22 both support asynchronous ESM resolution hooks.
register("data:text/javascript," + encodeURIComponent(`export function resolve(specifier, context, next) {
  if (specifier === "cloudflare:workers") return {
    url: "data:text/javascript,export class WorkerEntrypoint{};export class DurableObject{};export const env={};",
    shortCircuit: true
  };
  return next(specifier, context);
}`), import.meta.url);
const worker = (await import("../live-baseline/member-pages-worker.js")).default;

const UID = "U1234567890abcdef1234567890abcdef", secret = "test-liff-renewal-card-secret-1234567890", DAY = 86400000;
const hmac = async value => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Buffer.from(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))).toString("hex");
};
// Airtable is faked at the network, so the bundled store and entitlement reader both run.
async function card(code, { spend = 0, on = "true", days = 20, offers } = {}) {
  const expiry = new Date(Date.now() + days * DAY).toISOString(), calls = [], saved = [];
  const kv = new Map([["liff:session:" + await hmac("session:cookie"), JSON.stringify({ line_user_id: UID, expires_at: Date.now() + 600000,
    member_exists: true, member_id: "mem_1", member_profile: { tier: "Member", membership_status: "active", membership_expires_at: expiry } })]]);
  const env = withSpend({ LIFF_RENEWAL_CARD_ENABLED: "true", LIFF_PUBLIC_RENEWAL_ENABLED: on, LIFF_SESSION_SECRET: secret,
    LIFF_IDENTITY_KV: { async get(k, t) { const v = kv.get(k); return v == null ? null : t === "json" || t?.type === "json" ? JSON.parse(v) : v; },
      async put(k, v) { kv.set(k, v); }, async delete(k) { kv.delete(k); } },
    PAYMENTS_WORKER: { async fetch(r) { if (r.method === "GET") return offers ? Response.json({ ok: true, items: [], ...offers }) : new Response("", { status: 404 });
      const b = await r.json(); calls.push(b);
      return Response.json({ ok: true, payment_ref: "p1", session_id: b.session_id, customer_payment_url: "https://mmdbkk.com/pay/checkout?t=x", unified_payment_flow: "v1" }); } },
  }, { member_id: "mem_1", eligible_service_spend_365d_thb: spend });
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init), url = decodeURIComponent(request.url);
    if (!url.startsWith("https://api.airtable.com/")) throw new Error("network blocked");
    if (request.method === "PATCH") { const { records } = await request.json(); saved.push(records[0].fields); return Response.json({ records: [{ id: "recSession", ...records[0] }] }); }
    if (/Entitlements/.test(url)) return Response.json({ records: [{ id: "recEnt", fields: { entitlement_id: "e1", member_id: "mem_1", line_user_id: UID,
      package_code: code, entitlement_level: code, capability: code === "mmd_member" ? "public_member" : code, member_status: "active", member_lifecycle_status: "active",
      access_status: "active", start_at: "2026-01-01T00:00:00.000Z", expire_at: expiry } }] });
    return Response.json({ records: [] });
  };
  const go = async (path, body) => {
    const response = await worker.fetch(new Request("https://mmdbkk.com/member/api/liff/renewal/" + path, { method: body ? "POST" : "GET",
      headers: { origin: "https://mmdbkk.com", cookie: "__Host-mmd_liff_session=cookie", "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}) }), env, { waitUntil(p) { p?.catch?.(() => {}); }, passThroughOnException() {} });
    return { status: response.status, body: await response.json() };
  };
  return { go, expiry, offer: (await go("offer")).body, buy: () => go("purchase", { package_code: code }), calls, saved };
}

for (const [code, label, spend, amount] of [["mmd_member", "MMD Member", 4999, 590], ["mmd_member", "MMD Member", 5000, 490], ["elite", "Elite", 0, 4490],
  ["elite", "Elite", 20000, 3990], ["red_card", "Red Card", 49999, 10499], ["red_card", "Red Card", 50000, 9499]]) {
  test(`${code} with ${spend} THB of spend pays ${amount} on the live page`, async () => {
    const x = await card(code, { spend });
    assert.deepEqual([x.offer.payment_available, x.offer.package_label, x.offer.amount_thb, x.offer.current_expires_at, x.offer.promotion_label], [true, label, amount, x.expiry, ""], JSON.stringify(x.offer));
    if (code === "red_card") assert.equal(Date.parse(x.offer.new_expires_at) - Date.parse(x.expiry), 365 * DAY);
    const bought = await x.buy();
    assert.equal(bought.status, 200, JSON.stringify(bought.body));
    assert.match(x.calls[0].session_id, new RegExp(`^liffrenew_${code}_[a-f0-9]{24}$`));
    assert.deepEqual([x.calls[0].amount, x.calls[0].package_code, x.saved[0].renewal_amount_thb, "requested_package" in x.saved[0]], [amount, code, amount, false]);
  });
}

test("with the switch off, or more than 90 days after expiry, nothing Public is sold", async () => {
  for (const options of [{ on: "" }, { days: -100 }]) {
    const x = await card("elite", options);
    assert.equal(x.offer.payment_available, false);
    assert.equal((await x.buy()).status, 409);
    assert.equal(x.calls.length + x.saved.length, 0);
  }
});

test("the bundled member page carries the current Public renewal code", () => {
  const source = readFileSync(new URL("../../" + BASELINE, import.meta.url), "utf8");
  assert.equal(isPublicRenewalPatched(source), true, "restore the file from origin and run scripts/member-pages-public-renewal-patch.mjs");
  assert.throws(() => applyPublicRenewalPatch(source), /already_applied/);
  assert.throws(() => applyPublicRenewalPatch("// src/liff-renewal-card.js\n"), /missing/);
});

test("the live page sells at the price and spend rule the owner set", async () => {
  const set_at = "2026-12-24T00:00:00.000Z";
  const offers = { prices: [{ audience: "renewal", package_code: "elite", amount_thb: 4690, set_at }, { audience: "renewal_special", package_code: "elite", amount_thb: 3790, set_at },
    { audience: "signup", package_code: "red_card", amount_thb: 11990, set_at }], spend_rules: [{ package_code: "elite", min_spend_thb: 15000, set_at }] };
  for (const [spend, amount] of [[14999, 4690], [15000, 3790]]) {
    const x = await card("elite", { spend, offers });
    assert.equal(x.offer.amount_thb, amount, JSON.stringify(x.offer));
    assert.equal((await x.buy()).status, 200);
    assert.equal(x.calls[0].amount, amount);
  }
  const { body } = await (await card("elite", { offers })).go("../public-membership/catalog");
  assert.deepEqual(body.packages.map(item => item.amount_thb), [690, 4990, 11990]);
  const damaged = await card("elite", { spend: 20000, offers: { ...offers, spend_rules: [{}] } });
  assert.equal(damaged.offer.ok, false, "an unreadable rule never becomes a price");
});
