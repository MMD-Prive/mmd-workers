import { modelJobLabels } from "../shared/model-job-labels.mjs";
import { customerChoiceTerms, customerDepositChoiceTerms, customerDepositChoiceOptions } from "./customer-choice-terms.js";
import { CURATED_DEPOSIT_POLICY, readCuratedPaymentTerms, hasFinishedCuratedWork } from "../shared/curated-payment-terms.mjs";
import { privateThirtyPercentDeposit } from "../shared/sigil-deposit-start.mjs";
import { acceptedPrices, priceHasEnded } from "../shared/membership-promotions.mjs";
import { WEB_MEMBERSHIP_CLOSES_AT, isWebMembershipNote, webMembershipOrder } from "../shared/web-membership-order.mjs";
import { paymentPrices, paymentRenewalApproval } from "./membership-promotions-read.js";
import { ownerRenewalApprovalId } from "../shared/owner-renewal-approval.mjs";
import { getPublicMembershipPackage } from "../shared/payment-intelligence.mjs";
import { isPublicRenewalPrice, publicRenewalPackage } from "../shared/public-renewal.mjs";
import { hasLegacyLiffSignupRenewalAmount, isLiffSignupSessionId, isPrivateLiffSignupPayment } from "../shared/private-liff-signup-payment.mjs";
import { verifyConfirmToken } from "./index.js";
import { modelLinkReplaced, supersededModelConfirmation } from "../shared/model-link-currency.mjs";
import { stablePaymentRef } from "./unified-payment-proof.js";
import { confirmationRevision } from "../shared/confirmation-revision.mjs";
import { formulaValue, httpError } from "./lib/payment-primitives.js";
import { readVerifiedSessionBalance, shouldResolveCustomerBalance, customerBalanceProjection } from "./verified-session-balance.js";
import { confirmationWorkLane, customerBillingBreakdown } from "./confirmation-customer-presentation.js";
import { withPaymentEvidenceLock } from "../shared/canonical-payment-evidence.mjs";
export { formulaValue, httpError };

const AIRTABLE_API = "https://api.airtable.com/v0";
export const CONFIRM_DETAILS_PATH = "/v1/confirm/details";
export const CUSTOMER_PAYMENT_CHOICE_PATH = "/v1/confirm/payment-choice";

export const SESSION_FIELDS = Object.freeze({
  sessionId: "fldLTq2kZbyRv22IA",
  sessionStatus: "fldmwuvOaiCFdzzRa",
  createdAt: "flduULqxy2FIuJuaf",
  amountThb: "fldhwC79ndbnEXSZz",
  customerAmountDueThb: "fldvJowquu8RrsOMc",
  paymentRef: "fldojgjSQLaO0uQLX",
  paymentStatus: "fldTY5lE6m0kQf72n",
  clientName: "fldMvnQ0BzDfHUYjT",
  modelName: "flddVz6eoWRHrzIQr",
  jobType: "fldjK3U9bghnj7xUe",
  jobDate: "fldpnqoIsUMfN7y3c",
  startTime: "fldBeG0FkWwa8kgnp",
  endTime: "fldiDSz0wW9Ct9I3P",
  locationName: "fldIiRpaxoafjTkFt",
  googleMapUrl: "fldoUDQ8sH93idPx0",
  note: "fldEcDkF7CH9VixWM",
  notes: "fldwl9Gs5tYlXG5ls",
  payModelThb: "fldlTO5aNfqUmlNWm",
  modelAckAt: "fldFgkHXivIAThfDz",
});

// The model view carries what the model needs to acknowledge and prepare for the
// job: the client's display name (models address the client by name), date, time,
// location/brief, acknowledgement state and the model's OWN payout. Payment
// identifiers/state and customer amounts/rates stay owner/admin-side.
// Explicit audience allowlist: future customer billing fields must never reach
// the model merely because another property was added to the common projection.
const MODEL_COMMON_KEYS = Object.freeze([
  "confirmation_revision", "confirmation_revision_required", "confirmation_change_pending",
  "ok", "authority", "schema", "role", "session_id", "session_status",
  "client_name", "model_name", "job_type", "model_work_lane", "neutral",
  "job_date", "start_time", "end_time", "location_name", "google_map_url", "vip_detail", "created_at",
]);

const PAYMENT_FIELDS = Object.freeze({
  paymentRef: "fldOO6SY49iDw8VBZ",
  amountThb: "fldvCSwrUW8OMAooS",
  paymentStatus: "fldEJ1hmm7KwWuI6q",
  paymentMethod: "fldsblzIn0wzan3c9",
  paymentType: "fld1YPQ8j1CLxYeZ7",
  intentStatus: "fld04fr3bRJTohO6y",
  verificationStatus: "fldJ7a0Ube9F0bmRy",
  promptPayUrl: "fld8DEjbUmrzMWcNg",
  sessionId: "fld2wdhBvc8xrV6y5",
  paymentStage: "fldrr9g8ZZjqAbdKQ",
});

export function isConfirmationDetailsRequest(path, method) {
  const normalized = String(path || "/").replace(/\/{2,}/g, "/").replace(/\/+$/g, "") || "/";
  const verb = String(method || "GET").toUpperCase();
  return normalized === CONFIRM_DETAILS_PATH && (verb === "POST" || verb === "OPTIONS");
}

