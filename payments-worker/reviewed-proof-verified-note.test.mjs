import test from "node:test";
import assert from "node:assert/strict";
import { verifiedProofNoteFields } from "./reviewed-proof.js";

test("a LINE proof stops requiring official verification once the owner review settles it", () => {
  const stored = {
    schema: "mmd_line_payment_proof_v1", r2_key: "line/private/slip.jpg",
    payment_intelligence: { inferred_stage: "deposit", official_verification_required: true, may_mark_paid: false },
    payment_truth: "unverified", official_verification_required: true, may_mark_paid: false,
    settlement: { status: "pending", authority: "payments-worker", reason: "manual_official_verification_required" },
  };
  const note = JSON.parse(verifiedProofNoteFields(JSON.stringify(stored)).note);
  assert.equal(note.official_verification_required, false);
  assert.equal(note.payment_truth, "verified");
  assert.equal(note.payment_intelligence.official_verification_required, false);
  assert.deepEqual(note.settlement, { status: "settled", authority: "payments-worker", reason: "official_owner_review_verified" });
  assert.equal(note.r2_key, "line/private/slip.jpg", "evidence metadata is preserved");
  assert.equal(note.may_mark_paid, false, "intake authority limits are not widened");
  assert.equal(note.payment_intelligence.inferred_stage, "deposit");
});

test("a web proof note flips only its own verification flag", () => {
  const raw = "schema=mmd_web_payment_proof_v1; payment_lane=mmd_web; evidence_only=true; official_verification_required=true; telegram_delivered=true";
  assert.deepEqual(verifiedProofNoteFields(raw), {
    note: "schema=mmd_web_payment_proof_v1; payment_lane=mmd_web; evidence_only=true; official_verification_required=false; telegram_delivered=true",
  });
});

test("notes without the requirement, empty or unreadable notes are never rewritten", () => {
  assert.deepEqual(verifiedProofNoteFields(""), {});
  assert.deepEqual(verifiedProofNoteFields(undefined), {});
  assert.deepEqual(verifiedProofNoteFields("{broken"), {});
  assert.deepEqual(verifiedProofNoteFields("[1]"), {});
  assert.deepEqual(verifiedProofNoteFields("telegram_delivered=true; telegram_chat_id=-123"), {});
  assert.deepEqual(verifiedProofNoteFields(JSON.stringify({ schema: "x", official_verification_required: false, payment_truth: "verified" })), {});
});
