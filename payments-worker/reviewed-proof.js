import { OWNER_RENEWAL_PREFIX, ownerRenewalApprovalId } from "../shared/owner-renewal-approval.mjs";
import { resolveWriteThroughPlan } from "./reviewed-membership-write-through.js";
import { checkConfirmedTerm, confirmedLastDay, membershipPreview, withConfirmedLastDay } from "./membership-last-day.js";
import { dispatchPaymentNotification, drainPaymentNotifications } from "../shared/payment-notification-outbox.mjs";
import { verifyBoundRedCardReview } from "./red-card-checkout.js";
import { RED_CARD_CHECKOUT_MARKER } from "../shared/red-card-purchase-contract.mjs";
import { addBangkokCalendarYears, applyMembershipPromotion, currentPrivateMembershipPromotion, isProtectedPrivateMembership, privateRenewalTiming, privateRenewalBaseYears } from "../shared/membership-promotion-policy.mjs";
import { constantTimeEqual, formulaValue, httpError } from "./lib/payment-primitives.js";
import { acceptedPrices, paidAtEndedPrice } from "../shared/membership-promotions.mjs";
import { paymentPrices, paymentPromotions, paymentRenewalApproval } from "./membership-promotions-read.js";
import { isPublicRenewalPrice, publicRenewalPackage } from "../shared/public-renewal.mjs";
import { PUBLIC_MEMBERSHIP_CATALOG } from "../shared/payment-intelligence.mjs";
import { syncLiffProofProjection } from "./liff-proof-projection.mjs";
import { bindMemberByVerifiedLine, LINE_BINDING_CONTEXT, lineBindingEnabled } from "./membership-line-binding.js";

const REVIEW_SOURCE = "payment_review_console";
const LINE_OFC_SOURCE = "line_ofc_payment_ingress";
const HISTORICAL_SCHEMA = "mmd_historical_slip_backfill_v1";
const PAYMENT_STAGES = new Set(["deposit", "final", "tips", "full", "extension", "membership", "shop"]);
const AIRTABLE_API = "https://api.airtable.com/v0";
const RECOVERY_CONTEXT = "liff_renewal_recovery";
const CANONICAL_ENTITLEMENTS = "tblNImdF9PKAxhXGi";
const CANONICAL_RENEWALS = "tblXjQFwo0A2cHseh";
const CANONICAL_MEMBERS = "tblgWc5VRon5o8Mhk";
const CANONICAL_CLIENTS = "tblVv58TCbwh5j1fS";
const RECOVERY_PRICE = Object.freeze({ standard: new Set([499, 799, 1000]), premium: new Set([999, 1999, 2500]) });
const MEMBERSHIP_YEARS = Object.freeze({ standard: 1, premium: 2 });

export const REVIEWED_PROOF_PATH = "/v1/internal/payments/reviewed-proof";

export function isReviewedProofRequest(path, method = "POST") {
  return normalizePath(path) === REVIEWED_PROOF_PATH && ["POST", "OPTIONS"].includes(String(method || "POST").toUpperCase());
}

