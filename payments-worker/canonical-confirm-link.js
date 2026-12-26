import { publicMinimumError } from '../shared/create-job-public-minimums.js';
import { CURATED_DEPOSIT_POLICY, validateCuratedPaymentTerms } from "../shared/curated-payment-terms.mjs";
import { validateModelWorkLane, modelWorkLaneForWrite } from "../shared/model-work-lane.mjs";
import {
  createConfirmTokenRecord,
  getConfirmTokenTtlSeconds,
  signConfirmToken,
} from "./index.js";
import { parseSigilMembershipPaymentComponents } from "./sigil-membership-payment-components.js";
import { constantTimeEqual, formulaValue, httpError } from "./lib/payment-primitives.js";
import { parseMarkedJson } from "./confirmation-details.js";
import { beginDoubleMomentDiscount, executeDoubleMomentMutation } from "./double-moment-discount-lane.js";

const AIRTABLE_API = "https://api.airtable.com/v0";
export const CONFIRM_LINK_PATH = "/v1/confirm/link";

const DEFAULT_TABLES = Object.freeze({
  sessions: "tblC98mKWbzmPuNzX",
  payments: "tblWGGJJOx5eBvBZJ",
});

const SESSION_FIELDS = Object.freeze({
  sessionStatus: "fldmwuvOaiCFdzzRa",
  sessionId: "fldLTq2kZbyRv22IA",
  createdAt: "flduULqxy2FIuJuaf",
  amountThb: "fldhwC79ndbnEXSZz",
  paymentRef: "fldojgjSQLaO0uQLX",
  paymentStatus: "fldTY5lE6m0kQf72n",
  clientName: "fldMvnQ0BzDfHUYjT",
  modelName: "flddVz6eoWRHrzIQr",
  modelWorkLane: "fldzYGziqLqTQaoaK",
  jobType: "fldjK3U9bghnj7xUe",
  jobDate: "fldpnqoIsUMfN7y3c",
  startTime: "fldBeG0FkWwa8kgnp",
  endTime: "fldiDSz0wW9Ct9I3P",
  locationName: "fldIiRpaxoafjTkFt",
  googleMapUrl: "fldoUDQ8sH93idPx0",
  note: "fldEcDkF7CH9VixWM",
  notes: "fldwl9Gs5tYlXG5ls",
  payModelThb: "fldlTO5aNfqUmlNWm",
  travelFeeThb: "fld703jI4zQ0CYMHh",
  modelTravelFeeThb: "fldqYkGm9Vd3P366W",
  customerConfirmationUrl: "fldi9ZdoiUXzSv1rI",
  modelConfirmationUrl: "fld0mFma9J9yfEaKb",
});

const PAYMENT_FIELDS = Object.freeze({
  paymentRef: "fldOO6SY49iDw8VBZ",
  sessionId: "fld2wdhBvc8xrV6y5",
  amount: "fldvCSwrUW8OMAooS",
  paymentStatus: "fldEJ1hmm7KwWuI6q",
  paymentMethod: "fldsblzIn0wzan3c9",
  notes: "fldjsZIKoJPawlb2u",
  paymentIntentStatus: "fld04fr3bRJTohO6y",
  verificationStatus: "fldJ7a0Ube9F0bmRy",
  createdAt: "flduxcPpowBxEZSLu",
  paymentStage: "fldrr9g8ZZjqAbdKQ",
  paymentType: "fldydUWHhqVLMkNSC",
  needsBillingReview: "fld42LJQsJZgnbNnL",
  depositStatus: "fldD0mQWTfdmyBAeT",
});

const PAYMENT_STAGES = new Set(["deposit", "final", "tips", "full", "membership"]);
const PAYMENT_TYPES = new Set(["deposit", "final", "tips", "full"]);
const CUSTOMER_DEPOSIT_PERCENT = 30;
const CUSTOMER_DEPOSIT_ROUND_STEP_THB = 1;
const DISCOUNT_KINDS = ["coupon", "discount", "promotion", "special_price"];
const SESSION_NOTE_SNAPSHOT_MARKERS = new Set([
  "[MMD_JOB_HOLD_V1]",
  "[MMD_PENDING_IDENTITY_V1]",
  "[MMD_MEMBERSHIP_ACTION_V1]",
  "[MMD PUBLIC JOB v2]",
  "[MMD SERVICE PRICING v1]",
  "[MMD MODEL PAYOUT BREAKDOWN v1]",
  "[MMD Model Remark v1]",
  "[SIGIL VIP Detail v1]",
  "[SIGIL Partner Snapshot v1]",
]);

