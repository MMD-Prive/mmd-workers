import { publicRenewalPackage } from "./public-renewal.mjs";

// The package a LIFF signup record was paid for. MMD Member and Elite payments carry it
// in their server-made session id; requested_package only ever holds Standard or
// Premium, and may still name one the customer looked at before choosing a Public level.
export function liffPaidPackage(fields = {}) {
  return /^publicmem_(mmd_member|elite)_[a-f0-9]{24}$/.exec(String(fields.payment_intent_session_id || "").trim())?.[1]
    || publicRenewalPackage(fields.payment_intent_session_id)
    || fields.requested_package;
}