export async function handleReviewedProof(request, env = {}, ctx = null, notifyTrusted) {
  const method = request.method.toUpperCase();
  if (method === "OPTIONS") return new Response(null, { status: 204, headers: jsonHeaders() });
  if (!isReviewedProofRequest(new URL(request.url).pathname, method)) return json({ ok: false, error: "not_found" }, 404);
  const lineOfcCaller = request.headers.get("x-mmd-service-caller") === "member-dashboard-chat-worker";
  const adminAuthed = await serviceAuthed(request, env.AUTH_SERVICE_ADMIN_TO_PAYMENTS);
  const lineOfcAuthed = lineOfcCaller && await serviceAuthed(request, env.AUTH_SERVICE_LINE_TO_PAYMENTS || env.INTERNAL_TOKEN);
  if (!adminAuthed && !lineOfcAuthed) {
    return json({ ok: false, error: "service_auth_required", authority: "payments-worker" }, 401);
  }
  if (typeof notifyTrusted !== "function") {
    return json({ ok: false, error: "trusted_notify_adapter_missing", authority: "payments-worker" }, 503);
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ ok: false, error: "invalid_payment_review_request", authority: "payments-worker" }, 400);
  }

  try {
    const source = code(body.source);
    const decision = code(body.decision);
    const proofId = text(body.proof_id, 120);
    const evidenceRecordId = text(body.evidence_record_id, 120);
    const paymentRef = text(body.payment_ref || body.transaction_ref, 180);
    const amountThb = positiveAmount(body.amount_thb ?? body.amount);
    const paymentStage = normalizeStage(body.payment_stage || body.stage || body.payment_type);
    let sessionId = text(body.session_id, 180);
    const memberEmail = email(body.member_email || body.email);
    const packageCode = canonicalPackage(body.package_code || body.package);
    const paymentMethod = text(body.payment_method, 80);
    const reviewReason = text(body.review_reason, 600);
    const reviewActor = text(body.review_actor || "internal_admin_owner", 120);
    const contextSource = code(body.context_source);
    const memberId = text(body.member_id, 120);
    const memberRecordId = recordId(body.member_record_id);
    const clientRecordId = recordId(body.client_record_id);
    const renewalRecordId = recordId(body.renewal_record_id);
    const renewalSessionId = text(body.renewal_session_id, 180);
    const lineUserId = lineId(body.line_user_id);
    const emailLessRecovery = paymentStage === "membership" && contextSource === RECOVERY_CONTEXT && !memberEmail;

    const lineBinding = paymentStage === "membership" && contextSource === LINE_BINDING_CONTEXT && !memberEmail
      && source === REVIEW_SOURCE && adminAuthed && lineBindingEnabled(env);

    if (source !== REVIEW_SOURCE && source !== LINE_OFC_SOURCE) throw httpError(400, "invalid_payment_review_source");
    if (source === LINE_OFC_SOURCE && (!lineOfcAuthed || paymentStage !== "membership")) {
      throw httpError(403, "line_ofc_membership_settlement_only");
    }
    // A preview carries its own decision, so a worker that does not know it refuses instead of approving.
    if (decision !== (body.membership_preview === true ? "preview" : "approved")) throw httpError(400, "explicit_approved_decision_required");
    if (!proofId) throw httpError(400, "proof_id_required");
    if (!paymentRef) throw httpError(400, "payment_ref_required");
    if (amountThb == null) throw httpError(400, "amount_thb_required");
    if (reviewReason.length < 5) throw httpError(400, "review_reason_required");
    if (["deposit", "final", "tips", "full", "extension"].includes(paymentStage) && !sessionId) {
      throw httpError(400, "session_id_required_for_service_payment");
    }
    if (paymentStage === "membership" && !memberEmail && !emailLessRecovery && !lineBinding) {
      throw httpError(400, "member_email_required_for_membership_payment");
    }
    if (paymentStage === "membership" && !packageCode) throw httpError(400, "package_code_required_for_membership_payment");

    // The review page asks what this payment would give before anybody approves it. Nothing is written.
    const preview = body.membership_preview === true && source === REVIEW_SOURCE && paymentStage === "membership";
    // Never let a request that only asked to look fall through to recording money.
    if (body.membership_preview === true && !preview) throw httpError(400, "membership_preview_not_allowed");
    const lastDay = paymentStage === "membership" ? confirmedLastDay(body) : "", noRights = paymentStage === "membership" && body.membership_no_rights_checked === true;

    const proof = await loadProof(env, proofId);
    if (!proof) throw httpError(404, "payment_proof_not_found");
    if (evidenceRecordId && evidenceRecordId !== text(proof.id, 120)) {
      throw httpError(409, "payment_proof_record_mismatch");
    }

    const fields = proof.fields || {};
    if (preview && !fields.paid_at && !fields["Payment Date"] && validDate(body.preview_paid_at)) fields.paid_at = text(body.preview_paid_at, 80);
    const note = parseNote(fields.note);
    if (note.schema === HISTORICAL_SCHEMA) {
      throw httpError(409, "historical_proof_requires_historical_review_contract");
    }

    const proofStatus = code(fields.status || fields.verification_status || fields.payment_status || "pending");
    if (["rejected", "blocked", "revoked"].includes(proofStatus)) {
      throw httpError(409, "payment_proof_not_approvable");
    }

    const proofRef = text(fields.payment_ref || fields.transaction_ref, 180);
    const proofAmount = positiveAmount(fields.amount_thb ?? fields.amount ?? fields.total_thb);
    // Approving first writes the bill's reference on the slip; a preview reads it from the request.
    if (!proofRef && !preview) throw httpError(409, "payment_proof_reference_missing");
    if (proofAmount == null) throw httpError(409, "payment_proof_amount_missing");
    if (proofRef !== paymentRef && !preview) throw httpError(409, "payment_proof_reference_mismatch");
    if (Math.abs(proofAmount - amountThb) > 0.009) throw httpError(409, "payment_proof_amount_mismatch");

    let boundRedCard = false;
    if (!emailLessRecovery && !lineBinding && (paymentStage === "membership" || isPublicPackage(packageCode) || isPublicSession(sessionId))) {
      const publicOrder = await verifyPublicReviewedOrder(env, { paymentRef, paymentStage, sessionId, packageCode, amountThb, memberId, memberRecordId, memberEmail });
      if (publicOrder) {
        sessionId = publicOrder.sessionId;
        boundRedCard = publicOrder.boundRedCard;
      }
    }

    // The Private term starts from the transfer date. Without one the money would be
    // recorded, the proof closed and no rights granted, with no way to try again.
    if (lineBindingEnabled(env) && source === REVIEW_SOURCE && paymentStage === "membership" && !emailLessRecovery && ["standard", "premium"].includes(packageCode)
      && !Number.isFinite(Date.parse(text(fields.paid_at || fields["Payment Date"], 80)))) throw httpError(409, "payment_proof_datetime_missing");

    // Read before any money is recorded, so an unreadable schedule leaves the slip in the queue.
    if (paymentStage === "membership" && ["mmd_member", "standard", "premium"].includes(packageCode)) {
      await paymentPromotions(env);
      // Transferred after this price ended: a reviewer has to say so before the money is recorded.
      // An owner link sells the amount the owner approved, so the price list does not end it.
      if (body.ended_price_checked !== true && !ownerRenewalApprovalId(renewalSessionId) && !ownerRenewalApprovalId(sessionId) && paidAtEndedPrice(await paymentPrices(env), packageCode, amountThb, fields.paid_at || fields["Payment Date"])) {
        throw httpError(409, "membership_price_ended_review_required");
      }
    }

    // Check the issued link and the resolved member before any binding or payment write.
    const ownerSession = [renewalSessionId, sessionId].find(id => id.startsWith(OWNER_RENEWAL_PREFIX));
    if (ownerSession) {
      if (!ownerRenewalApprovalId(ownerSession) || paymentStage !== "membership" ||
          (renewalSessionId && renewalSessionId !== ownerSession) || (sessionId && sessionId !== ownerSession)) {
        throw httpError(409, "owner_renewal_approval_required");
      }
      const approval = await paymentRenewalApproval(env, { sessionId: ownerSession, packageCode, amountThb, memberId, lineUserId });
      if (!approval) throw httpError(409, "owner_renewal_approval_required");
      // Recovery checks both identities against the member and renewal records below.
      const identity = emailLessRecovery ? { member_id: memberId, line_user_id: lineUserId } : lineBinding
        ? await bindMemberByVerifiedLine(env, { proof, paymentRef, packageCode, amountThb, renewalRecordId, preview: true, knownCustomerChecked: true })
        : await resolveWriteThroughPlan(env, body, { paid_at: validDate(fields.paid_at || fields["Payment Date"])?.toISOString() });
      if (identity.created || identity.member_id !== approval.member_id ||
          text(identity.line_user_id, 80).toLowerCase() !== approval.line_user_id.toLowerCase()) {
        throw httpError(409, "owner_renewal_approval_required");
      }
    }

    let recovery = null;
    if (emailLessRecovery) {
      recovery = await validateEmailLessRecovery(env, {
        proof,
        amountThb,
        paymentRef,
        packageCode,
        memberId,
        memberRecordId,
        clientRecordId,
        renewalRecordId,
        renewalSessionId,
        lineUserId,
      });
    }

    if (!clean(env.INTERNAL_TOKEN)) throw httpError(503, "payments_internal_token_not_ready");

    if (preview || lastDay || noRights) {
      const paidAt = validDate(text(fields.paid_at || fields["Payment Date"], 80))?.toISOString();
      const term = await plannedTerm(env, body, { recovery, lineBinding, paidAt, proof, paymentRef, packageCode, amountThb, renewalRecordId });
      if (preview) return json({ ok: true, authority: "payments-worker", proof_id: proofId, money_truth_changed: false, membership: membershipPreview(term.plan, term) });
      checkConfirmedTerm(term.plan, { day: lastDay, noRights, stops: term.stops });
    }

    // Before the money write: if the member cannot be bound or created, nothing
    // is recorded and the slip stays in the queue for another try.
    const boundMember = lineBinding
      ? await bindMemberByVerifiedLine(env, { proof, paymentRef, packageCode, amountThb, renewalRecordId,
        knownCustomerChecked: body.known_customer_checked === true })
      : null;

    // An owner-issued renewal link is valid only while its approval is current. Stop before
    // the money write when it was superseded or does not match this payment.
    const ownerSessionId = ownerRenewalApprovalId(renewalSessionId) ? renewalSessionId : ownerRenewalApprovalId(sessionId) ? sessionId : "";
    if (ownerSessionId) {
      const approval = await paymentRenewalApproval(env, { sessionId: ownerSessionId, packageCode, amountThb });
      const expectedMember = boundMember?.member_id || memberId || "";
      if (!approval || (expectedMember && approval.member_id !== expectedMember)) throw httpError(409, "owner_renewal_approval_required");
    }

    const notifyBody = {
      payment_ref: paymentRef,
      payment_stage: paymentStage,
      stage: paymentStage,
      session_id: sessionId || undefined,
      amount_thb: amountThb,
      member_email: memberEmail || undefined,
      line_bound_member_id: boundMember?.member_id,
      package_code: packageCode || undefined,
      payment_method: paymentMethod,
      receipt_url: evidenceUrl(fields) || undefined,
      paid_at: text(fields.paid_at || fields["Payment Date"], 80) || undefined,
      notes: recovery
        ? `${source} proof_id=${proofId}; reviewed_by=${reviewActor}; recovered_member_id=${recovery.member_id}; line_identity=${recovery.line_user_id}`
        : `${source} proof_id=${proofId}; reviewed_by=${reviewActor}${boundRedCard ? `; ${RED_CARD_CHECKOUT_MARKER}` : ""}`,
    };

    const response = await notifyTrusted(notifyBody, { request, env, ctx });
    const payload = await response.clone().json().catch(() => ({}));
    if (!response.ok || payload?.ok !== true) return response;

    let materialization = null;
    if (recovery) {
      materialization = await materializeRecoveredMembership(env, {
        ...recovery,
        proof,
        payment_ref: paymentRef,
        package_code: packageCode,
        amount_thb: amountThb,
        review_actor: reviewActor,
        last_day: lastDay,
      });
    }

    let proofVerification = {
      ok: true,
      verified: recovery ? true : code(fields.status || fields.verification_status) === "verified",
      duplicate: recovery ? false : code(fields.status || fields.verification_status) === "verified",
    };
    if (!recovery && !proofVerification.verified) {
      proofVerification = await airtableUpdate(env, proofTable(env), proof.id, {
        status: "verified",
        verified_at: new Date().toISOString().slice(0, 10),
        verified_by: "payments-worker",
        ...verifiedProofNoteFields(fields.note),
      }).then(() => ({
        ok: true,
        verified: true,
        duplicate: false,
      })).catch((error) => ({
        ok: false,
        verified: false,
        duplicate: false,
        error: clean(error?.message || error || "proof_verification_write_failed"),
      }));
    }

    const liffProofSync = paymentStage === "membership" && proofVerification.verified
      ? await syncLiffProofProjection(env, { ...proof, fields: { ...fields, status: "verified" } })
      : { status: "not_applicable" };
    const headers = new Headers(response.headers);
    headers.set("content-type", "application/json; charset=utf-8");
    headers.set("cache-control", "no-store, private");
    headers.set("x-mmd-payment-authority", "payments-worker");
    return new Response(JSON.stringify({
      ...payload,
      ok: true,
      authority: "payments-worker",
      payment_review_console: source === REVIEW_SOURCE,
      line_ofc_payment_ingress: source === LINE_OFC_SOURCE,
      proof_id: proofId,
      evidence_record_id: proof.id,
      paid_at: notifyBody.paid_at || payload.paid_at || null,
      line_member_binding: boundMember || undefined,
      context_source: recovery ? RECOVERY_CONTEXT : contextSource || undefined,
      recovery_context: Boolean(recovery),
      entitlement_materialized: Boolean(materialization?.entitlement_record_id),
      entitlement_record_id: materialization?.entitlement_record_id || undefined,
      membership_expire_at: materialization?.expire_at || undefined,
      membership_term: materialization?.membership_term || undefined,
      membership_expiry_rule: materialization?.membership_expiry_rule || undefined,
      membership_promotion: materialization?.promotion || undefined,
      downstream_access_reconcile_required: Boolean(materialization),
      proof_verification: proofVerification,
      liff_proof_sync: liffProofSync,
      proof_reconciled: proofVerification.verified === true,
      proof_reconcile_failed: proofVerification.ok === false,
    }), { status: response.status, headers });
  } catch (error) {
    return json({
      ok: false,
      error: clean(error?.message || error || "payment_review_failed"),
      authority: "payments-worker",
    }, Number(error?.status || 500));
  }
}