export function computeFixedCustomerDeposit(serviceAmountThb) {
  const total = Number(serviceAmountThb);
  if (!Number.isFinite(total) || total <= 0) return 0;
  const raw = (total * CUSTOMER_DEPOSIT_PERCENT) / 100;
  return Math.min(total, Math.ceil(raw / CUSTOMER_DEPOSIT_ROUND_STEP_THB) * CUSTOMER_DEPOSIT_ROUND_STEP_THB);
}

export function isCanonicalConfirmLinkRequest(path, method) {
  return String(method || "").toUpperCase() === "POST" && normalizePath(path) === CONFIRM_LINK_PATH;
}

export async function handleCanonicalConfirmLink(request, env) {
  if (!(await serviceAuthed(request, env))) {
    return json(request, env, { ok: false, error: "service_auth_required" }, 401);
  }

  let body = await request.clone().json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json(request, env, { ok: false, error: "invalid_confirm_link_request" }, 400);
  }
  if (body.operational_status === "pending_client_link" && body.held_job && typeof body.held_job === "object" && !Array.isArray(body.held_job)) {
    body = { ...body.held_job, operational_status: "pending_client_link" };
  }

  let attemptedWrite = null;
  try {
    requireAirtable(env);
    if (env.DOUBLE_MOMENT_COORDINATOR && !env.DOUBLE_MOMENT_DISCOUNT_EXECUTOR && body.session_id) {
      const existing = await findOne(env, sessionsTable(env), "session_id", body.session_id);
      if (existing?.id) return executeDoubleMomentMutation(env, existing.fields || {}, body.session_id, request, "manual");
    }

    const minimumError = publicMinimumError(body);
    if (minimumError) return json(request, env, { ok: false, error: minimumError, creation_outcome: "not_created" }, 422);
    const sessionId = text(body.session_id || makeId("sess"), 180);
    const held = body.operational_status === "pending_client_link";
    const paymentRef = held ? null : text(body.payment_ref || makeId("pay"), 180);
    const clientName = requiredText(body.client_name, "client_name", 240);
    const modelName = requiredText(body.model_name, "model_name", 240);
    const modelWorkLane = validateModelWorkLane(body.model_work_lane);
    const jobType = requiredText(body.job_type, "job_type", 180);
    const jobDate = canonicalDate(body.job_date, "job_date");
    const startRaw = requiredText(body.start_time, "start_time", 80);
    const endRaw = requiredText(body.end_time, "end_time", 80);
    const locationName = requiredText(body.location_name, "location_name", 300);
    const googleMapUrl = text(body.google_map_url, 1000);
    const amountThb = positiveNumber(body.amount_thb ?? body.amount, "amount_thb");
    const travelFeeThb = optionalNonNegativeNumber(body.travel_fee_thb, "travel_fee_thb") ?? 0;
    const modelTravelFeeThb = optionalNonNegativeNumber(body.model_travel_fee_thb, "model_travel_fee_thb") ?? 0;
    const originalAmountCandidate = optionalNonNegativeNumber(
      body.original_amount_thb ?? body.payment_original_amount_thb,
      "original_amount_thb",
    );
    const originalAmountThb = originalAmountCandidate != null && originalAmountCandidate >= amountThb
      ? originalAmountCandidate
      : amountThb;
    const pricingAdjustment = clean(body.pricing_adjustment).toLowerCase();
    const discountThb = Math.max(0, originalAmountThb - amountThb);
    const discountMode = discountThb > 0 && pricingAdjustment === "discount"
      ? (body.discount_mode === "percent" ? "percent" : "amount") : "none";
    const discountPercent = discountMode === "percent" ? Number(body.discount_percent) : null;
    const discountBasis = discountMode === "percent" ? Number(body.discount_basis_thb ?? originalAmountThb) : null;
    const discountRounding = body.discount_rounding === "floor_to_500_baht" ? body.discount_rounding : "cent";
    if (discountMode === "percent") {
      const computed = discountRounding === "floor_to_500_baht"
        ? Math.floor(discountBasis * discountPercent / 100 / 500) * 500
        : Math.round(discountBasis * discountPercent) / 100;
      if (!(discountPercent > 0 && discountPercent <= 100) || !(discountBasis > 0 && discountBasis <= originalAmountThb)
        || Math.abs(computed - discountThb) > 0.001) throw httpError(400, "discount_metadata_mismatch");
    }
    const discountKindRaw = clean(body.discount_kind).toLowerCase();
    const discountKind = discountMode !== "none" && DISCOUNT_KINDS.includes(discountKindRaw) ? discountKindRaw : null;
    const discountReason = discountKind ? clean(body.discount_reason).slice(0, 120) : "";
    const payModelThb = optionalNonNegativeNumber(
      body.pay_model_thb ?? body.pay_model ?? body.model_pay_thb ?? body.model_pay,
      "pay_model_thb",
    );
    const paymentStage = normalizeStage(body.payment_type || body.payment_stage || "deposit");
    const paymentMethod = canonicalPaymentMethod(body.payment_method);
    // Keep machine-readable membership markers on their own lines.
    const rawNote = clean(body.note || body.notes).replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ");
    const note = rawNote.slice(0, 4000);
    const components = parseSigilMembershipPaymentComponents(note, amountThb);
    const serviceAmountThb = body.service_amount_thb != null
      ? positiveNumber(body.service_amount_thb, "service_amount_thb")
      : (components?.service_amount_thb ?? amountThb);
    if (components && components.service_amount_thb !== serviceAmountThb) {
      throw httpError(400, "service_amount_component_mismatch");
    }
    const curatedTerms = body.deposit_policy === CURATED_DEPOSIT_POLICY
      ? validateCuratedPaymentTerms(body.curated_payment_terms, serviceAmountThb) : null;
    if (curatedTerms && (components || held || body.public_job?.schema_version !== "mmd_public_job_v2" ||
        paymentStage !== (curatedTerms.deposit_amount_thb ? "deposit" : "full"))) {
      throw httpError(400, "curated_payment_terms_scope_invalid");
    }
    const privateModelDeposit = !components && paymentStage === "deposit" && ["private_model_v1", "private_model_v2"].includes(body.deposit_policy);
    const requestedPrivatePercent = privateModelDeposit ? Number(body.deposit_percent ?? 30) : null;
    if (privateModelDeposit && (!Number.isInteger(requestedPrivatePercent) || requestedPrivatePercent < 20 || requestedPrivatePercent > 40 || requestedPrivatePercent % 5 !== 0)) {
      throw httpError(400, "invalid_private_model_deposit_percent");
    }
    const publicModelDeposit = !components && paymentStage === "deposit" && body.deposit_policy === "public_model_v1";
    // private_model_v2 is calculated after the discount; v1 links keep the basis they were agreed on.
    const privateAfterDiscount = privateModelDeposit && body.deposit_policy === "private_model_v2";
    const depositBasisThb = (privateModelDeposit && !privateAfterDiscount) || publicModelDeposit ? serviceAmountThb + discountThb : serviceAmountThb;
    const minimumDepositThb = curatedTerms ? curatedTerms.deposit_amount_thb : Math.min(serviceAmountThb, privateModelDeposit ? Math.ceil(depositBasisThb * 20 / 100 / 500) * 500 : Math.ceil((publicModelDeposit ? depositBasisThb * 20 : serviceAmountThb * CUSTOMER_DEPOSIT_PERCENT) / 100));
    let selectedDepositThb = minimumDepositThb;
    if (paymentStage === "deposit") {
      if (body.deposit_percent != null) {
        const requestedPercent = Number(body.deposit_percent);
        if (!Number.isFinite(requestedPercent) || requestedPercent <= 0 || requestedPercent > 100) {
          throw httpError(400, "invalid_deposit_percent");
        }
        if (body.deposit_amount_thb == null) {
          selectedDepositThb = Math.min(serviceAmountThb, Math.max(1, Math.ceil((depositBasisThb * requestedPercent) / 100)));
          if (!components) selectedDepositThb = Math.max(minimumDepositThb, selectedDepositThb);
        }
      }
      if (curatedTerms && body.deposit_amount_thb !== curatedTerms.deposit_amount_thb) throw httpError(400, "curated_deposit_amount_mismatch");
      if (body.deposit_amount_thb != null) {
        selectedDepositThb = positiveNumber(body.deposit_amount_thb, "deposit_amount_thb");
      }
      if (selectedDepositThb > serviceAmountThb) throw httpError(400, "deposit_exceeds_service_amount");
      if (privateModelDeposit) {
        const computed = Math.min(serviceAmountThb, Math.ceil(depositBasisThb * requestedPrivatePercent / 100 / 500) * 500);
        if (body.deposit_amount_thb != null && selectedDepositThb !== computed) throw httpError(400, "private_model_deposit_mismatch");
        selectedDepositThb = computed;
      }
    }
    const selectedDepositPercent = paymentStage === "deposit"
      ? Number(((selectedDepositThb / depositBasisThb) * 100).toFixed(2))
      : null;
    const depositBelowMinimum = paymentStage === "deposit" && selectedDepositThb < minimumDepositThb;
    const depositShortfallThb = depositBelowMinimum ? Math.max(0, minimumDepositThb - selectedDepositThb) : 0;
    // The deposit basis may exclude travel, while the job total must include it once.
    const jobTotalThb = components?.service_amount_thb ?? amountThb;
    const selectedBalanceThb = Math.max(0, jobTotalThb - selectedDepositThb);
    const pricing = paymentStage === "deposit"
      ? {
          full_price_thb: Math.max(originalAmountThb, jobTotalThb),
          discount_mode: discountMode,
          discount_percent: discountPercent,
          discount_basis_thb: discountBasis,
          discount_rounding: discountRounding,
          discount_thb: discountMode !== "none" ? discountThb : 0,
          ...(discountKind ? { discount_kind: discountKind } : {}),
          ...(discountReason ? { discount_reason: discountReason } : {}),
          net_price_thb: jobTotalThb,
          deposit_basis_thb: depositBasisThb,
          ...(curatedTerms ? { deposit_policy: CURATED_DEPOSIT_POLICY, balance_due_when: curatedTerms.balance_due_when } : privateModelDeposit ? { deposit_policy: body.deposit_policy, deposit_requested_percent: requestedPrivatePercent } : publicModelDeposit ? { deposit_policy: "public_model_v1", deposit_requested_percent: 20 } : {}),
          deposit_minimum_percent: curatedTerms ? null : privateModelDeposit || publicModelDeposit ? 20 : CUSTOMER_DEPOSIT_PERCENT,
          deposit_minimum_thb: minimumDepositThb,
          deposit_percent: selectedDepositPercent,
          deposit_due_thb: selectedDepositThb,
          deposit_received_thb: 0,
          deposit_below_minimum: depositBelowMinimum,
          deposit_shortfall_thb: depositShortfallThb,
          balance_thb: selectedBalanceThb,
          deposit_round_step_thb: curatedTerms ? null : privateModelDeposit ? 500 : CUSTOMER_DEPOSIT_ROUND_STEP_THB,
          deposit_rounding: curatedTerms ? null : privateModelDeposit ? "ceil_to_500_baht" : "ceil_to_baht",
        }
      : discountMode === "none" && !curatedTerms ? null : {
          full_price_thb: originalAmountThb, discount_mode: discountMode,
          discount_percent: discountPercent, discount_basis_thb: discountBasis,
          discount_rounding: discountRounding, discount_thb: discountMode === "none" ? 0 : discountThb,
          ...(discountKind ? { discount_kind: discountKind } : {}),
          ...(discountReason ? { discount_reason: discountReason } : {}),
          ...(curatedTerms ? { deposit_policy: CURATED_DEPOSIT_POLICY, balance_due_when: curatedTerms.balance_due_when } : {}),
          net_price_thb: jobTotalThb, deposit_due_thb: 0, deposit_received_thb: 0, balance_thb: jobTotalThb,
        };
    const holdMarker = held
      ? `[MMD_JOB_HOLD_V1] ${JSON.stringify({ status: "pending_client_link", confirmation_hold: true, dispatch_hold: true, entitlement_release_hold: true })}`
      : "";
    const storedNote = boundedSessionNote(rawNote, holdMarker, pricing);
    const createdAt = new Date().toISOString();

    const { startAt, endAt } = canonicalJobWindow(jobDate, startRaw, endRaw);

    const issuedAt = Math.floor(Date.now() / 1000);
    const expiresAt = issuedAt + getConfirmTokenTtlSeconds(env);
    const signingSecret = clean(env.PAYMENT_CONFIRMATION_SIGNING_SECRET || env.CONFIRM_KEY);
    if (!held && !signingSecret) throw httpError(503, "missing_payment_confirmation_signing_secret");

    const customerClaims = {
      kind: "customer_confirm",
      role: "customer",
      session_id: sessionId,
      payment_ref: paymentRef,
      payment_type: paymentStage,
      iat: issuedAt,
      exp: expiresAt,
    };
    const modelClaims = {
      kind: "model_confirm",
      role: "model",
      session_id: sessionId,
      payment_ref: paymentRef,
      payment_type: paymentStage,
      iat: issuedAt,
      exp: expiresAt,
    };

    const customerToken = held ? null : await signConfirmToken(customerClaims, signingSecret);
    const modelToken = held ? null : await signConfirmToken(modelClaims, signingSecret);
    const webBase = clean(env.WEB_BASE_URL || "https://mmdbkk.com").replace(/\/+$/, "");
    const customerPage = absoluteUrl(body.confirm_page || "/confirm/job-confirmation", webBase);
    const modelPage = absoluteUrl(body.model_confirm_page || "/confirm/job-model", webBase);
    const customerConfirmationUrl = held ? undefined : `${customerPage}?t=${encodeURIComponent(customerToken)}`;
    const modelConfirmationUrl = held ? undefined : `${modelPage}?t=${encodeURIComponent(modelToken)}`;
    // The customer payment surface is the only pre-approval URL that may be
    // handed out. Confirmation URLs are stored for post-payment dispatch.
    const customerPaymentUrl = held ? undefined : `${webBase}/sigil/pay?t=${encodeURIComponent(customerToken)}`;

    const sessionFields = compact({
      [field(env.AT_SESSIONS__SESSION_ID, SESSION_FIELDS.sessionId)]: sessionId,
      [SESSION_FIELDS.sessionStatus]: "Pending",
      [field(env.AT_SESSIONS__PAYMENT_STATUS, SESSION_FIELDS.paymentStatus)]: "pending",
      [field(env.AT_SESSIONS__PAYMENT_REF, SESSION_FIELDS.paymentRef)]: paymentRef || undefined,
      [field(env.AT_SESSIONS__AMOUNT_THB, SESSION_FIELDS.amountThb)]: jobTotalThb,
      [SESSION_FIELDS.payModelThb]: payModelThb,
      [SESSION_FIELDS.travelFeeThb]: travelFeeThb,
      [SESSION_FIELDS.modelTravelFeeThb]: modelTravelFeeThb,
      [SESSION_FIELDS.clientName]: clientName,
      [SESSION_FIELDS.modelName]: modelName,
      [field(env.AT_SESSIONS__MODEL_WORK_LANE, SESSION_FIELDS.modelWorkLane)]: modelWorkLane,
      [SESSION_FIELDS.jobType]: jobType,
      [SESSION_FIELDS.jobDate]: jobDate,
      [SESSION_FIELDS.startTime]: startAt,
      [SESSION_FIELDS.endTime]: endAt,
      [SESSION_FIELDS.locationName]: locationName,
      [SESSION_FIELDS.googleMapUrl]: googleMapUrl || undefined,
      [SESSION_FIELDS.note]: storedNote || undefined,
      [SESSION_FIELDS.notes]: storedNote || undefined,
      [SESSION_FIELDS.createdAt]: createdAt,
      [SESSION_FIELDS.customerConfirmationUrl]: customerConfirmationUrl,
      [SESSION_FIELDS.modelConfirmationUrl]: modelConfirmationUrl,
    });

    // Session payment truth is `payment_status`. Do not write the legacy
    // nonexistent `Payment Status`, generic `status=pending`, or payment_type
    // fields into Sessions.
    attemptedWrite = { session_id: sessionId, payment_ref: paymentRef };
    const sessionWrite = await upsertRecord(env, {
      table: sessionsTable(env),
      lookupFieldName: "session_id",
      lookupValue: sessionId,
      fields: sessionFields,
    });

    if (held) {
      return json(request, env, {
        ok: true, authority: "payments-worker", schema: "canonical_confirm_link_v1",
        session_id: sessionId, payment_ref: null, session_write: sessionWrite,
        operational_status: "pending_client_link", confirmations_held: true,
        dispatch_held: true, entitlement_release_held: true,
        pricing_breakdown: pricing || components,
      });
    }

    const paymentFields = compact({
      [field(env.AT_PAYMENTS__PAYMENT_REF, PAYMENT_FIELDS.paymentRef)]: paymentRef,
      [PAYMENT_FIELDS.sessionId]: sessionId,
      // Combined membership renewal keeps its separately itemized full
      // customer payment contract. Ordinary jobs store only the fixed rounded
      // service deposit as the initial Payment intent.
      [field(env.AT_PAYMENTS__AMOUNT, PAYMENT_FIELDS.amount)]: paymentStage === "deposit" && !components ? selectedDepositThb : amountThb,
      [field(env.AT_PAYMENTS__PAYMENT_STATUS, PAYMENT_FIELDS.paymentStatus)]: "Pending",
      [field(env.AT_PAYMENTS__PAYMENT_METHOD, PAYMENT_FIELDS.paymentMethod)]: paymentMethod,
      [field(env.AT_PAYMENTS__NOTES, PAYMENT_FIELDS.notes)]: note || undefined,
      [field(env.AT_PAYMENTS__VERIFICATION_STATUS, PAYMENT_FIELDS.verificationStatus)]: "pending_review",
      [field(env.AT_PAYMENTS__PAYMENT_INTENT_STATUS, PAYMENT_FIELDS.paymentIntentStatus)]: "Pending Confirmation",
      [field(env.AT_PAYMENTS__CREATED_AT, PAYMENT_FIELDS.createdAt)]: createdAt,
      [PAYMENT_FIELDS.paymentStage]: paymentStage,
      [PAYMENT_FIELDS.paymentType]: PAYMENT_TYPES.has(paymentStage) ? paymentStage : undefined,
      [field(env.AT_PAYMENTS__NEEDS_BILLING_REVIEW, PAYMENT_FIELDS.needsBillingReview)]: depositBelowMinimum || undefined,
      [field(env.AT_PAYMENTS__DEPOSIT_STATUS, PAYMENT_FIELDS.depositStatus)]: paymentStage === "deposit"
        ? (depositBelowMinimum ? "under_minimum_review" : "minimum_met")
        : undefined,
    });

    // Payment Reference is canonical. Never write the read-only compatibility
    // formula field named `payment_ref` in Payments.
    const paymentWrite = await upsertRecord(env, {
      table: paymentsTable(env),
      lookupFieldName: "Payment Reference",
      lookupValue: paymentRef,
      fields: paymentFields,
    });

    await Promise.all([
      createConfirmTokenRecord(env, customerToken, customerClaims),
      createConfirmTokenRecord(env, modelToken, modelClaims),
    ]);

    try {
      await telegramSend(env, [
        curatedTerms?.deposit_amount_thb === 0 ? "🗓️ <b>CURATED · ชำระเมื่อจบงาน</b>" : "💳 <b>PAYMENT INTENT CREATED</b>",
        `Session: <code>${escapeHtml(sessionId)}</code>`,
        `Payment Ref: <code>${escapeHtml(paymentRef)}</code>`,
        `Client: <b>${escapeHtml(clientName)}</b>`,
        `Model: <b>${escapeHtml(modelName)}</b>`,
        `Type: <b>${escapeHtml(jobType)}</b>`,
        `Amount: <b>${Number(amountThb)} THB</b>`,
        paymentStage === "deposit" ? `Deposit received/expected: <b>${Number(selectedDepositThb)} THB</b> (${selectedDepositPercent}%)` : "",
        depositBelowMinimum ? `⚠️ <b>UNDER ${privateModelDeposit ? 20 : 30}% — OWNER REVIEW</b> · minimum ${Number(minimumDepositThb)} THB · short ${Number(depositShortfallThb)} THB` : "",
        payModelThb != null ? `Pay Model: <b>${Number(payModelThb)} THB</b>` : "",
      ].filter(Boolean).join("\n"));
    } catch (_) {}

    return json(request, env, {
      ok: true,
      authority: "payments-worker",
      schema: "canonical_confirm_link_v1",
      session_id: sessionId,
      payment_ref: paymentRef,
      customer_t: customerToken,
      model_t: modelToken,
      customer_payment_url: customerPaymentUrl,
      // Internal service response only. The admin-worker must hold these until
      // official payment approval before exposing/dispatching them.
      customer_confirmation_url: customerConfirmationUrl,
      model_confirmation_url: modelConfirmationUrl,
      payment_write: paymentWrite,
      session_write: sessionWrite,
      pricing_breakdown: pricing || components,
    });
  } catch (error) {
    const status = Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599
      ? error.status
      : 500;
    return json(request, env, {
      ok: false,
      authority: "payments-worker",
      error: clean(error?.message || error || "canonical_confirm_link_failed"),
      ...(attemptedWrite ? { creation_outcome: "unknown", ...attemptedWrite } : { creation_outcome: "not_created" }),
    }, status);
  }
}

