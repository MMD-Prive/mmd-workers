import { isPartnerManagedJob } from "./job-create-contract.js";
import { parseSigilMembershipPaymentComponents } from "../../shared/sigil-membership-payment-components.mjs";
const OPTIONS = ["mk", "burn", "live", "group", "gg", "pk", "other"];
export const DISCOUNT_KINDS = ["coupon", "discount", "promotion", "special_price"];
const DISCOUNT_STEP_THB = 500;
export const SERVICE_PRICING_MARKER = "[MMD SERVICE PRICING v1]";
const money = value => typeof value === "number" && Number.isFinite(value) && value >= 0 && Number.isSafeInteger(Math.round(value * 100)) && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
const sameMoney = (left, right) => money(left) && money(right) && Math.round(left * 100) === Math.round(right * 100);
const total = (base, addons, key) => Math.round((base + addons.reduce((sum, a) => sum + a[key], 0)) * 100) / 100;

const round2 = value => Math.round(value * 100) / 100;
export function jobTotalWithTravel(serviceAmount, customerAmount, travelFee, note = "") {
  const total = Number(customerAmount);
  const travel = Number(travelFee ?? 0);
  if (travel <= 0 || !sameMoney(total, round2(serviceAmount + travel))) return serviceAmount;
  const components = parseSigilMembershipPaymentComponents(note, total);
  return components?.service_amount_thb ?? total;
}

/** Optional discount record. customer_request: MMD absorbs it alone. promotion: split 50/50 with the working model. */
function validateDiscount(d, gross, fail) {
  if (d === undefined || d === null) return null;
  if (typeof d !== "object" || !["customer_request", "promotion"].includes(d.mode) || !["amount", "percent"].includes(d.type)
    || !money(d.value) || d.value <= 0 || !money(d.amount_thb) || d.amount_thb <= 0 || d.amount_thb >= gross) fail();
  const rounding = d.rounding === "floor_to_500_baht" ? d.rounding : "cent";
  const percentageAmount = rounding === "floor_to_500_baht"
    ? Math.floor(gross * d.value / 100 / 500) * 500 : Math.round(gross * d.value) / 100;
  if (d.type === "percent" && (d.value > 100 || !sameMoney(percentageAmount, d.amount_thb))) fail();
  if (d.type === "amount" && !sameMoney(d.value, d.amount_thb)) fail();
  if (d.amount_thb > gross * 0.25 + 1e-6) fail();
  const modelShare = d.mode === "promotion" ? Math.floor(d.amount_thb * 100 / 2) / 100 : 0;
  if (!sameMoney(d.model_share_thb, modelShare) || !sameMoney(d.mmd_share_thb, round2(d.amount_thb - modelShare))) fail();
  const manualAmount = d.entry_mode === "manual_amount";
  if (d.entry_mode !== undefined && !manualAmount) fail();
  const reason = typeof d.reason === "string" ? d.reason.trim().slice(0, 200) : "";
  if (d.mode === "promotion" && !reason) fail();
  if (manualAmount && (d.type !== "amount" || !Number.isSafeInteger(d.amount_thb) ||
    !DISCOUNT_KINDS.includes(d.kind) || !reason)) fail();
  // Customer-visible discount kind. Only promotion is shared with the model; every other kind is absorbed by MMD.
  let kind;
  if (d.kind !== undefined) {
    if (!DISCOUNT_KINDS.includes(d.kind) || (d.kind === "promotion") !== (d.mode === "promotion")) fail();
    if (!manualAmount && (d.amount_thb % DISCOUNT_STEP_THB !== 0 || d.amount_thb < DISCOUNT_STEP_THB)) fail();
    kind = d.kind;
  }
  return { mode: d.mode, type: d.type, value: d.value, amount_thb: d.amount_thb, mmd_share_thb: round2(d.amount_thb - modelShare),
    model_share_thb: modelShare, ...(manualAmount ? { entry_mode: "manual_amount" } : {}), ...(d.type === "percent" ? { rounding, basis_thb: gross } : {}), ...(kind ? { kind } : {}), ...(reason ? { reason } : {}) };
}