export async function handleConfirmationDetails(request, env = {}) {
  if (request.method.toUpperCase() === "OPTIONS") {
    return withCors(request, env, new Response(null, { status: 204 }));
  }
  if (request.method.toUpperCase() !== "POST") {
    return withCors(request, env, json({ ok: false, error: "method_not_allowed" }, 405));
  }
  if (!isAllowedOrigin(request, env)) {
    return withCors(request, env, json({ ok: false, error: "origin_not_allowed" }, 403));
  }

  const body = await request.json().catch(() => null);
  const token = clean(body?.t || body?.token, 12000);
  const expectedRole = clean(body?.expected_role || body?.role, 40).toLowerCase();
  if (!token) return withCors(request, env, json({ ok: false, error: "confirmation_token_required" }, 400));
  if (!["customer", "model"].includes(expectedRole)) {
    return withCors(request, env, json({ ok: false, error: "expected_role_required" }, 400));
  }

  try {
    const claims = await verifyConfirmToken(env, token, { expectedRole });
    if (expectedRole === "customer" && claims.payment_type === "membership" && isLiffSignupSessionId(claims.session_id)) {
      const order = await findPayment(env, claims.payment_ref, claims.session_id);
      const fields = order?.fields || {};
      const packageCode = text(fields.fldfyHYVrzbGPvMJR, 80).toLowerCase();
      if (text(fields[PAYMENT_FIELDS.paymentStatus], 80).toLowerCase() === "pending"
        && isPrivateLiffSignupPayment({
          sessionId: claims.session_id,
          stage: text(fields[PAYMENT_FIELDS.paymentStage], 80).toLowerCase(),
          packageCode,
          notes: fields.fldjsZIKoJPawlb2u,
        })
        && hasLegacyLiffSignupRenewalAmount(packageCode, numberOrNull(fields[PAYMENT_FIELDS.amountThb]))) {
        // Payment instructions use this exact read path. Return no amount,
        // bank data, or QR for an old, underpriced signup reference.
        return withCors(request, env, json({
          ok: false,
          error: "liff_signup_legacy_amount_requires_review",
          authority: "payments-worker",
        }, 409));
      }
    }
    const session = await findSession(env, claims.session_id);
    if (!session?.id && expectedRole === "customer" && claims.payment_type === "membership") {
      const details = await membershipOrderDetails(env, claims);
      if (details) return withCors(request, env, json(details));
    }
    if (!session?.id) return withCors(request, env, json({ ok: false, error: "session_not_found" }, 404));

    const fields = session.fields || {};
    const sessionPaymentRef = text(fields[field(env.AT_SESSIONS__PAYMENT_REF, SESSION_FIELDS.paymentRef)], 200);
    const finalPaymentRef = await stablePaymentRef(claims.session_id, "final");
    if (sessionPaymentRef && !new Set([text(claims.payment_ref, 200), finalPaymentRef]).has(sessionPaymentRef)) {
      return withCors(request, env, json({ ok: false, error: "confirmation_session_mismatch" }, 409));
    }
    if (modelLinkReplaced(fields, claims) || supersededModelConfirmation(fields, claims, token)) {
      return withCors(request, env, json({ ok: false, error: "confirmation_token_not_active" }, 401));
    }

    const note = clean(fields[SESSION_FIELDS.note] || fields[SESSION_FIELDS.notes], 8000);
    const pricing = parseMarkedJson(note, "SIGIL Pricing v1");
    const curatedTerms = customerChoiceTerms(fields, env);
    const jobFormat = text(fields[SESSION_FIELDS.jobType], 180);
    const workLane = confirmationWorkLane(fields, jobFormat, env);
    const customerWorkLane = curatedTerms || (!workLane && pricing?.deposit_policy === "public_model_v1") ? "public_model" : workLane;
    const vip = parseMarkedJson(note, "SIGIL VIP Detail v1");
    const servicePricing = parseMarkedJson(note, "MMD SERVICE PRICING v1");
    const modelRateBreakdown = parseMarkedJson(note, "MMD MODEL PAYOUT BREAKDOWN v1");
    const modelPricing = modelRateBreakdown || servicePricing;
    const common = {
      ...await confirmationRevision(env, session, claims.session_id),
      ok: true,
      authority: "payments-worker",
      schema: "confirmation_details_v1",
      role: expectedRole,
      session_id: text(claims.session_id, 200),
      payment_ref: text(claims.payment_ref, 200),
      payment_type: text(claims.payment_type, 80),
      session_status: text(fields[SESSION_FIELDS.sessionStatus], 120),
      payment_status: text(fields[field(env.AT_SESSIONS__PAYMENT_STATUS, SESSION_FIELDS.paymentStatus)], 120),
      client_name: text(fields[SESSION_FIELDS.clientName], 240),
      model_name: text(fields[SESSION_FIELDS.modelName], 240),
      job_type: modelJobType(text(fields[SESSION_FIELDS.jobType], 240), note, modelPricing),
      model_work_lane: customerWorkLane,
      neutral: claims.neutral === true,
      job_date: text(fields[SESSION_FIELDS.jobDate], 120),
      start_time: text(fields[SESSION_FIELDS.startTime], 120),
      end_time: text(fields[SESSION_FIELDS.endTime], 120),
      location_name: text(fields[SESSION_FIELDS.locationName], 360),
      google_map_url: safeUrl(fields[SESSION_FIELDS.googleMapUrl]),
      vip_detail: text(vip?.vip_detail, 240) || null,
      created_at: text(fields[SESSION_FIELDS.createdAt], 120),
    };

    if (expectedRole === "customer") {
      const net = numberOrNull(fields[field(env.AT_SESSIONS__AMOUNT_THB, SESSION_FIELDS.amountThb)]);
      let safePricing = customerPricing(pricing, net);
      let paymentRecord = null;
      let proofRecord = null;
      let activePaymentRef = text(claims.payment_ref, 200);
      try {
        const finalPayment = await findPayment(env, finalPaymentRef, claims.session_id);
        if (finalPayment?.id) {
          paymentRecord = finalPayment;
          activePaymentRef = finalPaymentRef;
        } else {
          paymentRecord = await findPayment(env, claims.payment_ref, claims.session_id);
        }
      } catch (error) { throw error; }
      let balanceProjection = null;
      if (shouldResolveCustomerBalance(paymentRecord, env)) {
        const summary = await readVerifiedSessionBalance(env, session);
        balanceProjection = customerBalanceProjection(summary, paymentRecord, finalPaymentRef, env);
        activePaymentRef = balanceProjection.payment_ref;
        paymentRecord = balanceProjection.paymentRecord;
        safePricing = {
          ...safePricing,
          net_price_thb: summary.total_amount_thb,
          deposit_received_thb: summary.verified_deposit_thb,
          balance_thb: summary.remaining_amount_thb,
        };
      }
      // A failed proof lookup must not reopen either an initial deposit or a
      // balance that may already have evidence awaiting review.
      proofRecord = await findProofEvidence(env, activePaymentRef);
      const customerAmountDue = numberOrNull(fields[SESSION_FIELDS.customerAmountDueThb]);
      const display = customerPaymentDisplay({
        paymentRecord, pricing: safePricing, customerAmountDue,
        claimedPaymentType: claims.payment_type,
        sessionPaymentStatus: common.payment_status,
        paymentRef: activePaymentRef, proofRecord,
      });
      if (balanceProjection) Object.assign(display, {
        stage: balanceProjection.payment_type,
        amount_due_thb: balanceProjection.amount_due_thb,
        verified: balanceProjection.verified,
        // Payment Instructions generates the current amount QR, not an old stored QR.
        qr_url: null,
      });
      else if (snapshotClaimsDepositReceived(pricing)) {
        // Pricing notes are snapshots, not evidence that money was received.
        // Reconcile a claimed deposit against the Payments ledger before
        // showing customer-facing paid/balance amounts.
        const summary = await readVerifiedSessionBalance(env, session);
        if (summary.verified_deposit_thb > 0) {
          balanceProjection = customerBalanceProjection(summary, paymentRecord, finalPaymentRef, env);
          activePaymentRef = balanceProjection.payment_ref;
          paymentRecord = balanceProjection.paymentRecord;
          safePricing = {
            ...safePricing,
            net_price_thb: summary.total_amount_thb,
            deposit_received_thb: summary.verified_deposit_thb,
            balance_thb: summary.remaining_amount_thb,
          };
          Object.assign(display, {
            stage: balanceProjection.payment_type,
            amount_due_thb: balanceProjection.amount_due_thb,
            verified: balanceProjection.verified,
            qr_url: null,
          });
        } else {
          safePricing = {
            ...safePricing,
            deposit_received_thb: 0,
            balance_thb: summary.remaining_amount_thb,
          };
          if (paymentRecord) {
            display.stage = "deposit";
            display.amount_due_thb = numberOrNull(safePricing.deposit_due_thb) ?? customerAmountDue;
            display.verified = false;
            // Do not show a QR that may encode a stale pre-discount amount.
            display.qr_url = null;
          }
        }
      }
      const chosenDeposit = balanceProjection ? null : chosenCustomerDepositAmount(paymentRecord, safePricing);
      if (chosenDeposit) {
        safePricing = {
          ...safePricing,
          deposit_due_thb: chosenDeposit,
          balance_thb: (numberOrNull(safePricing.net_price_thb) ?? net) - chosenDeposit,
        };
      }
      const paymentNote = paymentRecord?.fields?.[field(env.AT_PAYMENTS__NOTES, "fldjsZIKoJPawlb2u")];
      const selectedFull = display.stage === "full" && claims.payment_type === "deposit" &&
        activePaymentRef === claims.payment_ref && sessionPaymentRef === claims.payment_ref &&
        customerWorkLane === "public_model" && curatedTerms?.deposit_amount_thb > 0 &&
        parseMarkedJson(paymentNote, "MMD Customer Payment Choice v1")?.choice === "full";
      if (curatedTerms?.balance_due_when === "after_work" && display.stage !== "deposit" && !selectedFull &&
          !hasFinishedCuratedWork(fields, env) && !display.verified) {
        display.accepting_payment = false;
        display.collection_pending = true;
      }
      // The original signed token is intentionally opaque and reusable: details
      // and Payment Instructions resolve its current stage from verified money.
      // Never pass an amount or a replacement payment reference in browser query.
      display.liff_url = ['deposit', 'full', 'final', 'balance'].includes(display.stage)
        && display.amount_due_thb > 0 && display.accepting_payment !== false && !display.verified && !display.proof_received
        ? `https://miniapp.line.me/2010830159-0n1O3ANK?t=${encodeURIComponent(token)}` : null;
      const depositDue = privateThirtyPercentDeposit(fields);
      return withCors(request, env, json({
        ...common,
        package_code: text(fields[field(env.AT_SESSIONS__PACKAGE_CODE, "fldp6xNSvxDh5pjR9")], 120),
        payment_ref: activePaymentRef,
        amount_thb: net,
        pricing: safePricing,
        ...(jobFormat && common.model_work_lane ? {
          job_summary: {
            format: jobFormat,
            options: serviceOptions("", servicePricing).filter(option => option !== "other"),
          },
        } : {}),
        ...(curatedTerms ? { curated_payment_terms: curatedTerms } : {}),
        ...(depositDue ? {
          deposit_ready_for_confirmation:
            (balanceProjection?.summary.verified_deposit_thb ?? 0) >= depositDue,
        } : {}),
        billing: customerBillingBreakdown(pricing, balanceProjection?.summary.total_amount_thb ?? net,
          fields['fld703jI4zQ0CYMHh'] ?? fields.travel_fee_thb, servicePricing, common.job_type),
        payment_type: balanceProjection?.payment_type || common.payment_type,
        ...(balanceProjection ? { balance_summary: balanceProjection.summary } : {}),
        payment: display,
      }));
    }

    const modelPayout = numberOrNull(fields[SESSION_FIELDS.payModelThb]);
    const modelRemark = parseMarkedJson(note, "MMD Model Remark v1");
    const modelCommon = Object.fromEntries(MODEL_COMMON_KEYS.map(key => [key, common[key]]));
    modelCommon.job_type = modelJobType(common.job_type, note, modelPricing);
    const names = {...modelCommon};
    for (const suffix of ["TH","EN"]) {
      const lang = suffix.toLowerCase();
      const type = env["AT_SESSIONS__JOB_TYPE_"+suffix];
      const place = env["AT_SESSIONS__LOCATION_NAME_"+suffix];
      if (type && typeof fields[type] === "string" && fields[type].trim())
        names["job_type_"+lang] = modelJobType(fields[type], note, modelPricing);
      if (place) names["location_name_"+lang] = fields[place];
    }
    Object.assign(modelCommon, modelJobLabels(names));
    const modelAcknowledgedAt = text(fields[field(env.AT_SESSIONS__MODEL_ACK_AT, SESSION_FIELDS.modelAckAt)], 200) || null;
    return withCors(request, env, json({
      ...modelCommon,
      model_acknowledged_at: modelAcknowledgedAt,
      already_confirmed: Boolean(modelAcknowledgedAt),
      model_payout_thb: modelPayout,
      model_payout_breakdown: modelPayoutBreakdown(modelPricing, modelPayout, common.job_type),
      model_remark: text(modelRemark?.text, 2000) || null,
      model_meeting_point: text(modelRemark?.meeting_point, 500) || null,
      amount_scope: "model_payout",
      // Partner-issued links render without MMD branding (signed claim, not a query flag).
      neutral: claims.neutral === true,
      issued_via: claims.via === "partner" ? "partner" : null,
    }));
  } catch (error) {
    return withCors(request, env, json({
      ok: false,
      error: clean(error?.message || "confirmation_details_failed", 200),
    }, errorStatus(error)));
  }
}