function sessionsTable(env) {
  return clean(env.AIRTABLE_TABLE_SESSIONS || "") || DEFAULT_TABLES.sessions;
}

function paymentsTable(env) {
  return clean(env.AIRTABLE_TABLE_PAYMENTS || "") || DEFAULT_TABLES.payments;
}

async function upsertRecord(env, { table, lookupFieldName, lookupValue, fields }) {
  const existing = await findOne(env, table, lookupFieldName, lookupValue);
  if (table === sessionsTable(env)) {
    const laneField = field(env.AT_SESSIONS__MODEL_WORK_LANE, SESSION_FIELDS.modelWorkLane);
    if (existing?.id) {
      const current = existing.fields?.[laneField] ?? existing.fields?.model_work_lane;
      const lane = modelWorkLaneForWrite(fields[laneField], current);
      if (lane === undefined) delete fields[laneField];
      else fields[laneField] = lane;
    } else if (fields[laneField] === undefined) {
      // Preserve old callers without classifying them as Public by default.
      fields[laneField] = "needs_review";
    }
  }
  if (existing?.id) {
    let discountLane;
    if (table === sessionsTable(env)) {
      const pricing = parseMarkedJson(fields[SESSION_FIELDS.note] || fields[SESSION_FIELDS.notes] || "", "SIGIL Pricing v1");
      if (pricing && (pricing.discount_mode !== "none" || Number(pricing.discount_thb) > 0)) {
        discountLane = await beginDoubleMomentDiscount(env, existing.fields || {}, lookupValue, "manual-discount:" + lookupValue + ":" + JSON.stringify(pricing));
      }
    }
    const updated = await airtableRequest(
      env,
      `${encodeURIComponent(table)}/${encodeURIComponent(existing.id)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ fields, typecast: false }),
      },
    );
    await discountLane?.complete();
    return { ok: true, mode: "update", record_id: updated?.id || existing.id };
  }

  const created = await airtableRequest(env, encodeURIComponent(table), {
    method: "POST",
    body: JSON.stringify({ records: [{ fields }], typecast: false }),
  });
  const record = created?.records?.[0];
  if (!record?.id) throw httpError(502, "airtable_create_malformed");
  return { ok: true, mode: "create", record_id: record.id };
}

async function findOne(env, table, fieldName, value) {
  const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(clean(env.AIRTABLE_BASE_ID))}/${encodeURIComponent(table)}`);
  url.searchParams.set("maxRecords", "2");
  url.searchParams.set("filterByFormula", `{${fieldName}}='${formulaValue(value)}'`);
  const payload = await airtableRequest(env, url.toString(), { method: "GET" }, true);
  const records = Array.isArray(payload?.records) ? payload.records : [];
  if (records.length > 1) throw httpError(409, `airtable_${safeCode(fieldName)}_ambiguous`);
  return records[0] || null;
}

async function airtableRequest(env, pathOrUrl, init = {}, absolute = false) {
  requireAirtable(env);
  const url = absolute
    ? pathOrUrl
    : `${AIRTABLE_API}/${encodeURIComponent(clean(env.AIRTABLE_BASE_ID))}/${pathOrUrl}`;
  const request = new Request(url, {
    ...init,
    signal: init.signal || (env.DOUBLE_MOMENT_DISCOUNT_EXECUTOR ? AbortSignal.timeout(8000) : undefined),
    headers: {
      Authorization: `Bearer ${clean(env.AIRTABLE_API_KEY)}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  const response = env.AIRTABLE_HTTP?.fetch
    ? await env.AIRTABLE_HTTP.fetch(request)
    : await fetch(request);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = text(payload?.error?.message || payload?.error?.type || `HTTP ${response.status}`, 300);
    throw httpError(response.status || 502, `airtable_${response.status}:${detail}`);
  }
  return payload;
}

function requireAirtable(env) {
  if (!clean(env.AIRTABLE_BASE_ID) || !clean(env.AIRTABLE_API_KEY)) {
    throw httpError(503, "airtable_not_ready");
  }
}

async function serviceAuthed(request, env) {
  const direct = clean(request.headers.get("X-Internal-Token"));
  const bearer = clean(request.headers.get("Authorization")).replace(/^Bearer\s+/i, "");
  const candidate = direct || bearer;
  const expected = [
    clean(env.AUTH_SERVICE_ADMIN_TO_PAYMENTS),
    clean(env.AUTH_SERVICE_IMMIGRATE_TO_PAYMENTS),
  ].filter(Boolean);
  if (!candidate || !expected.length) return false;
  for (const secret of expected) {
    if (await constantTimeEqual(candidate, secret)) return true;
  }
  return false;
}

function canonicalJobWindow(jobDate, startRaw, endRaw) {
  const startClock = parseClock(startRaw);
  const endClock = parseClock(endRaw);
  const startAt = canonicalDateTime(jobDate, startRaw, 0);
  let endDayOffset = 0;
  if (startClock && endClock && endClock.totalMinutes <= startClock.totalMinutes) endDayOffset = 1;
  const endAt = canonicalDateTime(jobDate, endRaw, endDayOffset);
  if (Date.parse(endAt) <= Date.parse(startAt)) throw httpError(400, "end_time_must_be_after_start_time");
  return { startAt, endAt };
}

function canonicalDateTime(jobDate, value, dayOffset) {
  const raw = clean(value);
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) {
    if (!Number.isFinite(Date.parse(raw))) throw httpError(400, "invalid_job_datetime");
    return raw;
  }
  const clock = parseClock(raw);
  if (!clock) throw httpError(400, "invalid_job_time");
  const date = dayOffset ? addDays(jobDate, dayOffset) : jobDate;
  return `${date}T${String(clock.hour).padStart(2, "0")}:${String(clock.minute).padStart(2, "0")}:${String(clock.second).padStart(2, "0")}+07:00`;
}

function parseClock(value) {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(clean(value));
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = Number(match[3] || 0);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) return null;
  return { hour, minute, second, totalMinutes: hour * 60 + minute };
}

function addDays(date, days) {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return value.toISOString().slice(0, 10);
}

function canonicalDate(value, name) {
  const raw = clean(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw httpError(400, `${name}_invalid`);
  const parsed = new Date(`${raw}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== raw) {
    throw httpError(400, `${name}_invalid`);
  }
  return raw;
}

function normalizeStage(value) {
  const stage = clean(value).toLowerCase();
  if (!PAYMENT_STAGES.has(stage)) throw httpError(400, "invalid_payment_stage");
  return stage;
}

// Reserve space for complete machine snapshots before truncating operator text.
function boundedSessionNote(note, holdMarker, pricing) {
  const limit = 4000;
  const isCurated = pricing?.deposit_policy === CURATED_DEPOSIT_POLICY;
  note = note.split("\n").filter(line => {
    if (!line.trimStart().startsWith("[SIGIL Pricing v1]")) return true;
    return !isCurated && parseMarkedJson(line, "SIGIL Pricing v1")?.deposit_policy !== CURATED_DEPOSIT_POLICY;
  }).join("\n");
  const existingPricing = isCurated ? null : parseMarkedJson(note.slice(0, limit), "SIGIL Pricing v1");
  const snapshot = existingPricing ?? pricing;
  const pricingMarker = snapshot ? `[SIGIL Pricing v1] ${JSON.stringify(snapshot)}` : "";
  const completeNote = [holdMarker, note, existingPricing ? "" : pricingMarker].filter(Boolean).join("\n");
  if (completeNote.length <= limit) return completeNote;

  const protectedLines = [holdMarker].filter(Boolean);
  const humanLines = [];
  const lines = note.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const match = /^(\[[^\]\n]+\])\s*\{.*\}$/.exec(trimmed);
    if (match?.[1] === "[SIGIL Pricing v1]") continue;
    if (SESSION_NOTE_SNAPSHOT_MARKERS.has(match?.[1]) ||
      /^\[MMD_JOB_HOLD_RELEASED_V1\] \d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(trimmed)) {
      protectedLines.push(line);
    } else if (trimmed === "[SIGIL Partner Snapshot v1]" && /^\{.*\}$/.test(lines[i + 1]?.trim() ?? "")) {
      protectedLines.push(line, lines[++i]);
    } else {
      humanLines.push(line);
    }
  }
  if (pricingMarker) protectedLines.push(pricingMarker);
  const machineNote = protectedLines.join("\n");
  if (machineNote.length > limit) throw httpError(400, "session_note_snapshots_too_large");
  const humanBudget = limit - machineNote.length - (machineNote ? 1 : 0);
  const humanNote = humanLines.join("\n").slice(0, Math.max(0, humanBudget));
  return [machineNote, humanNote].filter(Boolean).join("\n");
}

function canonicalPaymentMethod(value) {
  const raw = clean(value).toLowerCase();
  if (!raw) return undefined;
  if (raw.includes("prompt")) return "PromptPay";
  if (raw.includes("bank")) return "Bank Transfer";
  if (raw.includes("credit") || raw.includes("paypal") || raw.includes("card")) return "Credit Card";
  if (raw.includes("cash")) return "Cash";
  return "Other";
}

function positiveNumber(value, name) {
  const number = numeric(value);
  if (number == null || number <= 0) throw httpError(400, `${name}_must_be_positive_number`);
  return number;
}

function optionalNonNegativeNumber(value, name) {
  if (value == null || clean(value) === "") return undefined;
  const number = numeric(value);
  if (number == null || number < 0) throw httpError(400, `${name}_must_be_non_negative_number`);
  return number;
}

function numeric(value) {
  const raw = clean(value).replace(/,/g, "");
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw)) return null;
  const number = Number(raw);
  return Number.isFinite(number) ? number : null;
}