function modelAdjustment(amount, standard, adjustment, type, value, reason, fail) {
  if (standard === undefined && adjustment === undefined) return {};
  if (!money(standard) || standard <= 0 || !Number.isFinite(adjustment)
    || !sameMoney(standard + adjustment, amount)) fail();
  const mode = type || "amount";
  const input = value ?? adjustment;
  if (!["amount", "percent"].includes(mode) || !Number.isFinite(input)) fail();
  const expected = mode === "percent" ? round2(standard * input / 100) : input;
  if (Math.abs(expected - adjustment) > 0.001) fail();
  const explanation = typeof reason === "string" ? reason.trim().slice(0, 200) : "";
  if (type && adjustment !== 0 && !explanation) fail();
  return { standard, adjustment, type: mode, value: input, reason: explanation };
}

export function validateJobCustomerDiscount(body) {
  if (body.customer_discount == null) return null;
  const fail = () => { const error = new Error("Invalid customer discount metadata.");
    error.code = "customer_discount_invalid"; error.status = 400; throw error; };
  const gross = Number(body.original_amount_thb) - Number(body.travel_fee_thb || 0);
  const discount = validateDiscount(body.customer_discount, gross, fail);
  if (!discount.reason) fail();
  if (!money(gross) || !sameMoney(gross - discount.amount_thb, body.service_amount_thb)) fail();
  if (body.job_visibility !== "private" && discount.model_share_thb > 0) fail();
  return { ...discount, basis_thb: gross };
}

export function validateJobModelRate(body) {
  const rate = body.model_rate;
  if (rate == null) return null;
  const fail = () => { const error = new Error("Invalid model rate metadata.");
    error.code = "model_rate_invalid"; error.status = 400; throw error; };
  const value = modelAdjustment(rate.amount_thb, rate.standard_amount_thb,
    rate.job_adjustment_thb, rate.adjustment_type, rate.adjustment_value, rate.adjustment_reason, fail);
  if (value.standard === undefined || !sameMoney(rate.amount_thb, body.pay_model_thb)) fail();
  return { version: 1, model_base_payout_thb: rate.amount_thb, model_total_payout_thb: rate.amount_thb,
    model_standard_base_rate_thb: value.standard, model_base_job_adjustment_thb: value.adjustment,
    model_base_adjustment_type: value.type, model_base_adjustment_value: value.value,
    model_base_adjustment_reason: value.reason, addons: [] };
}