function modelJobType(jobType, note, servicePricing) {
  const options = serviceOptions(note, servicePricing);
  if (!options.length) return text(jobType, 240);
  const parts = text(jobType, 240).split(/[:+,|]/).map((part) => part.trim()).filter(Boolean);
  const existing = new Set(parts.map((part) => part.toLowerCase()));
  for (const option of options) if (!existing.has(option)) parts.push(option);
  return parts.join(":");
}
function serviceOptions(note, servicePricing) {
  const allowed = new Set(["mk", "burn", "kiss", "live", "group", "gg", "pk", "other"]);
  const fromSnapshot = Array.isArray(servicePricing?.addons) ? servicePricing.addons.map((item) => String(item?.option || "").toLowerCase()) : [];
  const optionLine = String(note || "").match(/(?:^|[|\n])\s*options\s+([a-z, _-]+)/i)?.[1] || "";
  return [...new Set([...fromSnapshot, ...optionLine.split(/[,_\s]+/).map((item) => item.toLowerCase())])].filter((item) => allowed.has(item));
}
function modelPayoutBreakdown(servicePricing, modelPayout, jobType) {
  if (!servicePricing || !Array.isArray(servicePricing.addons) || modelPayout === null) return null;
  const base = numberOrNull(servicePricing.model_base_payout_thb);
  const baseLine = modelPayoutLine(base, servicePricing.model_standard_base_rate_thb, servicePricing.model_base_job_adjustment_thb);
  if (baseLine && servicePricing.model_base_adjustment_type) Object.assign(baseLine, {
    adjustment_type: servicePricing.model_base_adjustment_type || "amount",
    adjustment_value: numberOrNull(servicePricing.model_base_adjustment_value),
    adjustment_reason: text(servicePricing.model_base_adjustment_reason, 200) || null,
  });
  const additions = servicePricing.addons.map((item) => ({
    option: String(item?.option || "").toLowerCase(),
    label: item?.option === "other" ? text(item.label, 40) : String(item?.option || "").toUpperCase(),
    ...modelPayoutLine(item?.model_payout_thb, item?.model_standard_rate_thb, item?.model_job_adjustment_thb),
    ...(item?.model_adjustment_type ? {adjustment_type: item.model_adjustment_type,
      adjustment_value: numberOrNull(item.model_adjustment_value),
      adjustment_reason: text(item.model_adjustment_reason, 200) || null} : {}),
  }));
  const total = numberOrNull(servicePricing.model_total_payout_thb);
  const promotionShare = numberOrNull(servicePricing.discount?.model_share_thb) || 0;
  const modelTravel = numberOrNull(servicePricing.model_travel_fee_thb) || 0;
  const allowed = new Set(["mk", "burn", "kiss", "live", "group", "gg", "pk", "other"]);
  if (baseLine === null || base <= 0 || additions.some((item) => !allowed.has(item.option) || !item.label || !Number.isFinite(item.amount_thb) || item.amount_thb < 0)
    || !Number.isFinite(total) || Math.abs(base + additions.reduce((sum, item) => sum + item.amount_thb, 0) - promotionShare + modelTravel - total) > 0.01
    || Math.abs(total - modelPayout) > 0.01) return null;
  const parts = text(jobType, 240).split(/[:+,|]/).map((part) => part.trim()).filter(Boolean);
  const baseLabel = parts.find((part) => ["pn", "vip"].includes(part.toLowerCase())) || parts.filter((part) => !allowed.has(part.toLowerCase())).at(-1) || "งานหลัก";
  const lines = [{ label: text(baseLabel, 40).toUpperCase(), ...baseLine },
    ...additions.filter((item) => item.amount_thb > 0).map(({ option, ...line }) => line)];
  let remainingShare = promotionShare;
  for (const line of lines) {
    const share = Math.min(line.amount_thb, remainingShare);
    if (share > 0) {
      line.discount_share_thb = share;
      line.discount_reason = text(servicePricing.discount?.reason, 200) || null;
      line.amount_thb = Math.round((line.amount_thb - share) * 100) / 100;
      remainingShare = Math.round((remainingShare - share) * 100) / 100;
    }
  }
  if (remainingShare > 0) return null;
  if (modelTravel > 0) lines.push({ label: "Travel", amount_thb: modelTravel });
  return lines;
}

