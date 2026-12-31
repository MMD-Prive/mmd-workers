import { PHASE2_CONFIRMED_BEFORE_MS, previewPremium90 } from "./scripts/care-back-phase2-premium-preview.mjs";
import { isTemporaryQa } from "./auth-worker/src/paid-term-scope.mjs";

export const verifyCases = new Map([["before",-1],["after",0]]);
const sandbox = "official_verify_sandbox";
const onlyNew = {onlyIf:{etagDoesNotMatch:"*"}};
const iso = ms => new Date(ms).toISOString();

export function premiumVerifySandbox(store, sessionId, scenario) {
  if (!/^[a-f0-9-]{36}$/.test(sessionId) || !verifyCases.has(scenario)) throw new Error("QA scenario required");
  return createSandbox(store, `official-verify-qa/premium/v1/${sessionId}/${scenario}`,
    `QA-PREMIUM-${scenario}`, `QA-SIGIL-${scenario}`, scenario);
}

export function temporaryCheckout(record) {
  return isTemporaryQa(record) || isTemporaryQa(record?.entitlement) ||
    (Array.isArray(record?.evidence) && record.evidence.some(isTemporaryQa));
}

export function checkoutPremiumOffer(record) {
  // Both the D1 and legacy storage paths check this before creating a settlement.
  if (temporaryCheckout(record)) return null;
  const offer = record?.offer;
  if (record?.packageCode !== "premium" || !/^QA-[a-f0-9-]{36}$/.test(record.ref) ||
      offer?.amountThb !== 2999 ||
      !(offer.totalYears === 2 || (offer.totalYears === undefined && offer.total === "รวม 2 ปี"))) return null;
  return {amountThb:offer.amountThb, totalYears:2};
}

export function premiumCheckoutSandbox(store, accountKey, record, scenario = "before") {
  if (!/^[a-f0-9]{64}$/.test(accountKey || "") || !checkoutPremiumOffer(record) || !verifyCases.has(scenario)) return null;
  // Preserve the original checkout settlement. The after-cutoff fixture has its own namespace.
  const key = `official-verify-qa/premium/checkout/v1/${accountKey}`;
  return createSandbox(store, scenario === "after" ? key + "/after" : key,
    `QA-PREMIUM-${accountKey}`, record.ref, scenario, checkoutPremiumOffer(record));
}

function createSandbox(store, key, memberId, paymentRef, scenario, checkoutOffer = null) {
  const read = async name => {
    const row = await store.get(key + "/" + name);
    return row ? JSON.parse(await row.text()) : null;
  };
  const write = (name,value) => store.put(key + "/" + name, JSON.stringify(value), onlyNew);

  async function start() {
    await write("payment",{
      memberId, paymentRef, type:"signup", tier:"premium", ...(checkoutOffer ? {checkoutOffer} : {}),
      paidAt:PHASE2_CONFIRMED_BEFORE_MS - 60_000, authority:sandbox,
    });
  }

  async function confirm() {
    const payment = await read("payment");
    if (!payment || payment.authority !== sandbox || payment.memberId !== memberId ||
        payment.type !== "signup" || payment.tier !== "premium" || payment.paymentRef !== paymentRef ||
        (checkoutOffer && (payment.checkoutOffer?.amountThb !== checkoutOffer.amountThb ||
          payment.checkoutOffer?.totalYears !== checkoutOffer.totalYears))) return false;
    const previous = await read("settlement");
    if (previous) {
      if (previous.audit.paymentRef !== paymentRef) return false;
      await write("replay",{receiptId:previous.audit.id});
      return true;
    }
    const confirmedAt = PHASE2_CONFIRMED_BEFORE_MS + verifyCases.get(scenario);
    const expiry = new Date(payment.paidAt);
    expiry.setUTCFullYear(expiry.getUTCFullYear() + 2);
    const baseExpiry = expiry.toISOString();
    const entitlementId = payment.paymentRef;
    const audit = {
      id:`QA-VERIFY-${crypto.randomUUID()}`,
      authority:sandbox, memberId, paymentRef:payment.paymentRef, entitlementId,
      status:"verified", confirmedAt,
    };
    const plan = previewPremium90({
      memberId, memberState:"premium", grantState:"absent",
      evidence:[{memberId:audit.memberId, paymentRef:audit.paymentRef, action:payment.type, tier:payment.tier,
        disposition:"confirmed", authoritative:true, provenPaidLowerBoundAt:iso(payment.paidAt),
        earliestProvenConfirmedAt:iso(audit.confirmedAt)}],
      entitlement:{id:entitlementId, memberId, tier:"premium", uniqueCurrentTerm:true, revision:"qa-verify-v1", expireAt:baseExpiry},
    });
    const expected = confirmedAt < PHASE2_CONFIRMED_BEFORE_MS ? "preview" : "review";
    if (plan.status !== expected) throw new Error("Unexpected sandbox policy result");
    // A single create-if-absent commit binds verified proof, grant and effective
    // expiry. The winner survives retries and parallel confirmations unchanged.
    const saved = await write("settlement",{
      audit,
      ...(checkoutOffer ? {checkoutOffer} : {}),
      grant:plan.days ? {key:plan.grantKey, days:plan.days} : null,
      term:{id:entitlementId,baseExpiry,effectiveExpiry:plan.after ?? baseExpiry},
    });
    if (!saved) {
      const winner = await read("settlement");
      if (!winner || winner.audit.paymentRef !== paymentRef) throw new Error("Sandbox settlement unavailable");
      await write("replay",{receiptId:winner.audit.id});
    }
    return true;
  }

  async function status() {
    const saved = await read("settlement");
    if (!saved || saved.audit.paymentRef !== paymentRef ||
        (checkoutOffer && (saved.checkoutOffer?.amountThb !== checkoutOffer.amountThb ||
          saved.checkoutOffer?.totalYears !== checkoutOffer.totalYears))) return null;
    const replay = await read("replay");
    // Legacy QA rows used the payment reference as the entitlement ID in the policy.
    const entitlementId = saved.audit.entitlementId ?? saved.audit.paymentRef;
    const termId = saved.term.id ?? saved.audit.paymentRef;
    if (entitlementId !== termId || termId !== paymentRef) return null;
    return {...saved, audit:{...saved.audit, entitlementId}, term:{...saved.term, id:termId},
      replayed:replay?.receiptId === saved.audit.id};
  }

  return {start, confirm, status, pending:async()=>Boolean(await read("payment"))};
}
