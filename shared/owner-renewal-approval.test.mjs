import test from "node:test";
import assert from "node:assert/strict";
import { activeOwnerApproval, ownerRenewalApprovalId, ownerRenewalSessionId, validOwnerApproval, withOwnerApproval } from "./owner-renewal-approval.mjs";

const LINE = "U" + "a".repeat(32);
const approval = (overrides = {}) => ({ id: "ra_abcdef012345", member_id: "mem_1", line_user_id: LINE, package_code: "standard",
  amount_thb: 1000, session_id: "ownerrenew_ra_abcdef012345", issued_at: "2026-12-24T05:00:00.000Z", issued_by: "per", ...overrides });

test("an approval is tied to its own payment session and the facts it was issued for", () => {
  const doc = { renewal_approvals: [approval()] };
  assert.equal(ownerRenewalApprovalId("ownerrenew_ra_abcdef012345"), "ra_abcdef012345");
  assert.equal(ownerRenewalApprovalId("liffrenew_premium_123"), "");
  assert.equal(validOwnerApproval(approval()), true);
  assert.deepEqual(activeOwnerApproval(doc, { sessionId: "ownerrenew_ra_abcdef012345", memberId: "mem_1", lineUserId: LINE,
    packageCode: "standard", amountThb: 1000 })?.id, "ra_abcdef012345");
  for (const wrong of [{ sessionId: "ownerrenew_ra_000000000000" }, { memberId: "mem_2" }, { lineUserId: "U" + "b".repeat(32) },
    { packageCode: "premium" }, { amountThb: 1199 }]) {
    assert.equal(activeOwnerApproval(doc, { sessionId: "ownerrenew_ra_abcdef012345", memberId: "mem_1", lineUserId: LINE,
      packageCode: "standard", amountThb: 1000, ...wrong }), null, JSON.stringify(wrong));
  }
  assert.equal(validOwnerApproval(approval({ amount_thb: 99 })), false);
  assert.equal(validOwnerApproval(approval({ session_id: "ownerrenew_ra_000000000000" })), false);
  assert.equal(validOwnerApproval(approval({ line_user_id: "not-a-line-id" })), false);
});

test("a superseded approval no longer unlocks anything", () => {
  const first = approval();
  let doc = { renewal_approvals: [], revision: 0, items: [], prices: [], log: [] };
  doc = withOwnerApproval(doc, first);
  const second = approval({ id: "ra_111111111111", session_id: ownerRenewalSessionId("ra_111111111111"), amount_thb: 1199, issued_at: "2026-12-24T06:00:00.000Z" });
  doc = withOwnerApproval(doc, second);
  assert.equal(doc.renewal_approvals.length, 2);
  assert.equal(doc.renewal_approvals[0].superseded_by, "ra_111111111111");
  assert.equal(activeOwnerApproval(doc, { sessionId: first.session_id, memberId: "mem_1", lineUserId: LINE, packageCode: "standard", amountThb: 1000 }), null);
  assert.equal(activeOwnerApproval(doc, { sessionId: second.session_id, memberId: "mem_1", lineUserId: LINE, packageCode: "standard", amountThb: 1199 })?.id, "ra_111111111111");
});