function modelPayoutLine(amountValue, standardValue, adjustmentValue) {
  const amount_thb = numberOrNull(amountValue);
  const standard_amount_thb = numberOrNull(standardValue);
  const job_adjustment_thb = numberOrNull(adjustmentValue);
  if (amount_thb === null || amount_thb < 0) return null;
  if (standard_amount_thb === null && job_adjustment_thb === null) return { amount_thb };
  if (standard_amount_thb === null || standard_amount_thb < 0 || job_adjustment_thb === null
    || Math.abs(standard_amount_thb + job_adjustment_thb - amount_thb) > 0.01) return null;
  return { amount_thb, standard_amount_thb, job_adjustment_thb };
}

function customerPricing(raw, netFallback) {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const full = numberOrNull(source.full_price_thb);
  const discount = numberOrNull(source.discount_thb);
  const net = numberOrNull(source.net_price_thb) ?? netFallback;
  const basis = numberOrNull(source.deposit_basis_thb) ?? full;
  return {
    full_price_thb: full,
    discount_mode: text(source.discount_mode, 40) || "none",
    discount_percent: numberOrNull(source.discount_percent),
    discount_thb: discount,
    discount_kind: ["coupon", "discount", "promotion", "special_price"].includes(text(source.discount_kind, 40)) ? text(source.discount_kind, 40) : null,
    discount_reason: text(source.discount_reason, 120) || null,
    discount_basis_thb: numberOrNull(source.discount_basis_thb),
    discount_rounding: text(source.discount_rounding, 40) || null,
    net_price_thb: net,
    ...(["private_model_v1", "private_model_v2", "public_model_v1", CURATED_DEPOSIT_POLICY].includes(source.deposit_policy) ? { deposit_policy: source.deposit_policy, deposit_requested_percent: numberOrNull(source.deposit_requested_percent) } : {}),
    deposit_basis_thb: basis,
    deposit_percent: numberOrNull(source.deposit_percent),
    deposit_due_thb: numberOrNull(source.deposit_due_thb),
    deposit_received_thb: numberOrNull(source.deposit_received_thb),
    balance_thb: numberOrNull(source.balance_thb),
  };
}

function snapshotClaimsDepositReceived(pricing) {
  return (numberOrNull(pricing?.deposit_received_thb) || 0) > 0;
}

// Exact signed payment subject for Black Card preferences. No Session status or
// pricing snapshot can stand in for provider/Official Verify or received proof.
export async function readConfirmationPaymentEvidence(env, claims) {
  const record = await findPayment(env, claims.payment_ref, claims.session_id);
  if (!record) return { verified: false, proof_received: false, closed: false };
  const fields = record.fields || {};
  const closed = [fields[PAYMENT_FIELDS.paymentStatus], fields[PAYMENT_FIELDS.verificationStatus], fields[PAYMENT_FIELDS.intentStatus]]
    .some(value => ["cancelled", "canceled", "expired", "refunded", "reversed", "void", "failed", "rejected", "chargeback", "disputed"].includes(text(value, 80).toLowerCase()));
  if (closed) return { verified: false, proof_received: false, closed: true };
  // Payment Status alone can be a legacy/manual summary. Official/provider
  // verification must be present in the canonical verification field.
  const verified = ["verified", "approved"].includes(text(fields[PAYMENT_FIELDS.verificationStatus], 80).toLowerCase());
  if (verified) return { verified: true, proof_received: false, closed: false };
  if (isProofReceived(fields[PAYMENT_FIELDS.intentStatus])) return { verified: false, proof_received: true, closed: false };
  const proof = await findProofEvidence(env, claims.payment_ref);
  const proofMatches = proof?.fields?.payment_ref === claims.payment_ref && Boolean(text(proof?.fields?.status, 80));
  return {
    closed,
    verified: false,
    proof_received: Boolean(proofMatches && isProofEvidenceRecord(proof)),
  };
}