function requiredText(value, name, max) {
  const result = text(value, max);
  if (!result) throw httpError(400, `${name}_required`);
  return result;
}

function makeId(prefix) {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

function absoluteUrl(value, base) {
  const raw = clean(value);
  if (/^https?:\/\//i.test(raw)) return raw;
  return `${base}${raw.startsWith("/") ? "" : "/"}${raw}`;
}

async function telegramSend(env, message) {
  const service = env.TELEGRAM_WORKER;
  const token = clean(env.AUTH_SERVICE_PAYMENTS_TO_TELEGRAM);
  if (!service || typeof service.fetch !== "function" || !token) return;
  await service.fetch(new Request("https://telegram-worker.internal/telegram/internal/send", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${token}`,
    },
    body: JSON.stringify({
      flow: "payment",
      text: message,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
  }));
}

function field(configured, fallback) {
  return clean(configured) || fallback;
}

function compact(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));
}

function safeCode(value) {
  return clean(value).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80);
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function text(value, max = 240) {
  return clean(value).replace(/[\u0000-\u001F\u007F]/g, " ").slice(0, max);
}

function clean(value) {
  return String(value ?? "").trim();
}

function normalizePath(pathname = "") {
  const path = String(pathname || "/").replace(/\/{2,}/g, "/");
  return path.length > 1 ? path.replace(/\/+$/g, "") : path;
}

function json(request, env, data, status = 200) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, private",
    "X-MMD-Payment-Authority": "payments-worker",
  });
  const origin = clean(request.headers.get("Origin"));
  const allow = clean(env.ALLOWED_ORIGINS)
    .replace(/^"|"$/g, "")
    .split(",")
    .map((item) => item.trim().replace(/^"|"$/g, ""))
    .filter(Boolean);
  if (origin && allow.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  }
  return new Response(JSON.stringify(data), { status, headers });
}