async function validateEmailLessRecovery(env, input) {
  const expectedPrices = RECOVERY_PRICE[input.packageCode];
  const approval = ownerRenewalApprovalId(input.renewalSessionId)
    ? await paymentRenewalApproval(env, { sessionId: input.renewalSessionId, memberId: input.memberId, lineUserId: input.lineUserId, packageCode: input.packageCode, amountThb: input.amountThb }) : null;
  if (!approval && (!expectedPrices || !expectedPrices.has(input.amountThb) && !acceptedPrices(await paymentPrices(env), "renewal", input.packageCode).has(input.amountThb))) throw httpError(409, "recovery_package_amount_mismatch");
  if (!input.memberId || !input.memberRecordId || !input.clientRecordId || !input.renewalRecordId || !input.lineUserId) {
    throw httpError(409, "recovery_identity_context_incomplete");
  }

  const [member, client, renewal] = await Promise.all([
    airtableGet(env, membersTable(env), input.memberRecordId),
    airtableGet(env, clientsTable(env), input.clientRecordId),
    airtableGet(env, renewalTable(env), input.renewalRecordId),
  ]);
  const mf = member.fields || {};
  if (isProtectedPrivateMembership(mf["Membership Tier"] || mf.tier)) throw httpError(409, "recovery_protected_membership_manual_review_required");
  const cf = client.fields || {};
  const rf = renewal.fields || {};
  // Canonical Members stores the LINE subject in `line_id`; Clients and LIFF
  // intentionally use `line_user_id`.
  if (lineId(mf.line_id) !== input.lineUserId) throw httpError(409, "recovery_member_line_mismatch");
  if (lineId(cf.line_user_id) !== input.lineUserId) throw httpError(409, "recovery_client_line_mismatch");
  if (lineId(rf.line_user_id) !== input.lineUserId) throw httpError(409, "recovery_renewal_line_mismatch");
  if (text(mf.member_id, 120) !== input.memberId) throw httpError(409, "recovery_member_id_mismatch");
  if (canonicalPackage(rf.requested_package || rf.package_code) !== input.packageCode) throw httpError(409, "recovery_package_mismatch");
  const renewalAmount = positiveAmount(rf.renewal_amount_thb ?? rf.amount_thb);
  if (renewalAmount == null || Math.abs(renewalAmount - input.amountThb) > 0.009) throw httpError(409, "recovery_renewal_amount_mismatch");
  if (input.renewalSessionId && text(rf.renewal_session_id, 180) !== input.renewalSessionId) throw httpError(409, "recovery_renewal_session_mismatch");

  const proofMembers = linkedIds(input.proof.fields?.member || input.proof.fields?.Member);
  if (proofMembers.length !== 1 || proofMembers[0] !== member.id) throw httpError(409, "recovery_proof_member_mismatch");
  const renewalClients = linkedIds(rf.Client || rf.client);
  if (renewalClients.length !== 1 || renewalClients[0] !== client.id) throw httpError(409, "recovery_renewal_client_mismatch");

  return {
    member_id: input.memberId,
    member_record_id: member.id,
    client_record_id: client.id,
    renewal_record_id: renewal.id,
    renewal_session_id: text(rf.renewal_session_id, 180),
    line_user_id: input.lineUserId,
  };
}