async function membershipOrderDetails(env, claims) {
  const sid = claims.session_id;
  const publicOrder = /^publicmem_(mmd_member|elite)_[a-f0-9]{24}$/.exec(sid);
  const renewal = /^liffrenew_(standard|premium)_[a-f0-9]{24}$/.exec(sid)?.[1];
  const publicRenewal = publicRenewalPackage(sid), ownerRenewal = ownerRenewalApprovalId(sid);
  const web = webMembershipOrder(sid);
  if (!web && !publicOrder && !renewal && !publicRenewal && !ownerRenewal && !isLiffSignupSessionId(sid)) return null;
  if (claims.payment_ref !== await stablePaymentRef(sid, "membership")) return null;
  const order = await findPayment(env, claims.payment_ref, sid);
  if (!order) return null;
  const fields = order.fields;
  const packageCode = text(fields.fldfyHYVrzbGPvMJR, 80).toLowerCase();
  const stage = text(fields[PAYMENT_FIELDS.paymentStage], 80);
  const notes = text(fields.fldjsZIKoJPawlb2u, 2000);
  if (stage !== "membership") return null;
  let expected, prices = [], audience = "signup";
  if (web) {
    if (web.package_code !== packageCode || !isWebMembershipNote(web, notes)) return null;
    audience = web.audience;
    prices = await paymentPrices(env);
    expected = acceptedPrices(prices, audience, packageCode);
  } else if (publicOrder) {
    if (publicOrder[1] !== packageCode || notes !== "source=public_membership;official_verify_required=true") return null;
    if (publicOrder[1] === "mmd_member") prices = await paymentPrices(env);
    expected = publicOrder[1] === "mmd_member" ? acceptedPrices(prices, audience, packageCode) : new Set([getPublicMembershipPackage(packageCode)?.amount_thb]);
  } else if (renewal) {
    // The renewal card sells at the renewal price, or at the signup price when its own note says so.
    const rule = /^source=line_liff;intent=renew;requested_stage=renewal;renewal_price_rule=([a-z0-9_]+)(?:;|$)/.exec(notes)?.[1];
    if (renewal !== packageCode || !rule) return null;
    if (rule !== `signup_terms_${renewal}`) audience = "renewal";
    prices = await paymentPrices(env);
    expected = acceptedPrices(prices, audience, packageCode);
  } else if (publicRenewal) {
    if (publicRenewal !== packageCode || !/^source=line_liff;intent=renew;requested_stage=renewal(?:;|$)/.test(notes)) return null;
    expected = { has: amount => isPublicRenewalPrice(publicRenewal, amount) };
  } else if (ownerRenewal) {
    // The owner's link shows a way to pay only while its approval is current.
    const approval = await paymentRenewalApproval(env, { sessionId: sid, packageCode });
    if (!packageCode || !approval) throw httpError(409, "owner_renewal_approval_required");
    expected = new Set([approval.amount_thb]);
  } else {
    if (!isPrivateLiffSignupPayment({sessionId: sid, stage, packageCode, notes})) return null;
    prices = await paymentPrices(env);
    expected = acceptedPrices(prices, audience, packageCode);
  }
  const amount = numberOrNull(fields[PAYMENT_FIELDS.amountThb]);
  if (!expected.has(amount)) throw httpError(409, "membership_order_amount_requires_review");
  const proof = await findProofEvidence(env, claims.payment_ref);
  const payment = customerPaymentDisplay({paymentRecord: order, proofRecord: proof,
    customerAmountDue: amount, claimedPaymentType: stage, paymentRef: claims.payment_ref});
  // A renewal order is saved with these states blank, so that opening it again never resets a paid one.
  const open = (name, value) => { const state = text(fields[name], 80).toLowerCase(); return state === value || Boolean(renewal || publicRenewal) && !state; };
  payment.accepting_payment = open(PAYMENT_FIELDS.paymentStatus, "pending")
    && open(PAYMENT_FIELDS.intentStatus, "pending confirmation")
    && open(PAYMENT_FIELDS.verificationStatus, "pending_review")
    && !proof && !payment.proof_received && !payment.verified;
  if (payment.accepting_payment && priceHasEnded(prices, audience, packageCode, amount)) {
    payment.accepting_payment = false;
    payment.price_ended = true;
  }
  if (web && Date.now() >= Date.parse(WEB_MEMBERSHIP_CLOSES_AT)) payment.accepting_payment = false;
  return {ok: true, authority: "payments-worker", schema: "confirmation_details_v1", role: "customer",
    session_id: sid, payment_ref: claims.payment_ref, package_code: packageCode, payment_type: stage,
    amount_thb: amount, payment};
}

function customerPaymentDisplay({ paymentRecord, proofRecord, pricing, customerAmountDue, claimedPaymentType, sessionPaymentStatus, paymentRef }) {
  const fields = paymentRecord?.fields || {};
  const storedStage = normalizePaymentStage(fields[PAYMENT_FIELDS.paymentStage] || fields[PAYMENT_FIELDS.paymentType]);
  const claimedStage = normalizePaymentStage(claimedPaymentType);
  let stage = storedStage;
  let amountDue = null;

  if (storedStage) {
    amountDue = chosenCustomerDepositAmount(paymentRecord, pricing) ?? paymentAmountDue(storedStage, pricing, customerAmountDue);
  } else if (customerAmountDue !== null) {
    amountDue = customerAmountDue;
  } else {
    stage = claimedStage;
    amountDue = paymentAmountDue(claimedStage, pricing, null);
  }

  const method = text(fields[PAYMENT_FIELDS.paymentMethod], 80).toLowerCase() || (safeUrl(fields[PAYMENT_FIELDS.promptPayUrl]) ? "promptpay" : null);
  const promptPayUrl = safeUrl(fields[PAYMENT_FIELDS.promptPayUrl]) || null;
  const verified = isVerifiedPayment(
    fields[PAYMENT_FIELDS.verificationStatus],
    fields[PAYMENT_FIELDS.paymentStatus],
    sessionPaymentStatus,
  );
  // "pending_review" is also the default verification state for a newly-created
  // unpaid intent, so Verification Status alone must never imply that proof exists.
  // Payment Intent Status is the evidence-receipt signal.
  const proofReceived = isProofReceived(fields[PAYMENT_FIELDS.intentStatus]) || isProofEvidenceRecord(proofRecord);

  return {
    schema: "customer_payment_display_v1",
    stage: stage || null,
    method: method || null,
    amount_due_thb: amountDue,
    qr_url: promptPayUrl,
    proof_status_available: Boolean(text(paymentRef, 200)),
    proof_received: proofReceived,
    verified,
  };
}

// A customer-selected 30/50% deposit lives on the canonical Payment amount,
// recorded by the server-validated choice route. Anything outside the agreed
// deposit..net window falls back to the agreed deposit.
function chosenCustomerDepositAmount(paymentRecord, pricing) {
  const fields = paymentRecord?.fields || {};
  if (normalizePaymentStage(fields[PAYMENT_FIELDS.paymentStage] || fields[PAYMENT_FIELDS.paymentType]) !== "deposit") return null;
  const choice = parseMarkedJson(fields.fldjsZIKoJPawlb2u ?? fields.note ?? fields.notes, "MMD Customer Payment Choice v1")?.choice;
  if (choice !== "deposit_30" && choice !== "deposit_50") return null;
  const amount = numberOrNull(fields[PAYMENT_FIELDS.amountThb]);
  const floor = numberOrNull(pricing?.deposit_due_thb);
  const net = numberOrNull(pricing?.net_price_thb);
  return Number.isSafeInteger(amount) && floor > 0 && net > 0 && amount > floor && amount < net ? amount : null;
}

function paymentAmountDue(stage, pricing, customerAmountDue) {
  if (stage === 'membership') return customerAmountDue ?? numberOrNull(pricing?.net_price_thb);
  if (stage === "deposit") return numberOrNull(pricing?.deposit_due_thb) ?? customerAmountDue;
  if (stage === "balance" || stage === "final") return numberOrNull(pricing?.balance_thb) ?? customerAmountDue;
  if (stage === "full") return numberOrNull(pricing?.net_price_thb) ?? customerAmountDue;
  return customerAmountDue;
}

function normalizePaymentStage(value) {
  const raw = text(value, 80).toLowerCase().replace(/[\s_-]+/g, "");
  if (["deposit", "มัดจำ"].includes(raw)) return "deposit";
  if (["balance", "remaining", "remainder", "คงเหลือ"].includes(raw)) return "balance";
  if (["final", "finalpayment"].includes(raw)) return "final";
  if (["full", "fullpayment", "payinfull"].includes(raw)) return "full";
  if (raw === 'membership') return 'membership';
  return "";
}

