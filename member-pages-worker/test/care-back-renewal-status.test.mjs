import assert from "node:assert/strict";
import test from "node:test";
import { handleMemberPaymentsBff } from "../src/member-payments-bff.js";

import evidenceWorker from "../../my-status-care-back-evidence-worker/index.mjs";

const session = {
  lineUserId: "fixture-line",
  memberExists: true,
  memberId: "fixture-member",
  paymentSnapshot: { paymentRef: "fixture-payment", paymentStage: "renewal", packageCode: "premium" },
};
const item = {
  memberId: session.memberId, paymentRef: session.paymentSnapshot.paymentRef, action: "renewal",
  tier: "premium", authoritative: true, disposition: "confirmed",
  provenPaidLowerBoundAt: "2026-12-02T12:00:00+07:00", earliestProvenConfirmedAt: "2026-12-02T13:00:00+07:00",
};
const premium90 = {
  memberId: session.memberId, historyComplete: true, grantState: "absent", memberState: "premium",
  evidence: [item],
  entitlement: { id: "fixture-term", memberId: session.memberId, tier: "premium", uniqueCurrentTerm: true, revision: "1", expireAt: "2027-12-02T12:00:00Z" },
};
const payload = { memberId: session.memberId, premium90 };
const url = "https://mmdbkk.com/v1/member/payments/care-back-renewal";

function read({ body = payload, method = "GET", suffix = "", current = session } = {}) {
  return handleMemberPaymentsBff(new Request(url + suffix, { method }), {
    MY_STATUS_CARE_BACK_EVIDENCE: {
      fetch(request) {
        assert.equal(request.method, "GET");
        assert.equal(new URL(request.url).searchParams.get("memberId"), session.memberId);
        return Response.json(body);
      },
    },
  }, undefined, async () => current);
}

test("returns only status for the session's matching Premium renewal", async () => {
  assert.deepEqual(await (await read()).json(), { ok: true, paymentStatus: "confirmed", premium90: "eligible" });
});

test("fails closed for other accounts, mismatched references and ambiguous evidence", async () => {
  for (const body of [
    { ...payload, memberId: "other" },
    { ...payload, premium90: { ...premium90, evidence: [{ ...item, paymentRef: "other" }] } },
    { ...payload, premium90: { ...premium90, evidence: [item, item] } },
  ]) {
    assert.deepEqual(await (await read({ body })).json(), { ok: true, paymentStatus: "unavailable", premium90: "review" });
  }
});

test("rejects writes, browser-selected identifiers and unavailable sessions", async () => {
  assert.equal((await read({ method: "POST" })).status, 405);
  assert.equal((await read({ suffix: "?memberId=other" })).status, 400);
  assert.equal((await read({ current: null })).status, 401);
  assert.equal((await read({ current: { ...session, readGraceOnly: true } })).status, 401);
});


test("reads through the private evidence worker with fixture sources", async () => {
  const source = data => ({
    fetch(request) {
      assert.equal(request.method, "GET");
      assert.equal(new URL(request.url).searchParams.get("memberId"), session.memberId);
      return Response.json({ memberId: session.memberId, complete: true, ...data });
    },
  });
  const sources = {
    MEMBER_HISTORY: source({ memberState: "premium" }),
    CAMPAIGN_GRANTS: source({ premium90: { complete: true, state: "absent" } }),
    VERIFIED_PREMIUM_EVIDENCE: source({ evidence: [item], entitlement: premium90.entitlement }),
  };
  const response = await handleMemberPaymentsBff(new Request(url), {
    MY_STATUS_CARE_BACK_EVIDENCE: { fetch: request => evidenceWorker.fetch(request, sources) },
  }, undefined, async () => session);
  assert.deepEqual(await response.json(), { ok: true, paymentStatus: "confirmed", premium90: "eligible" });
});