export function membershipTermForPackage(packageCode, startAtValue) {
  const normalizedPackage = canonicalPackage(packageCode);
  const years = MEMBERSHIP_YEARS[normalizedPackage];
  const startAt = startAtValue instanceof Date ? new Date(startAtValue.getTime()) : validDate(startAtValue);
  if (!years || !startAt || Number.isNaN(startAt.getTime())) return null;

  const expireAt = addBangkokCalendarYears(new Date(startAt), years);
  if (!expireAt) return null;
  return {
    expire_at: expireAt,
    membership_term: years === 2 ? "2_years" : "1_year",
    membership_expiry_rule: years === 2 ? "2_years_from_verified_payment" : "1_year_from_verified_payment",
  };
}

// The same calculation the approval uses, without its writes. `stops` means approving is refused.
async function plannedTerm(env, body, { recovery, lineBinding, paidAt, ...input }) {
  const base = { proof: input.proof, payment_ref: input.paymentRef, package_code: input.packageCode, amount_thb: input.amountThb };
  try {
    if (recovery) return { plan: await materializeRecoveredMembership(env, { ...recovery, ...base, plan_only: true }), stops: true };
    if (!lineBinding) return { plan: await resolveWriteThroughPlan(env, body, { paid_at: paidAt }) };
    const member = await bindMemberByVerifiedLine(env, { ...input, knownCustomerChecked: true, preview: true });
    return { plan: await resolveWriteThroughPlan(env, body, { paid_at: paidAt, ...(member.created
      ? { new_member: { id: "", fields: { member_id: member.member_id, line_id: member.line_user_id } } } : { line_member: member }) }) };
  } catch (error) {
    if (!(Number(error?.status) >= 400 && Number(error.status) < 500)) throw error;
    return { plan: { status: "review_required", reason: code(error.message), package_code: input.packageCode }, stops: true };
  }
}