function isVerifiedPayment(...values) {
  const accepted = new Set(["verified", "approved", "paid", "completed", "complete"]);
  return values.some((value) => accepted.has(text(value, 80).toLowerCase()));
}

function isProofReceived(...values) {
  const accepted = new Set([
    "evidence_received",
    "proof_received",
    "submitted",
    "pending_review",
    "reviewing",
    "manual_slip_evidence_received",
  ]);
  return values.some((value) => accepted.has(text(value, 80).toLowerCase().replace(/[\s-]+/g, "_")));
}

export function parseMarkedJson(note, label) {
  const source = String(note || "");
  const marker = `[${String(label)}]`;
  let searchEnd = source.length;

  while (searchEnd > 0) {
    const markerIndex = source.lastIndexOf(marker, searchEnd - 1);
    if (markerIndex < 0) return null;

    let start = markerIndex + marker.length;
    while (start < source.length && /\s/.test(source[start])) start += 1;
    if (source[start] !== "{") {
      searchEnd = markerIndex;
      continue;
    }

    let depth = 0;
    let inString = false;
    let escaped = false;
    let parsed = null;
    for (let i = start; i < source.length; i += 1) {
      const char = source[i];
      if (inString) {
        if (escaped) {
          escaped = false;
          continue;
        }
        if (char === "\\") {
          escaped = true;
          continue;
        }
        if (char === '"') inString = false;
        continue;
      }
      if (char === '"') {
        inString = true;
        continue;
      }
      if (char === "{") {
        depth += 1;
        continue;
      }
      if (char === "}") {
        depth -= 1;
        if (depth !== 0) continue;
        try {
          const candidate = JSON.parse(source.slice(start, i + 1));
          if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) parsed = candidate;
        } catch {}
        break;
      }
    }
    if (parsed) return parsed;
    searchEnd = markerIndex;
  }
  return null;
}

export async function findSession(env, sessionId) {
  const baseId = clean(env.AIRTABLE_BASE_ID, 100);
  const tableId = clean(env.AIRTABLE_TABLE_SESSIONS || "tblC98mKWbzmPuNzX", 100);
  const apiKey = clean(env.AIRTABLE_API_KEY, 5000);
  if (!baseId || !tableId || !apiKey) throw httpError(503, "airtable_not_ready");

  const formula = `{session_id}='${formulaValue(sessionId)}'`;
  const query = new URLSearchParams({
    maxRecords: "2",
    filterByFormula: formula,
    returnFieldsByFieldId: "true",
  });
  const req = new Request(`${AIRTABLE_API}/${baseId}/${encodeURIComponent(tableId)}?${query.toString()}`, {
    method: "GET",
    headers: { authorization: `Bearer ${apiKey}` },
  });
  const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(req) : await fetch(req);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw httpError(response.status >= 500 ? 503 : 500, "airtable_request_failed");
  const records = Array.isArray(data?.records) ? data.records : [];
  if (records.length > 1) throw httpError(409, "session_id_ambiguous");
  return records[0] || null;
}

// The original customer token remains valid when its verified deposit advances
// to an existing final bill. Reuse the same read-only balance authority as
// Details, without its display-only ambiguity check on supplemental proofs.
export async function readOriginalCheckoutFinalPayment(env, claims, paymentRef) {
  const sessionId = text(claims?.session_id, 200);
  const originalRef = text(claims?.payment_ref, 200);
  const finalRef = await stablePaymentRef(sessionId, "final");
  if (claims?.role !== "customer" || claims?.payment_type !== "deposit" || !originalRef ||
      text(paymentRef, 200) !== finalRef || originalRef === finalRef) {
    throw httpError(409, "confirmation_payment_ref_mismatch");
  }
  const session = await findSession(env, sessionId);
  if (!session?.id) throw httpError(404, "session_not_found");
  const fields = session.fields || {};
  const storedSessionId = text(fields[field(env.AT_SESSIONS__SESSION_ID, SESSION_FIELDS.sessionId)], 200);
  const sessionPaymentRef = text(fields[field(env.AT_SESSIONS__PAYMENT_REF, SESSION_FIELDS.paymentRef)], 200);
  if (storedSessionId !== sessionId || (sessionPaymentRef && !new Set([originalRef, finalRef]).has(sessionPaymentRef))) {
    throw httpError(409, "confirmation_session_mismatch");
  }
  const payment = await findPayment(env, finalRef, sessionId);
  if (!payment?.id) throw httpError(409, "canonical_payment_not_found");
  const summary = await readVerifiedSessionBalance(env, session);
  const current = customerBalanceProjection(summary, payment, finalRef, env);
  if (!(summary.verified_deposit_thb > 0) || current.payment_ref !== finalRef || current.payment_type !== "final") {
    throw httpError(409, "verified_deposit_required");
  }
  const terms = readCuratedPaymentTerms(fields);
  if (terms?.balance_due_when === "after_work" && !hasFinishedCuratedWork(fields, env) && !current.verified) {
    throw httpError(409, "payment_collection_pending");
  }
  return payment;
}

export function isCustomerPaymentChoiceRequest(path, method) {
  const normalized = String(path || "/").replace(/\/{2,}/g, "/").replace(/\/+$/g, "") || "/";
  return normalized === CUSTOMER_PAYMENT_CHOICE_PATH && ["POST", "OPTIONS"].includes(String(method || "GET").toUpperCase());
}

function choiceError(code, status = 409) {
  return httpError(status, code);
}

function paymentChoiceState(value) {
  return text(value, 100).toLowerCase().replace(/[\s-]+/g, "_");
}