/** Optional, backward-compatible quote envelope. Never grants membership or changes settlement policy. */
export function validateJobServicePricing(body) {
  if (body?.service_pricing === undefined) return null;
  const p = body.service_pricing;
  const partnerManaged = isPartnerManagedJob(body);
  const fail = () => { const error = new Error("Invalid service pricing breakdown or aggregate amounts.");
    error.code = "service_pricing_invalid"; error.status = 400; throw error; };
  const publicJob = body?.work?.job_visibility === "public" && body.job_visibility === "public";
  const travelFee = body.travel_fee_thb ?? p?.travel_fee_thb ?? 0;
  const modelTravelFee = body.model_travel_fee_thb ?? p?.model_travel_fee_thb ?? 0;
  if (!p || p.version !== 1 || p.currency !== "THB" || !["direct", "platform"].includes(p.settlement_mode)
    || (!partnerManaged && p.settlement_mode !== (publicJob ? "direct" : body?.private_access?.settlement_mode)) || !Array.isArray(p.addons)
    || p.addons.length > OPTIONS.length || !money(p.client_base_amount_thb) || p.client_base_amount_thb <= 0) fail();
  if (!money(travelFee) || !money(modelTravelFee)
    || (p.travel_fee_thb !== undefined && !sameMoney(p.travel_fee_thb, travelFee))
    || (p.model_travel_fee_thb !== undefined && !sameMoney(p.model_travel_fee_thb, modelTravelFee))) fail();
  if ((!publicJob && body?.work?.job_visibility !== "private") || !money(body.amount_thb) || body.amount_thb <= 0) fail();
  if ((partnerManaged || p.settlement_mode === "platform") && [body.pay_model_thb, body.model_payout_thb,
    body?.model_payout?.amount_thb, body?.payment?.model_payout_thb].some(value => value !== undefined)) fail();
  const requested = body?.work?.service_options ?? [];
  if (!Array.isArray(requested) || new Set(requested).size !== requested.length || requested.some(o => !OPTIONS.includes(o))) fail();
  if (publicJob && (!requested.length || requested.some(option => !["gg", "pk"].includes(option)))) fail();
  if (new Set(p.addons.map(a => a?.option)).size !== p.addons.length || p.addons.length !== requested.length) fail();
  for (const a of p.addons) {
    if (a?.option === "other" && (typeof a.label !== "string" || !a.label.trim() || a.label.length > 40 || /[\r\n]/.test(a.label))) fail();
    if (!a || !requested.includes(a.option) || !money(a.client_amount_thb) || (partnerManaged ? a.model_payout_thb !== null : !money(a.model_payout_thb))) fail();
  }
  const clientGross = total(p.client_base_amount_thb, p.addons, "client_amount_thb");
  const discount = validateDiscount(p.discount, clientGross, fail);
  // With a discount: client_gross_amount_thb is the pre-discount quote, client_total_amount_thb the discounted amount.
  if (discount && p.client_gross_amount_thb !== clientGross) fail();
  const clientTotal = discount ? round2(clientGross - discount.amount_thb) : clientGross;
  if (!money(clientTotal) || p.client_total_amount_thb !== clientTotal) fail();
  const note = body.note || body?.notes?.operation_note || body?.notes?.handling_note || body.notes || "";
  let components;
  try { components = parseSigilMembershipPaymentComponents(note, body.amount_thb); }
  catch { fail(); }
  // Only the existing, official-verification-bound renewal marker can explain
  // a non-service payment component. It does not grant or renew membership.
  const serviceCharge = round2(clientTotal + travelFee);
  const customerTotal = components?.customer_total_thb ?? serviceCharge;
  if (components && (components.service_amount_thb !== serviceCharge || components.customer_total_thb !== customerTotal)) fail();
  if (!sameMoney(body.amount_thb, customerTotal)) fail();
  const depositBases = [body.service_amount_thb, body?.payment?.service_amount_thb].filter(amount => amount !== undefined);
  // Create Job excludes travel from the deposit basis. Legacy callers may include it.
  for (const amount of depositBases) {
    if (!sameMoney(amount, depositBases[0]) ||
      (!sameMoney(amount, serviceCharge) && (components || !sameMoney(amount, clientTotal)))) fail();
  }
  // original_amount_thb is the pre-discount amount when a discount is declared.
  if (body.original_amount_thb !== undefined && !sameMoney(body.original_amount_thb, round2((discount ? clientGross : clientTotal) + travelFee))) fail();
  if (body?.payment?.amount_thb !== undefined && !sameMoney(body.payment.amount_thb, customerTotal)) fail();
  // Partner quotes cover settlement with the partner; MMD does not issue a model payout.
  const needsModel = !partnerManaged && (p.settlement_mode === "direct" || p.addons.length > 0);
  if (needsModel && (!money(p.model_base_payout_thb) || p.model_base_payout_thb <= 0)) fail();
  if (discount && !needsModel && discount.model_share_thb > 0) fail();
  const modelGross = needsModel ? total(p.model_base_payout_thb, p.addons, "model_payout_thb") : null;
  if (discount && needsModel && p.model_gross_payout_thb !== modelGross) fail();
  const modelServiceTotal = needsModel ? (discount ? round2(modelGross - discount.model_share_thb) : modelGross) : null;
  const modelTotal = needsModel ? round2(modelServiceTotal + modelTravelFee) : null;
  if ((needsModel && !money(modelTotal)) || p.model_total_payout_thb !== modelTotal
    || (!needsModel && p.model_base_payout_thb !== null)) fail();
  if (!partnerManaged && p.settlement_mode === "direct") {
    for (const amount of [body.pay_model_thb, body.model_payout_thb, body?.model_payout?.amount_thb, body?.payment?.model_payout_thb]) {
      if (amount !== undefined && amount !== modelTotal) fail();
    }
    if (body.pay_model_thb !== modelTotal) fail();
  }
  const baseAdjustment = needsModel ? modelAdjustment(p.model_base_payout_thb,
    p.model_standard_base_rate_thb, p.model_base_job_adjustment_thb,
    p.model_base_adjustment_type, p.model_base_adjustment_value, p.model_base_adjustment_reason, fail) : {};
  const addonAdjustments = p.addons.map(a => modelAdjustment(a.model_payout_thb,
    a.model_standard_rate_thb, a.model_job_adjustment_thb,
    a.model_adjustment_type, a.model_adjustment_value, a.model_adjustment_reason, fail));
  // Persist only validated bounded fields, never arbitrary browser metadata.
  const snapshot = { version: 1, currency: "THB", settlement_mode: p.settlement_mode,
    client_base_amount_thb: p.client_base_amount_thb, model_base_payout_thb: p.model_base_payout_thb,
    ...(baseAdjustment.standard !== undefined ? {
      model_standard_base_rate_thb: baseAdjustment.standard,
      model_base_job_adjustment_thb: baseAdjustment.adjustment,
      model_base_adjustment_type: baseAdjustment.type,
      model_base_adjustment_value: baseAdjustment.value,
      model_base_adjustment_reason: baseAdjustment.reason,
    } : {}),
    addons: OPTIONS.flatMap(option => p.addons.filter(a => a.option === option).map(a => ({ option,
      ...(option === "other" ? {label: a.label.trim()} : {}),
      client_amount_thb: a.client_amount_thb, model_payout_thb: a.model_payout_thb,
      ...(addonAdjustments[p.addons.indexOf(a)].standard !== undefined ? {
        model_standard_rate_thb: addonAdjustments[p.addons.indexOf(a)].standard,
        model_job_adjustment_thb: addonAdjustments[p.addons.indexOf(a)].adjustment,
        model_adjustment_type: addonAdjustments[p.addons.indexOf(a)].type,
        model_adjustment_value: addonAdjustments[p.addons.indexOf(a)].value,
        model_adjustment_reason: addonAdjustments[p.addons.indexOf(a)].reason,
      } : {}) }))),
    client_total_amount_thb: clientTotal, ...(travelFee > 0 ? { travel_fee_thb: travelFee } : {}),
    ...(modelTravelFee > 0 ? { model_travel_fee_thb: modelTravelFee } : {}), model_total_payout_thb: modelTotal,
    ...(discount ? { client_gross_amount_thb: clientGross, model_gross_payout_thb: modelGross, discount } : {}) };
  // Reject an oversized machine envelope before grants or creation writes.
  withJobServicePricingNote(preservePartnerSnapshot(note, body), snapshot);
  return snapshot;
}