async function materializeRecoveredMembership(env, input) {
  const existing = await airtableList(env, entitlementsTable(env), {
    filterByFormula: `{payment_ref}='${formulaValue(input.payment_ref)}'`,
    maxRecords: 2,
  });
  if (existing.length > 1) throw httpError(409, "recovery_entitlement_payment_ref_ambiguous");

  const paidAtRaw = text(input.proof.fields?.paid_at || input.proof.fields?.["Payment Date"], 80);
  const paidAt = validDate(paidAtRaw);
  if (!paidAt && !existing.length) throw httpError(409,"recovery_canonical_payment_date_required");
  if (existing.length) {
    const row=existing[0];
    if (text(row.fields?.member_id,120)!==input.member_id || canonicalPackage(row.fields?.package_code)!==input.package_code || !validDate(row.fields?.expire_at) || (lineId(row.fields?.line_user_id) && lineId(row.fields.line_user_id)!==input.line_user_id)) throw httpError(409,"recovery_existing_entitlement_conflict");
    const currentRows = await airtableList(env, entitlementsTable(env), {
      filterByFormula: `{member_id}='${formulaValue(input.member_id)}'`, maxRecords: 200, requireComplete: true,
    });
    if (currentRows.some(item => [item.fields?.entitlement_level, item.fields?.package_code, item.fields?.capability].some(isProtectedPrivateMembership))) throw httpError(409, "recovery_protected_membership_manual_review_required");
    if (input.plan_only) return { status: "ready", action: "existing_paid", package_code: input.package_code, start_at: row.fields.start_at, proposed_expire_at: row.fields.expire_at, membership_expiry_rule: row.fields.membership_expiry_rule };
    await reconcileRecoveredMembership(env, input, row);
    return {entitlement_record_id:row.id, expire_at:row.fields.expire_at, start_at:row.fields.start_at, membership_expiry_rule:row.fields.membership_expiry_rule, membership_term:row.fields.membership_term, promotion:null, duplicate:true};
  }
  const prior = await airtableList(env, entitlementsTable(env), {
    filterByFormula:`OR({member_id}='${formulaValue(input.member_id)}',{line_user_id}='${formulaValue(input.line_user_id)}')`, maxRecords:200, requireComplete:true,
  });
  const own = prior.filter(row => row.fields?.payment_ref !== input.payment_ref && (text(row.fields?.member_id,120) === input.member_id || lineId(row.fields?.line_user_id) === input.line_user_id || linkedIds(row.fields?.member).includes(input.member_record_id)));
  if (own.some(row => [row.fields?.entitlement_level,row.fields?.package_code,row.fields?.capability].some(isProtectedPrivateMembership))) throw httpError(409, "recovery_protected_membership_manual_review_required");
  const exact = own.filter(row => canonicalPackage(row.fields?.package_code) === input.package_code);
  const expiries = exact.map(row => validDate(row.fields?.expire_at)).filter(Boolean).sort((a,b)=>b-a);
  const timing = privateRenewalTiming(expiries[0]?.toISOString(), paidAt);
  if (!timing?.expiry_known) throw httpError(409,"recovery_canonical_expiry_required");
  const approval = ownerRenewalApprovalId(input.renewal_session_id)
    ? await paymentRenewalApproval(env, { sessionId: input.renewal_session_id, memberId: input.member_id, lineUserId: input.line_user_id, packageCode: input.package_code, amountThb: input.amount_thb }) : null;
  if (!approval && !timing.active && !timing.expired_within_90_days) throw httpError(409, "renewal_expired_over_90_days_review_required");
  const packages=await airtableList(env, env.AIRTABLE_TABLE_PACKAGES || "tblg2z8dENx75yHka", {filterByFormula:`{code}='${formulaValue(input.package_code)}'`,maxRecords:2});
  const catalog=packages.length===1 ? packages[0].fields : null;
  if (!catalog || catalog.is_active === false || catalog.require_approval === true || Number(catalog.duration_days)!==MEMBERSHIP_YEARS[input.package_code]*365) throw httpError(409,"recovery_package_term_review_required");
  if (!approval && !acceptedPrices(await paymentPrices(env), "renewal", input.package_code).has(input.amount_thb)) throw httpError(409,"recovery_renewal_price_policy_required");
  const startAt = new Date(timing.start_at);
  // An owner link at the signup price sells the signup term, without a bonus.
  const signupTerms = Boolean(approval) && acceptedPrices(await paymentPrices(env), "signup", input.package_code).has(input.amount_thb);
  const renewalYears = signupTerms ? MEMBERSHIP_YEARS[input.package_code] : privateRenewalBaseYears(input.package_code);
  const membershipTerm = renewalYears ? {
    expire_at: addBangkokCalendarYears(new Date(startAt), renewalYears),
    membership_term: renewalYears === 2 ? "2_years" : "1_year",
    membership_expiry_rule: `${renewalYears === 2 ? "2_years" : "1_year"}_from_${timing.active ? "current_expiry" : "verified_payment"}`,
  } : null;
  if (!membershipTerm) throw httpError(409, "recovery_membership_term_invalid");
  const promotion = signupTerms ? null : currentPrivateMembershipPromotion({ promotions: await paymentPromotions(env), package_code: input.package_code, paid_at: paidAt.toISOString(), action: "renewal", existing_member:true, prior_expire_at:expiries[0].toISOString() });
  const promotedExpireAt = applyMembershipPromotion(membershipTerm.expire_at, promotion, {start_at:startAt.toISOString()});
  const expireAt = promotedExpireAt || membershipTerm.expire_at;
  const membershipExpiryRule = promotion?.total_years === 2
    ? `2_years_from_${expiries[0] && expiries[0] > paidAt ? "current_expiry" : "verified_payment"}_${promotion.code}` : promotion
    ? `${membershipTerm.membership_expiry_rule}_plus_${promotion.code}`
    : membershipTerm.membership_expiry_rule;
  const membershipTermLabel = promotion?.total_years === 2 ? "2_years" : promotion
    ? `${membershipTerm.membership_term}_plus_${promotion.bonus_years ? `${promotion.bonus_years}_year` : promotion.bonus_months ? `${promotion.bonus_months}_months` : `${promotion.bonus_days}_days`}`
    : membershipTerm.membership_term;
  if (input.plan_only) return { status: "ready", action: "renewal", package_code: input.package_code, start_at: startAt.toISOString(),
    current_expire_at: expiries[0].toISOString(), proposed_expire_at: expireAt.toISOString(), membership_expiry_rule: membershipExpiryRule, promotion };
  const confirmed = withConfirmedLastDay(expireAt.toISOString(), input.last_day);
  const entitlementLevel = input.package_code === "premium" ? "premium" : "standard_basic";

  let entitlement = existing[0] || null;
  if (!entitlement) {
    entitlement = await airtableCreate(env, entitlementsTable(env), {
      entitlement_id: `pay_${code(input.payment_ref).slice(0, 80)}_${input.package_code}`.slice(0, 180),
      member: [input.member_record_id],
      member_id: input.member_id,
      client: [input.client_record_id],
      line_user_id: input.line_user_id,
      member_status: input.package_code,
      access_status: "active",
      entitlement_level: entitlementLevel,
      package_code: input.package_code,
      start_at: startAt.toISOString(),
      expire_at: confirmed.expire_at,
      renewal_status: "renewed",
      membership_term: membershipTermLabel,
      membership_expiry_rule: membershipExpiryRule,
      telegram_access_status: "pending_invite",
      source: "renewal",
      source_ref: `payment:${input.payment_ref}`,
      payment_ref: input.payment_ref,
      notes: `Materialized by payments-worker after official reviewed LINE renewal proof; amount=${input.amount_thb}; member_id=${input.member_id}${promotion ? `; promotion=${promotion.code}` : ""}${confirmed.changed ? `; last_day_set_by_reviewer; calculated=${expireAt.toISOString()}` : ""}`,
    });
  }

  await reconcileRecoveredMembership(env, input, entitlement);

  return {
    entitlement_record_id: entitlement.id,
    start_at: validDate(entitlement.fields?.start_at)?.toISOString() || startAt.toISOString(),
    expire_at: validDate(entitlement.fields?.expire_at)?.toISOString() || confirmed.expire_at,
    membership_term: membershipTermLabel,
    membership_expiry_rule: membershipExpiryRule,
    promotion,
  };
}

async function reconcileRecoveredMembership(env, input, entitlement) {
  const packageLabel = input.package_code === "premium" ? "Premium" : "Standard";
  const expiry = validDate(entitlement.fields?.expire_at);
  // Re-read current authority after money verification and before projection writes.
  // A historical paid record cannot undo a later administrator suspension.
  const [member, currentRows] = await Promise.all([
    airtableGet(env, membersTable(env), input.member_record_id),
    airtableList(env, entitlementsTable(env), {
      filterByFormula: `OR({member_id}='${formulaValue(input.member_id)}',{line_user_id}='${formulaValue(input.line_user_id)}')`,
      maxRecords: 200,
      requireComplete: true,
    }),
  ]);
  const memberFields = member.fields || {};
  if (text(memberFields.member_id, 120) !== input.member_id || lineId(memberFields.line_id) !== input.line_user_id) throw httpError(409, "recovery_current_member_identity_mismatch");
  if (isProtectedPrivateMembership(memberFields["Membership Tier"] || memberFields.tier)) throw httpError(409, "recovery_protected_membership_manual_review_required");
  const ownRows = currentRows.filter(row => text(row.fields?.member_id,120) === input.member_id || lineId(row.fields?.line_user_id) === input.line_user_id || linkedIds(row.fields?.member).includes(input.member_record_id));
  const memberBlocked = activationBlocked(memberFields, true);
  const memberWideBlocked = ownRows.some(row => activationBlocked(row.fields));
  const currentlyActive = expiry && expiry.getTime() > Date.now()
    && !activationBlocked(entitlement.fields, true) && !memberBlocked && !memberWideBlocked;
  await Promise.all([
    currentlyActive ? airtableUpdate(env, membersTable(env), input.member_record_id, {
      "Membership Tier": packageLabel,
      "Membership Status": "Active",
    }) : Promise.resolve(),
    airtableUpdate(env, renewalTable(env), input.renewal_record_id, {
      renewal_flow_status: "materialized",
      "Member Entitlement": [entitlement.id],
      verified_at: new Date().toISOString(),
      materialized_at: new Date().toISOString(),
      reviewed_by: input.review_actor,
      review_note: `Official ${input.amount_thb} THB ${packageLabel} renewal verified by payments-worker; entitlement ${entitlement.id}.`,
    }),
    airtableUpdate(env, proofTable(env), input.proof.id, {
      status: "verified",
      verified_at: new Date().toISOString().slice(0, 10),
      verified_by: "payments-worker",
      ...verifiedProofNoteFields(input.proof.fields?.note),
    }),
  ]);
}