// A customer may upgrade the agreed Public deposit to full payment
// only while the original signed checkout is still untouched. The token,
// canonical Session, agreed pricing and Payment ledger remain the authorities;
// the browser never supplies an amount.
async function readCuratedCustomerPaymentChoice(env, claims, paymentRef, { forProof = false } = {}) {
  const sessionId = text(claims?.session_id, 200);
  const originalRef = text(claims?.payment_ref, 200);
  if (claims?.role !== "customer" || normalizePaymentStage(claims?.payment_type) !== "deposit" ||
      !originalRef || originalRef !== text(paymentRef, 200)) {
    throw choiceError("confirmation_payment_stage_mismatch");
  }
  const session = await findSession(env, sessionId);
  if (!session?.id) throw choiceError("session_not_found", 404);
  const fields = session.fields || {};
  const storedSessionId = text(fields[field(env.AT_SESSIONS__SESSION_ID, SESSION_FIELDS.sessionId)], 200);
  const sessionPaymentRef = text(fields[field(env.AT_SESSIONS__PAYMENT_REF, SESSION_FIELDS.paymentRef)], 200);
  if (storedSessionId !== sessionId || sessionPaymentRef !== originalRef) {
    throw choiceError("confirmation_session_mismatch");
  }
  const lane = text(fields[field(env.AT_SESSIONS__MODEL_WORK_LANE, "fldzYGziqLqTQaoaK")] ?? fields.model_work_lane, 80).toLowerCase();
  const terms = customerDepositChoiceTerms(fields, env);
  const note = clean(fields[SESSION_FIELDS.note] || fields[SESSION_FIELDS.notes], 8000);
  const pricing = parseMarkedJson(note, "SIGIL Pricing v1");
  const total = numberOrNull(fields[field(env.AT_SESSIONS__AMOUNT_THB, SESSION_FIELDS.amountThb)]);
  const options = terms ? customerDepositChoiceOptions(terms.deposit_amount_thb, total) : [];
  // Public terms must sit on a Public lane; Private terms must not.
  if (!terms || (terms.lane === "public_model") !== (lane === "public_model") || !options.length ||
      !(terms.deposit_amount_thb > 0) ||
      !(total > 0) || numberOrNull(pricing?.net_price_thb) !== total ||
      numberOrNull(pricing?.deposit_due_thb) !== terms.deposit_amount_thb ||
      terms.deposit_amount_thb >= total ||
      !["pending", "confirmed"].includes(paymentChoiceState(fields[SESSION_FIELDS.sessionStatus])) ||
      !["pending", "unpaid"].includes(paymentChoiceState(fields[field(env.AT_SESSIONS__PAYMENT_STATUS, SESSION_FIELDS.paymentStatus)]))) {
    throw choiceError("payment_choice_not_available");
  }

  const payment = await findPayment(env, originalRef, sessionId);
  if (!payment?.id) throw choiceError("canonical_payment_not_found");
  const paymentFields = payment.fields || {};
  const currentStage = normalizePaymentStage(paymentFields[PAYMENT_FIELDS.paymentStage] || paymentFields[PAYMENT_FIELDS.paymentType]);
  const currentAmount = numberOrNull(paymentFields[PAYMENT_FIELDS.amountThb]);
  const recordedChoice = parseMarkedJson(
    paymentFields[field(env.AT_PAYMENTS__NOTES, "fldjsZIKoJPawlb2u")] ?? paymentFields.note ?? paymentFields.notes,
    "MMD Customer Payment Choice v1")?.choice;
  const selected = currentStage === "full" ? "full"
    : options.some(option => option.choice === recordedChoice && option.choice.startsWith("deposit_")) ? recordedChoice : "deposit";
  const expectedAmount = options.find(option => option.choice === selected)?.amount_thb;
  if (!["deposit", "full"].includes(currentStage) || currentAmount !== expectedAmount ||
      (forProof && currentStage !== "full")) {
    throw choiceError("payment_choice_not_available");
  }
  if (forProof) return { session, payment, terms, total, currentStage, options, selected };

  const proof = await findProofEvidence(env, originalRef);
  const pending = paymentChoiceState(paymentFields[PAYMENT_FIELDS.paymentStatus]) === "pending" &&
    paymentChoiceState(paymentFields[PAYMENT_FIELDS.verificationStatus]) === "pending_review" &&
    paymentChoiceState(paymentFields[PAYMENT_FIELDS.intentStatus]) === "pending_confirmation" &&
    !text(paymentFields.fldHUvPn5CxK9i1Mq ?? paymentFields.provider_txn_id, 200) &&
    !paymentFields[field(env.AT_PAYMENTS__RECEIPT_PHOTO, "fldjhGzMEoxnwIADW")]?.length &&
    !paymentFields[field(env.AT_PAYMENTS__NEEDS_BILLING_REVIEW, "fld42LJQsJZgnbNnL")];
  if (proof || !pending) throw choiceError("payment_choice_locked");

  const summary = await readVerifiedSessionBalance(env, session);
  if (summary.total_amount_thb !== total || summary.verified_paid_thb !== 0 ||
      summary.credit_applied_thb !== 0 || summary.remaining_amount_thb !== total ||
      summary.records.length !== 1 || summary.records[0]?.id !== payment.id) {
    throw choiceError("payment_choice_locked");
  }
  return { session, payment, terms, total, currentStage, options, selected };
}

// Proof intake keeps the original deposit token after the server-approved
// upgrade. This read proves that the same canonical Public Payment was actually
// changed to full; a browser-supplied `payment_stage=full` alone is never enough.
export async function readOriginalCheckoutFullPayment(env, claims, paymentRef) {
  return (await readCuratedCustomerPaymentChoice(env, claims, paymentRef, { forProof: true })).payment;
}

function customerChoiceAudit(note, choice) {
  const marker = "[MMD Customer Payment Choice v1] ";
  const lines = clean(note, 3500).split("\n").filter(line => !line.startsWith(marker));
  return [...lines, marker + JSON.stringify({ choice, selected_at: new Date().toISOString() })].filter(Boolean).join("\n").slice(0, 4000);
}

async function patchCustomerPaymentChoice(env, payment, fields) {
  const baseId = clean(env.AIRTABLE_BASE_ID, 100);
  const tableId = clean(env.AIRTABLE_TABLE_PAYMENTS || "tblWGGJJOx5eBvBZJ", 100);
  const apiKey = clean(env.AIRTABLE_API_KEY, 5000);
  if (!baseId || !tableId || !apiKey) throw choiceError("payment_choice_unavailable", 503);
  const url = `${AIRTABLE_API}/${baseId}/${encodeURIComponent(tableId)}/${encodeURIComponent(payment.id)}?returnFieldsByFieldId=true`;
  const request = new Request(url, {
    method: "PATCH",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ fields, typecast: false }),
  });
  const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(request) : await fetch(request);
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.id !== payment.id) throw choiceError("payment_choice_unavailable", 503);
}

