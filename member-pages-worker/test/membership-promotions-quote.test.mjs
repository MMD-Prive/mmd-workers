import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applyPromotionsPatch, BASELINE, isPatched } from "../../scripts/member-pages-promotions-patch.mjs";
import { projectKenjiRenewalPromotion } from "../src/kenji-member-benefits.js";
import { readCurrentPromotions } from "../src/membership-promotions-client.js";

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