function activationBlocked(fields = {}, includeRevoked = false) {
  return [fields["Membership Status"], fields.member_status, fields.member_lifecycle_status, fields.access_status, fields.status]
    .some(value => ["blocked", "suspended", ...(includeRevoked ? ["revoked"] : [])].includes(code(value)));
}

function isPublicPackage(value) { return Object.hasOwn(PUBLIC_MEMBERSHIP_CATALOG, value); }
function isPublicSession(value) { return value.startsWith("publicmem_") || Boolean(publicRenewalPackage(value)); }

function publicOrderFields(env, record) {
  // Configured field IDs are used for writes. Airtable's default GET
  // responses name the same columns by display name. Both reviewed-proof and
  // the trusted writer's existing-row read use that default response mode.
  const field = (key, displayName) => {
    const fields = record?.fields;
    const configured = clean(env[`AT_PAYMENTS__${key}`]);
    return (configured ? fields?.[configured] : undefined) ?? fields?.[displayName];
  };
  return {
    paymentRef: field("PAYMENT_REF", "Payment Reference") || record?.fields?.payment_ref,
    packageCode: canonicalPackage(field("PACKAGE_CODE", "Package Code")),
    sessionId: text(field("SESSION_ID", "session_id"), 180),
    paymentStage: code(field("PAYMENT_STAGE", "payment_stage")),
    amountThb: positiveAmount(field("AMOUNT", "Amount")),
  };
}

export function validateExistingPublicMembershipOrder(env, record, input, prices = []) {
  const order = publicOrderFields(env, record);
  if (!isPublicPackage(order.packageCode) && !isPublicSession(order.sessionId)) return null;
  const { packageCode, sessionId, amountThb } = order, renewal = publicRenewalPackage(sessionId);
  if (!isPublicPackage(packageCode) ||
      packageCode !== input.packageCode ||
      (renewal || /^publicmem_(mmd_member|elite|red_card)_[a-f0-9]{24}$/.exec(sessionId)?.[1]) !== packageCode ||
      (input.sessionId && input.sessionId !== sessionId) ||
      order.paymentRef !== input.paymentRef ||
      input.paymentStage !== "membership" || order.paymentStage !== "membership") {
    throw httpError(409, "public_membership_order_context_mismatch");
  }
  const priced = renewal ? isPublicRenewalPrice(packageCode, amountThb)
    : amountThb === PUBLIC_MEMBERSHIP_CATALOG[packageCode].amount_thb || acceptedPrices(prices, "signup", packageCode).has(amountThb);
  if (amountThb !== input.amountThb || !priced) {
    throw httpError(409, "public_membership_order_amount_mismatch");
  }
  return { sessionId };
}

async function verifyPublicReviewedOrder(env, input) {
  const table = clean(env.AIRTABLE_TABLE_PAYMENTS || "payments");
  const records = await airtableList(env, table, { filterByFormula: `{payment_ref}='${formulaValue(input.paymentRef)}'`, maxRecords: 2 });
  const looksPublic = isPublicPackage(input.packageCode) || isPublicSession(input.sessionId) ||
    records.some(record => {
      const order = publicOrderFields(env, record);
      return isPublicPackage(order.packageCode) || isPublicSession(order.sessionId);
    });
  if (!looksPublic) return null;
  if (records.length !== 1) {
    throw httpError(409, records.length ? "public_membership_order_ambiguous" : "public_membership_order_not_found");
  }
  const result = validateExistingPublicMembershipOrder(env, records[0], input, await paymentPrices(env));
  if (!result) throw httpError(409, "public_membership_order_context_mismatch");
  const boundRedCard = await verifyBoundRedCardReview(env, records[0], input);
  return { ...result, boundRedCard };
}

const VERIFIED_MEMBERSHIP_PACKAGES = new Map([
  ["standard", "Standard"], ["premium", "Premium"], ["mmd_member", "MMD Member"],
  ["elite", "Elite"], ["red_card", "Red Card"],
]);

export function verifiedMembershipTelegramEdit(fields, result) {
  if (fields.channel !== "web_pay" || code(fields.status) !== "verified" || result.proof_verification?.verified !== true) return null;
  const note = clean(fields.note);
  const read = key => new RegExp(`(?:^|;\\s*)${key}=([^;]*)`).exec(note)?.[1]?.trim() || "";
  if (read("telegram_delivered") !== "true") return null;
  const chatId = read("telegram_chat_id");
  const threadId = Number(read("telegram_thread_id"));
  const messageId = Number(read("telegram_message_id"));
  if (!/^-\d+$/.test(chatId) || !Number.isSafeInteger(threadId) || threadId <= 0 ||
      !Number.isSafeInteger(messageId) || messageId <= 0) return null;

  const membership = result.membership_write_through;
  const receipt = membership?.status === "materialized" ? membership : result.entitlement_materialized ? result : null;
  const packageName = VERIFIED_MEMBERSHIP_PACKAGES.get(code(receipt?.package_code || result.package_code));
  const amount = positiveAmount(fields.amount_thb);
  if (!packageName || amount == null) return null;
  let details;
  try { details = JSON.parse(decodeURIComponent(read("payment_product_details"))); } catch { details = {}; }
  const term = /^(\d+)_years?(?:_plus_(\d+)_(year|month|day)s?)?$/.exec(code(receipt?.membership_term));
  const unit = { year: "Y", month: "M", day: "D" };
  const duration = term ? ` x ${term[1]}Y${term[2] ? ` + ${term[2]}${unit[term[3]]}` : ""}` : "";
  const promotion = code(receipt?.promotion?.code || receipt?.membership_promotion?.code);
  const isCareBack = /^(?:reconfirmed_)?care_back_/.test(promotion);
  const name = receipt?.action === "signup" ? details?.line_display_name : details?.customer_name;
  return {
    chat_id: chatId, message_thread_id: threadId, message_id: messageId,
    caption: ["🧾 สลิปค่าสมาชิก", `ชื่อ: ${text(name, 120) || "รอยืนยันชื่อ"}`,
      `แพ็กเกจ: ${packageName}${duration}`,
      isCareBack ? "โปร: 6 Years Care Back" : "",
      `ยอด: ${amount.toLocaleString("th-TH", { maximumFractionDigits: 2 })} บาท`,
      "เงินเข้าแล้ว ✅",
    ].filter(Boolean).join("\n"),
  };
}