export async function handleCustomerPaymentChoice(request, env = {}) {
  if (request.method.toUpperCase() === "OPTIONS") {
    return withCors(request, env, new Response(null, { status: 204 }));
  }
  if (request.method.toUpperCase() !== "POST") {
    return withCors(request, env, json({ ok: false, error: "method_not_allowed" }, 405));
  }
  if (!isAllowedOrigin(request, env)) {
    return withCors(request, env, json({ ok: false, error: "origin_not_allowed" }, 403));
  }
  const body = await request.json().catch(() => null);
  const token = clean(body?.t || body?.token, 12000);
  const choice = clean(body?.choice, 20).toLowerCase();
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).sort().join(",") !== "choice,expected_role,t" ||
      body.expected_role !== "customer" || !["options", "deposit", "deposit_30", "deposit_50", "full"].includes(choice)) {
    return withCors(request, env, json({ ok: false, error: "invalid_payment_choice" }, 400));
  }
  try {
    const claims = await verifyConfirmToken(env, token, { expectedRole: "customer" });
    if (choice === "options") {
      const context = await readCuratedCustomerPaymentChoice(env, claims, claims.payment_ref);
      return withCors(request, env, json({
        ok: true,
        authority: "payments-worker",
        schema: "customer_payment_choice_v1",
        payment_ref: claims.payment_ref,
        payment_stage: context.currentStage,
        selected_choice: context.selected,
        deposit_thb: context.terms.deposit_amount_thb,
        full_thb: context.total,
        options: context.options,
      }));
    }
    const result = await withPaymentEvidenceLock(env.PAYMENT_SLIP_EVIDENCE, claims.payment_ref, async () => {
      const context = await readCuratedCustomerPaymentChoice(env, claims, claims.payment_ref);
      const option = context.options.find(candidate => candidate.choice === choice);
      if (!option) throw choiceError("payment_choice_not_available");
      const amount = option.amount_thb;
      const stage = choice === "full" ? "full" : "deposit";
      if (context.selected === choice) {
        return { ...context, amount, stage, idempotent: true };
      }
      const fields = context.payment.fields || {};
      await patchCustomerPaymentChoice(env, context.payment, {
        [field(env.AT_PAYMENTS__AMOUNT, PAYMENT_FIELDS.amountThb)]: amount,
        [PAYMENT_FIELDS.paymentStage]: stage,
        [field(env.AT_PAYMENTS__PAYMENT_TYPE, "fldydUWHhqVLMkNSC")]: stage,
        [field(env.AT_PAYMENTS__DEPOSIT_STATUS, "fldD0mQWTfdmyBAeT")]: stage === "deposit" ? "minimum_met" : null,
        [PAYMENT_FIELDS.promptPayUrl]: null,
        [field(env.AT_PAYMENTS__NOTES, "fldjsZIKoJPawlb2u")]: customerChoiceAudit(fields.fldjsZIKoJPawlb2u ?? fields.note ?? fields.notes, choice),
      });
      const fresh = await findPayment(env, claims.payment_ref, claims.session_id);
      const freshFields = fresh?.fields || {};
      if (!fresh?.id || fresh.id !== context.payment.id ||
          normalizePaymentStage(freshFields[PAYMENT_FIELDS.paymentStage]) !== stage ||
          numberOrNull(freshFields[PAYMENT_FIELDS.amountThb]) !== amount) {
        throw choiceError("payment_choice_readback_failed", 503);
      }
      return { ...context, amount, stage, idempotent: false };
    });
    return withCors(request, env, json({
      ok: true,
      authority: "payments-worker",
      schema: "customer_payment_choice_v1",
      session_id: claims.session_id,
      payment_ref: claims.payment_ref,
      choice,
      payment_stage: result.stage,
      amount_due_thb: result.amount,
      idempotent: result.idempotent,
    }));
  } catch (error) {
    return withCors(request, env, json({
      ok: false,
      error: clean(error?.message || "payment_choice_failed", 200),
    }, errorStatus(error)));
  }
}

async function findProofEvidence(env, paymentRef) {
  const ref = text(paymentRef, 200);
  if (!ref) return null;

  const baseId = clean(env.AIRTABLE_BASE_ID, 100);
  const tableId = clean(env.AIRTABLE_TABLE_PAYMENT_PROOFS || "tblfJfM4Sqag9zrLi", 100);
  const apiKey = clean(env.AIRTABLE_API_KEY, 5000);
  if (!baseId || !tableId || !apiKey) throw httpError(503, "airtable_not_ready");

  const formula = `{payment_ref}='${formulaValue(ref)}'`;
  const query = new URLSearchParams({
    maxRecords: "2",
    filterByFormula: formula,
  });
  const req = new Request(`${AIRTABLE_API}/${baseId}/${encodeURIComponent(tableId)}?${query.toString()}`, {
    method: "GET",
    headers: { authorization: `Bearer ${apiKey}` },
  });
  const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(req) : await fetch(req);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw httpError(response.status >= 500 ? 503 : 500, "airtable_proof_request_failed");
  if (data?.offset || !Array.isArray(data?.records)) throw httpError(503, "airtable_proof_response_incomplete");
  const records = data.records;
  if (records.length > 1) throw httpError(409, "payment_evidence_ambiguous");
  return records[0] || null;
}

function isProofEvidenceRecord(record) {
  const status = text(record?.fields?.status, 80).toLowerCase().replace(/[\s-]+/g, "_");
  if (!record?.id) return false;
  if (!status) return true;
  return new Set([
    "submitted",
    "pending",
    "pending_review",
    "review",
    "review_required",
    "needs_review",
    "under_review",
    "matched",
    "verified",
    "approved",
  ]).has(status);
}

export async function findPayment(env, paymentRef, sessionId) {
  const ref = text(paymentRef, 200);
  const sid = text(sessionId, 200);
  if (!ref || !sid) return null;

  const baseId = clean(env.AIRTABLE_BASE_ID, 100);
  const tableId = clean(env.AIRTABLE_TABLE_PAYMENTS || "tblWGGJJOx5eBvBZJ", 100);
  const apiKey = clean(env.AIRTABLE_API_KEY, 5000);
  if (!baseId || !tableId || !apiKey) return null;

  const formula = `AND({Payment Reference}='${formulaValue(ref)}',{session_id}='${formulaValue(sid)}')`;
  const query = new URLSearchParams({
    maxRecords: "2",
    filterByFormula: formula,
    returnFieldsByFieldId: "true",
  });
  const req = new Request(`${AIRTABLE_API}/${baseId}/${encodeURIComponent(tableId)}?${query.toString()}`, {
    method: "GET",
    headers: { authorization: `Bearer ${apiKey}` },
  });
  const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(req) : await fetch(req);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw httpError(response.status >= 500 ? 503 : 500, "airtable_payment_request_failed");
  const records = Array.isArray(data?.records) ? data.records : [];
  if (records.length > 1) throw httpError(409, "payment_evidence_ambiguous");
  const record = records[0] || null;
  if (!record?.fields) return null;
  const recordRef = text(record.fields[PAYMENT_FIELDS.paymentRef], 200);
  const recordSessionId = text(record.fields[PAYMENT_FIELDS.sessionId], 200);
  if (recordRef !== ref || recordSessionId !== sid) return null;
  return record;
}

function allowedOrigins(env = {}) {
  return clean(env.ALLOWED_ORIGINS || "", 5000)
    .replace(/^[\"']|[\"']$/g, "")
    .split(",")
    .map((value) => value.trim().replace(/^[\"']|[\"']$/g, ""))
    .filter(Boolean);
}

function corsHeaders(request, env = {}) {
  const origin = clean(request.headers.get("origin"), 500);
  const headers = new Headers({
    "access-control-allow-methods": "POST,OPTIONS",
    "access-control-allow-headers": "Content-Type",
    "access-control-max-age": "86400",
    vary: "Origin",
  });
  if (origin && allowedOrigins(env).includes(origin)) headers.set("access-control-allow-origin", origin);
  return headers;
}

export function withCors(request, env, response) {
  const headers = new Headers(response.headers);
  corsHeaders(request, env).forEach((value, key) => headers.set(key, value));
  headers.set("cache-control", "no-store, private");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export function isAllowedOrigin(request, env = {}) {
  const origin = clean(request.headers.get("origin"), 500);
  return Boolean(origin && allowedOrigins(env).includes(origin));
}

export function errorStatus(error) {
  if (Number.isInteger(error?.status)) return error.status;
  const code = clean(error?.message, 200);
  if (code === "confirmation_token_expired") return 410;
  if (code.startsWith("airtable_")) return 503;
  return 401;
}

export function field(configured, fallback) {
  return clean(configured, 100) || fallback;
}

export function numberOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function safeUrl(value) {
  const raw = text(value, 1200);
  return /^https:\/\//i.test(raw) ? raw : "";
}

export function text(value, max = 5000) {
  return clean(value, max).replace(/[\u0000-\u001F\u007F]/g, " ");
}

export function clean(value, max = 5000) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

export function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}
