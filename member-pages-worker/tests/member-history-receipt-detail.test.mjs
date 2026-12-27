import test from "node:test";
import assert from "node:assert/strict";
import { enrichStoredMembershipPaymentHistory as enrich, overlayStoredMembershipPaymentDetails as overlay } from "../src/member-history-receipt-detail.js";
import { composeProductionHistoryOwner } from "../../scripts/production-history-detail-composer.mjs";

const owner = "MMD_TEST_MEMBER_001";
const payment = (ref = "pay_membership_fixture_1", extra = {}) => ({
  id: "client-payment-recPayment001", kind: "payment", occurredAt: "2026-12-01", title: "Payment history",
  detail: null, statusLabel: "Verified", amountThb: 1199, currency: "THB", paymentReference: ref, source: "canonical_payment", ...extra,
});
const row = (ref = "pay_membership_fixture_1", extra = {}) => ({
  id: "recEntitlement001", fields: { member_id: owner, payment_ref: ref, source_ref: "payment:" + ref,
    entitlement_id: "pay_fixture_standard", package_code: "standard", capability: "private_standard",
    membership_term: "1_year_plus_180_days", start_at: "2026-12-01T00:00:00.000Z", expire_at: "2028-05-29T00:00:00.000Z",
    ...extra,
  },
});

test("stored Standard term and Premium total are rendered without inventing a bonus or repricing", async () => {
  const items = [payment(), payment("pay_premium_fixture", { id: "client-payment-recPayment002", amountThb: 2999 })];
  const rows = [row(), row("pay_premium_fixture", { package_code: "premium", capability: "private_premium", membership_term: "2_years" })];
  const before = JSON.stringify({ items, rows }); let reads = 0;
  const actual = await enrich(items, owner, async params => {
    reads++; assert.deepEqual(params, { filterByFormula: "{member_id}='" + owner + "'", maxRecords: 101 }); return rows;
  });
  assert.equal(reads, 1);
  assert.match(actual[0].detail, /Standard · ระยะที่บันทึก 1 ปี \+ 180 วัน/);
  assert.match(actual[1].detail, /Premium · ระยะที่บันทึก 2 ปี/);
  assert.doesNotMatch(actual[1].detail, /โบนัส|\+/);
  for (let i = 0; i < items.length; i++) assert.deepEqual({ ...actual[i], detail: null }, items[i]);
  assert.equal(JSON.stringify({ items, rows }), before);
});

test("unknown or browser-like owner IDs and nonpayment history never trigger an entitlement read", async () => {
  let calls = 0; const read = async () => { calls++; throw Error("must not read"); };
  for (const id of [null, "", "same@example.test", "x' OR(1)"]) assert.equal(await enrich([payment()], id, read) instanceof Array, true);
  const bookings = [payment("", { kind: "booking" })];
  assert.equal(await enrich(bookings, owner, read), bookings);
  assert.equal(calls, 0);
});

test("wrong owner, ref, provenance, package and invalid or missing stored terms remain unknown", async () => {
  const changes = [
    { member_id: "MMD_OTHER_MEMBER", member_email: "same@example.test", display_name: "same" },
    { payment_ref: "other_ref" }, { source_ref: "payment:other_ref" },
    { capability: "public_member" }, { package_code: "elite" }, { membership_term: null },
    { membership_term: "current_promotion" }, { start_at: null }, { expire_at: "2028-02-31" },
    { expire_at: "2025-01-01T00:00:00.000Z" }, { access_status: "revoked" },
  ];
  for (const change of changes) {
    const items = [payment()];
    assert.equal((await enrich(items, owner, async () => [row(undefined, change)]))[0], items[0]);
  }
});

test("duplicate payment rows, duplicate entitlement refs and incomplete reads do not choose a winner", async () => {
  const items = [payment()];
  assert.equal((await enrich(items, owner, async () => [row(), { ...row(), id: "recEntitlement002" }]))[0], items[0]);
  const duplicateItems = [payment(), payment(undefined, { id: "client-payment-recPayment002" })];
  let reads = 0;
  assert.equal(await enrich(duplicateItems, owner, async () => { reads++; return [row()]; }), duplicateItems);
  assert.equal(reads, 0);
  assert.equal(await enrich(items, owner, async () => Array.from({ length: 101 }, () => row())), items);
  assert.equal(await enrich(items, owner, async () => { throw Error("read failed"); }), items);
});

test("detail survives primary-first merge only for the same unchanged payment; existing detail and collisions win", async () => {
  const original = payment();
  const verified = (await enrich([original], owner, async () => [row()]))[0];
  const result = overlay([original], [verified]);
  assert.equal(result[0].detail, verified.detail);
  assert.deepEqual({ ...result[0], detail: null }, original);
  for (const change of [{ paymentReference: "other" }, { id: "other" }, { amountThb: 1 }, { occurredAt: "2026-11-01" }, { detail: "existing detail" }]) {
    const item = { ...original, ...change };
    assert.equal(overlay([item], [verified])[0], item);
  }
  assert.equal(overlay([original], [verified, verified])[0], original);
  const { paymentReference, ...noRef } = original;
  assert.equal(overlay([noRef], [verified])[0], noRef);
  assert.throws(() => composeProductionHistoryOwner("unreviewed worker source"), /history_owner_sha_mismatch/);
});