const VERIFIED_MEMBERSHIP_CAPTION_LANE = "verified-membership-caption";

export async function editVerifiedMembershipTelegramProof(env, response, input) {
  if (!response.ok || code(input?.decision) !== "approved" ||
      code(input?.payment_stage || input?.stage || input?.payment_type) !== "membership") return;
  const result = await response.json().catch(() => null);
  const proofId = text(result?.proof_id, 120);
  const proofRecordId = text(result?.evidence_record_id, 120);
  const paymentRef = text(input.payment_ref || input.transaction_ref, 180);
  if (result?.ok !== true || result.authority !== "payments-worker" || result.proof_verification?.verified !== true ||
      !/^webproof_[a-f0-9]{24}$/.test(proofId) || proofId !== text(input.proof_id, 120) || !proofRecordId || !paymentRef) return;

  const membership = result.membership_write_through;
  const entitlement = membership?.status === "materialized" ? membership : result.entitlement_materialized ? result : null;
  const packageCode = code(entitlement?.package_code || result.package_code || input.package_code);
  if (!VERIFIED_MEMBERSHIP_PACKAGES.has(packageCode)) return;
  return dispatchPaymentNotification({
    bucket: env.PAYMENT_SLIP_EVIDENCE,
    lane: VERIFIED_MEMBERSHIP_CAPTION_LANE,
    eventKey: proofRecordId + ":" + paymentRef,
    payload: {
      proofId, proofRecordId, paymentRef, packageCode,
      action: code(entitlement?.action),
      term: code(entitlement?.membership_term),
      promotion: code(entitlement?.promotion?.code || entitlement?.membership_promotion?.code),
    },
    deliver: record => deliverVerifiedMembershipCaption(env, record.payload),
  });
}

export function drainVerifiedMembershipTelegramProofs(env, options = {}) {
  return drainPaymentNotifications({
    ...options,
    bucket: env.PAYMENT_SLIP_EVIDENCE,
    lane: VERIFIED_MEMBERSHIP_CAPTION_LANE,
    deliver: record => deliverVerifiedMembershipCaption(env, record.payload),
  });
}

async function deliverVerifiedMembershipCaption(env, payload) {
  const { proofId, proofRecordId, paymentRef, packageCode, action, term, promotion } = payload;
  const proof = await loadProof(env, proofId);
  const fields = proof?.fields;
  if (!proof || proof.id !== proofRecordId || text(fields?.payment_ref, 180) !== paymentRef) {
    return { ok: false, retryable: false, error: "verified_caption_proof_mismatch" };
  }
  if (fields.channel !== "web_pay" || code(fields.status) !== "verified") {
    return { ok: false, retryable: false, error: "verified_caption_proof_not_applicable" };
  }
  const note = clean(fields.note);
  if (!/(?:^|;\s*)telegram_delivered=true(?:;|$)/.test(note)) {
    return { ok: false, error: "verified_caption_waiting_for_slip_post" };
  }
  const edit = verifiedMembershipTelegramEdit(fields, {
    proof_verification: { verified: true },
    membership_write_through: {
      status: "materialized", package_code: packageCode, action, membership_term: term, promotion: { code: promotion },
    },
  });
  if (!edit) return { ok: false, retryable: false, error: "verified_caption_post_reference_missing" };
  if (!env.TELEGRAM_WORKER?.fetch || !clean(env.AUTH_SERVICE_PAYMENTS_TO_TELEGRAM)) {
    return { ok: false, error: "verified_caption_telegram_unavailable" };
  }

  const reply = await env.TELEGRAM_WORKER.fetch(new Request("https://telegram-worker/telegram/internal/payments/proof-document", {
    method: "PATCH",
    headers: { authorization: `Bearer ${clean(env.AUTH_SERVICE_PAYMENTS_TO_TELEGRAM)}`, "content-type": "application/json" },
    body: JSON.stringify(edit),
    signal: AbortSignal.timeout(10000),
  }));
  const receipt = await reply.json().catch(() => null);
  return reply.ok && receipt?.ok === true
    ? { ok: true, result: { edited: true } }
    : { ok: false, error: "verified_membership_telegram_edit_failed" };
}

async function loadProof(env, proofId) {
  requireAirtable(env);
  const formula = `{proof_id}='${formulaValue(proofId)}'`;
  const records = await airtableList(env, proofTable(env), { filterByFormula: formula, maxRecords: 2 });
  if (records.length > 1) throw httpError(409, "payment_proof_ambiguous");
  return records[0] || null;
}

async function airtableList(env, tableName, params = {}) {
  const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(clean(env.AIRTABLE_BASE_ID))}/${encodeURIComponent(tableName)}`);
  if (params.filterByFormula) url.searchParams.set("filterByFormula", params.filterByFormula);
  if (params.maxRecords) url.searchParams.set("maxRecords", String(params.maxRecords));
  const request = new Request(url.toString(), { headers: { Authorization: `Bearer ${clean(env.AIRTABLE_API_KEY)}` } });
  const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(request) : await fetch(request);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(payload.records)) throw httpError(response.status || 502, `airtable_${response.status || "malformed"}`);
  if (params.requireComplete && payload.offset) throw httpError(409, "recovery_entitlement_history_incomplete");
  return payload.records;
}

async function airtableGet(env, tableName, recordIdValue) {
  requireAirtable(env);
  const url = `${AIRTABLE_API}/${encodeURIComponent(clean(env.AIRTABLE_BASE_ID))}/${encodeURIComponent(tableName)}/${encodeURIComponent(recordIdValue)}`;
  const request = new Request(url, { headers: { Authorization: `Bearer ${clean(env.AIRTABLE_API_KEY)}` } });
  const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(request) : await fetch(request);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.id) throw httpError(response.status || 502, `airtable_${response.status || "malformed"}`);
  return payload;
}

async function airtableCreate(env, tableName, fields) {
  requireAirtable(env);
  const url = `${AIRTABLE_API}/${encodeURIComponent(clean(env.AIRTABLE_BASE_ID))}/${encodeURIComponent(tableName)}`;
  const request = new Request(url, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${clean(env.AIRTABLE_API_KEY)}`, "Content-Type": "application/json" },
    body: JSON.stringify({ performUpsert: { fieldsToMergeOn: ["payment_ref"] }, records: [{ fields }], typecast: false }),
  });
  const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(request) : await fetch(request);
  const payload = await response.json().catch(() => ({}));
  const record = payload?.records?.[0];
  if (!response.ok || !record?.id) throw httpError(response.status || 502, `airtable_${response.status || "malformed"}`);
  return record;
}

