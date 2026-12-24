import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applyPromotionsPatch, BASELINE, isPatched, patchSignupClient } from "../../scripts/member-pages-promotions-patch.mjs";
import { projectKenjiRenewalPromotion } from "../src/kenji-member-benefits.js";
import { membershipPrice, orderPriceKey, readCurrentPromotions, withMembershipOffers } from "../src/membership-promotions-client.js";

const items = [{ id: "pr_000000000001", name: "x", audience: "renewal", package_code: "standard", bonus: { unit: "days", amount: 30 }, starts_at: "2026-12-22T17:00:00.000Z", ends_at: "2027-01-31T17:00:00.000Z" }];
const from = response => readCurrentPromotions({ PAYMENTS_WORKER: { fetch: async () => response() } });

test("an unknown schedule is never shown as the built-in bonus", async () => {
  assert.deepEqual(await from(() => Response.json({ ok: true, items })), items);
  assert.deepEqual(await from(() => new Response("", { status: 404 })), [], "an earlier payments-worker has no schedule");
  for (const bad of [() => Response.json({ ok: false }, { status: 503 }), () => Response.json({ ok: true, items: [{}] }), () => new Response("<html>"), () => { throw new Error("down"); }]) assert.equal(await from(bad), null);
  const member = { level: "private_standard", lifecycle: "active", expire_at: "2027-01-20T00:00:00Z" }, now = new Date("2026-12-25T00:00:00Z");
  assert.equal(projectKenjiRenewalPromotion(member, now, items).promotion_days, 30);
  assert.equal(projectKenjiRenewalPromotion(member, now, []).promotion_days, 180);
  assert.equal(projectKenjiRenewalPromotion(member, now, null).status, "review_required");
});

test("the bundled member page carries the current promotion code", () => {
  const source = readFileSync(new URL("../../" + BASELINE, import.meta.url), "utf8");
  assert.equal(isPatched(source), true, "restore the file from origin and run scripts/member-pages-promotions-patch.mjs");
  assert.throws(() => applyPromotionsPatch(source), /already_applied/);
  assert.throws(() => applyPromotionsPatch("function currentPrivateMembershipPromotion() {}"), /anchor_changed/);
});

test("the signup catalog carries price and promotion dates, and never sells at an unknown price", async () => {
  const prices = [{ audience: "signup", package_code: "mmd_member", amount_thb: 790, set_at: "2026-12-23T00:00:00.000Z" }];
  const offers = (body, path, next, now = "2026-12-25T00:00:00Z", method = "GET") => withMembershipOffers(new Request("https://mmdbkk.com/member/api/liff/" + path, { method }),
    { PAYMENTS_WORKER: { fetch: async () => body() } }, next, Date.parse(now));
  const catalog = () => Response.json({ ok: true, amount: membershipPrice("signup", "mmd_member", 690) }, { headers: { vary: "Origin" } });
  const response = await offers(() => Response.json({ ok: true, items, prices }), "public-membership/catalog", catalog), body = await response.json();
  assert.deepEqual([body.amount, response.headers.get("vary"), orderPriceKey("signup", "mmd_member"), orderPriceKey("signup", "standard")], [790, "Origin", ":thb-790", ""]);
  assert.deepEqual(body.signup_promotions.map(p => [p.package_code, p.bonus_days, p.ends_before]), [["standard", 180, "2027-01-01T00:00:00+07:00"], ["premium", 180, "2027-01-01T00:00:00+07:00"]]);
  assert.deepEqual(body.renewal_promotions.map(p => p.package_code), ["standard"]);
  assert.deepEqual(body.signup_prices.map(p => p.amount_thb), [790, 4990, 11499, 1199, 2999]);
  const later = await (await offers(() => Response.json({ ok: true, items: [], prices }), "public-membership/catalog", catalog, "2027-01-01T00:00:00+07:00")).json();
  assert.deepEqual(later.signup_promotions, [], "a finished promotion disappears");
  const down = () => new Response("", { status: 503 }), fail = () => assert.fail("must not run");
  for (const path of ["public-membership/purchase", "renewal/offer", "package"]) assert.equal((await offers(down, path, fail, undefined, "POST")).status, 503);
  assert.equal((await offers(down, "start", () => new Response("ok"))).status, 200);
});

test("the signup screen patch refuses a screen it does not know", () => {
  assert.throws(() => patchSignupClient("const other = 1;"), /client_changed/);
});

test("My MMD removes the pay button of a bill whose price has ended, and nothing else", async () => {
  const prices = [{ audience: "signup", package_code: "standard", amount_thb: 899, set_at: "2026-12-20T00:00:00.000Z" }, { audience: "signup", package_code: "standard", amount_thb: 1199, set_at: "2026-12-24T00:00:00.000Z" }];
  const bill = (title, amount_thb) => ({ title, amount_thb, customer_payment_url: "https://mmdbkk.com/sigil/pay?t=x", customer_safe_reason: null });
  const read = async (records, body = () => Response.json({ ok: true, items: [], prices })) => (await (await withMembershipOffers(new Request("https://mmdbkk.com/v1/member/payments"),
    { PAYMENTS_WORKER: { fetch: async () => body() } }, () => Response.json({ ok: true, records }))).json()).records;
  const [ended] = await read([bill("Standard Membership", 899)]);
  assert.equal("customer_payment_url" in ended, false); assert.match(ended.customer_safe_reason, /เปิดบิลใหม่/);
  const kept = [bill("Standard Membership", 1199), bill("MMD Payment", 899), bill("Premium Membership", 2999), { title: "Standard Membership", amount_thb: 899, verification_status: "verified" }];
  assert.deepEqual(await read(kept), kept);
  assert.deepEqual(await read([bill("Standard Membership", 899)], () => new Response("", { status: 503 })), [bill("Standard Membership", 899)], "unknown prices leave the list readable; the pay page decides");
});