export function withJobServicePricingNote(note, pricing) {
  if (!pricing) return note;
  // Match the issuer's control-character normalization before identifying old
  // snapshots, including indented CRLF/tab-prefixed markers.
  const lines = String(note ?? "").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ")
    .split("\n").filter(line => !line.trimStart().startsWith(SERVICE_PRICING_MARKER));
  const protectedLines = [];
  const humanLines = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trimStart();
    if (trimmed.startsWith("[MMD_MEMBERSHIP_ACTION_V1]")) {
      protectedLines.push(line);
    } else if (trimmed.startsWith(PARTNER_SNAPSHOT_MARKER)) {
      // Canonical partner evidence is a marker followed by single-line JSON.
      // Keep that block immutable, including the legacy inline JSON form.
      protectedLines.push(line);
      if (!trimmed.slice(PARTNER_SNAPSHOT_MARKER.length).trim()) {
        if (index + 1 < lines.length) protectedLines.push(lines[++index]);
      }
    } else {
      humanLines.push(line);
    }
  }
  const human = humanLines.join("\n").trim();
  // Put complete machine snapshots first. The issuer may prepend a held-job
  // marker or append SIGIL pricing before applying its 4,000-character limit.
  const machine = [`${SERVICE_PRICING_MARKER} ${JSON.stringify(pricing)}`, ...protectedLines].join("\n");
  // Reserve room for the issuer's bounded held-job prefix as well.
  const persistedBudget = 3800;
  if (machine.length > persistedBudget) {
    const error = new Error("Protected pricing snapshots exceed the persisted note limit.");
    error.code = "service_pricing_note_too_large"; error.status = 400; throw error;
  }
  const humanBudget = Math.max(0, persistedBudget - machine.length - 1);
  const boundedHuman = human.slice(0, humanBudget);
  return boundedHuman ? `${machine}\n${boundedHuman}` : machine;
}

export const PARTNER_SNAPSHOT_MARKER = "[SIGIL Partner Snapshot v1]";
export function preservePartnerSnapshot(existingNote, body = {}) {
  const note = String(existingNote ?? "").trim();
  // Only the initial job snapshot is attached. Later roster/rate edits never
  // replace historical evidence. This is internal operator evidence, not a grant.
  if (note.includes(PARTNER_SNAPSHOT_MARKER)) return note;
  const relationship = body.job_details?.partner_relationship;
  const attribution = body.partner_attribution;
  if (!relationship && !attribution) return note;
  const snapshot = {
    source: "sigil_jobs_operator_snapshot",
    recorded_at: new Date().toISOString(),
    partner_relationship: relationship || null,
    partner_attribution: attribution || null,
    model_payout_thb: body.model_payout_thb ?? body.pay_model_thb ?? relationship?.model_payout_thb ?? null,
  };
  return [note, PARTNER_SNAPSHOT_MARKER, JSON.stringify(snapshot)].filter(Boolean).join("\n");
}