async function airtableUpdate(env, tableName, recordIdValue, fields) {
  requireAirtable(env);
  const url = `${AIRTABLE_API}/${encodeURIComponent(clean(env.AIRTABLE_BASE_ID))}/${encodeURIComponent(tableName)}/${encodeURIComponent(recordIdValue)}`;
  const request = new Request(url, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${clean(env.AIRTABLE_API_KEY)}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fields, typecast: false }),
  });
  const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(request) : await fetch(request);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.id) throw httpError(response.status || 502, `airtable_${response.status || "malformed"}`);
  return payload;
}

function proofTable(env) { return clean(env.AIRTABLE_TABLE_PAYMENT_PROOFS || env.AIRTABLE_TABLE_PAYMENT_PROOFS_ID || "tblfJfM4Sqag9zrLi"); }
function membersTable(env) { return clean(env.AIRTABLE_TABLE_MEMBERS_ID || env.AIRTABLE_TABLE_MEMBERS || CANONICAL_MEMBERS); }
function clientsTable(env) { return clean(env.AIRTABLE_TABLE_CLIENTS_ID || env.AIRTABLE_TABLE_CLIENTS || CANONICAL_CLIENTS); }
function entitlementsTable(env) { return clean(env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS_ID || env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS || CANONICAL_ENTITLEMENTS); }
function renewalTable(env) { return clean(env.AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS_ID || env.AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS || CANONICAL_RENEWALS); }

function requireAirtable(env) {
  if (!clean(env.AIRTABLE_API_KEY) || !clean(env.AIRTABLE_BASE_ID)) throw httpError(503, "airtable_not_ready");
}

async function serviceAuthed(request, expected) {
  const expectedToken = clean(expected);
  if (!expectedToken) return false;
  const direct = clean(request.headers.get("X-Internal-Token"));
  const bearer = clean(request.headers.get("Authorization")).replace(/^Bearer\s+/i, "");
  return constantTimeEqual(direct || bearer, expectedToken);
}

function evidenceUrl(fields = {}) {
  for (const value of [fields.receipt_url, fields.slip_url, fields.evidence_url, fields["Receipt Photo"]]) {
    if (typeof value === "string" && /^https:\/\//i.test(value)) return value.slice(0, 1200);
    if (Array.isArray(value) && value[0] && typeof value[0].url === "string" && /^https:\/\//i.test(value[0].url)) return value[0].url.slice(0, 1200);
  }
  return "";
}

function normalizeStage(value) {
  const stage = code(value);
  if (!PAYMENT_STAGES.has(stage)) throw httpError(400, "invalid_payment_stage");
  return stage;
}

function canonicalPackage(value) {
  const v = code(value);
  if (Object.hasOwn(PUBLIC_MEMBERSHIP_CATALOG, v)) return v;
  if (v === "premium" || v === "private_premium") return "premium";
  if (["standard", "private_standard", "lite", "standard_lite", "standard_basic"].includes(v)) return "standard";
  return "";
}

function positiveAmount(value) {
  if (value == null || clean(value) === "") return null;
  const normalized = clean(value).replace(/,/g, "");
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized)) return null;
  const n = Number(normalized);
  if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) return null;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function linkedIds(value) { return Array.isArray(value) ? value.map((v) => recordId(v)).filter(Boolean) : []; }
function recordId(value) { const v = text(value, 120); return /^rec[A-Za-z0-9]{14}$/.test(v) ? v : ""; }
function lineId(value) { const v = text(value, 100); return /^U[A-Za-z0-9_-]{20,80}$/.test(v) ? v : ""; }
function validDate(value) { const ms = Date.parse(clean(value)); return Number.isFinite(ms) ? new Date(ms) : null; }

// Intake stamps every proof as evidence awaiting official verification. Once the
// owner review has settled the money, the stored note must stop saying so.
// Called only from the verified write; a pending proof keeps the requirement.
export function verifiedProofNoteFields(value) {
  const raw = clean(value);
  if (!raw) return {};
  if (raw.startsWith("{")) {
    let note;
    try { note = JSON.parse(raw); } catch { return {}; }
    if (!note || typeof note !== "object" || Array.isArray(note)) return {};
    const stale = note.official_verification_required === true || note.payment_truth === "unverified"
      || note.payment_intelligence?.official_verification_required === true || note.settlement?.status === "pending";
    if (!stale) return {};
    const next = { ...note, official_verification_required: false, payment_truth: "verified" };
    if (note.payment_intelligence && typeof note.payment_intelligence === "object" && !Array.isArray(note.payment_intelligence)) {
      next.payment_intelligence = { ...note.payment_intelligence, official_verification_required: false };
    }
    if (note.settlement && typeof note.settlement === "object" && !Array.isArray(note.settlement)) {
      next.settlement = { ...note.settlement, status: "settled", authority: "payments-worker", reason: "official_owner_review_verified" };
    }
    return { note: JSON.stringify(next) };
  }
  const next = raw.replace(/(^|;\s*)official_verification_required=true(?=\s*(?:;|$))/g, "$1official_verification_required=false");
  return next === raw ? {} : { note: next };
}

function parseNote(value) {
  try {
    const parsed = JSON.parse(clean(value) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

function email(value) { const v = clean(value).toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : ""; }
function code(value) { return clean(value).toLowerCase().replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 100); }
function text(value, max = 240) { return clean(value).replace(/[\u0000-\u001F\u007F]/g, " ").slice(0, max); }
function clean(value) { return String(value ?? "").trim(); }
function normalizePath(pathname = "") { const path = String(pathname || "/").replace(/\/{2,}/g, "/"); return path.length > 1 ? path.replace(/\/+$/g, "") : path; }
function jsonHeaders() { return new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store, private", "X-MMD-Payment-Authority": "payments-worker" }); }
function json(data, status = 200) { return new Response(JSON.stringify(data), { status, headers: jsonHeaders() }); }

