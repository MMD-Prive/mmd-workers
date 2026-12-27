import { restrictedReplyCategories } from './kenji-reply-category-gate.mjs';
import {
  inferLineIntent,
  requestKenjiRuntimeStatus,
  verifyLineSignature,
} from "./index.js";
import {
  isKenjiLv5LineOperationalCandidate,
  parseKenjiLv5LineIntent,
  resolveKenjiLv5LineOperationalDecision,
} from "./kenji-lv5-line-operational.mjs";
import {
  renderKenjiLv5ModelGateReply,
  resolveKenjiLv5LineModelGate,
} from "./kenji-lv5-line-model-gate.mjs";
import { resolveCanonicalKenjiLineIdentity } from "./kenji-line-canonical-client-resolution.mjs";
import {
  applyKenjiLv5BookingActionToDecision,
  canonicalClientRecheckFailure,
  executeKenjiLv5LineBookingAction,
} from "./kenji-lv5-line-action-execution.mjs";
import {
  accumulateKenjiLineBookingDraft,
  recordKenjiBookingAccumulatorAction,
} from "./kenji-line-booking-accumulator.mjs";
import { careBackOctoberReply } from "./kenji-care-back-october.mjs";
import { isCheckptsShortcut } from "./checkpts-command.mjs";
import { readKenjiPerTakeover } from "./kenji-per-case.mjs";

const LINE_REPLY_URL = "https://api.line.me/v2/bot/message/reply";

function text(value, max = 1600) {
  return String(value ?? "").trim().slice(0, max);
}

function enabled(value) {
  return ["1", "true", "yes", "on"].includes(text(value, 20).toLowerCase());
}

function isLineReplyAllowed(env = {}, controls = {}) {
  return !restrictedReplyCategories(env) && enabled(env.LINE_AUTO_REPLY_ENABLED) && controls.line_oa_auto_reply !== true;
}

function normalizedModelRef(value = "") {
  return text(value, 120).toLowerCase().normalize("NFKC").replace(/[\s._-]+/g, "");
}

function eventText(event = {}) {
  if (event?.type === "message" && event?.message?.type === "text") return text(event.message.text, 1000);
  if (event?.type === "postback") return text(event?.postback?.displayText || event?.postback?.data, 1000);
  return "";
}

function replyToken(event = {}) {
  return text(event?.replyToken, 500);
}

async function sendReply(env = {}, token = "", reply = "") {
  if (restrictedReplyCategories(env)) return {ok:false,suppressed:true,error:'reply_category_silent'};
  const channelToken = text(env.LINE_CHANNEL_ACCESS_TOKEN, 2400);
  const answer = text(reply, 1600);
  if (!channelToken || !token || !answer) return { ok: false, error: "reply_not_configured" };
  try {
    const response = await fetch(LINE_REPLY_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${channelToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ replyToken: token, messages: [{ type: "text", text: answer }] }),
    });
    return response.ok
      ? { ok: true, status: response.status }
      : { ok: false, status: response.status, error: "line_reply_failed" };
  } catch {
    return { ok: false, error: "line_reply_request_failed" };
  }
}

function gateDecision(currentIntent, gate) {
  const answer = renderKenjiLv5ModelGateReply(gate);
  if (!answer) return null;
  return {
    text: answer,
    intent: currentIntent,
    inferred_intent: currentIntent,
    reply_source: "lv5_model_access_gate",
    handoff_required: true,
    handoff_reason: `model_access:${text(gate.status, 80)}`,
    truth_authority: "KENJI_MODEL_ACCESS_V1",
    truth_status: gate.status === "unavailable" ? "unavailable" : "verified_gate",
    live_truth_used: true,
    live_truth_verified: gate.status !== "unavailable",
    operational: {
      phase: "P3_model_visibility_gate",
      model_access_status: text(gate.status, 80),
    },
  };
}

function aliasCalendarDecision(currentIntent, gate) {
  const requested = text(gate?.parsed?.model_name, 120);
  const canonical = text(gate?.model?.working_name, 120);
  return {
    text: `สิทธิ์ของนายแบบที่ขอยืนยันได้แล้วครับ แต่ชื่อที่ใช้เช็ก Calendar ต้องผูกกับชื่อ Canonical ก่อน ผมจึงยังไม่บอกว่าว่างหรือไม่ว่างจากรหัส/ชื่อย่อนี้ครับ รายละเอียดวัน เวลา และสถานที่ที่ส่งมายังคงใช้ต่อได้ ไม่ต้องเริ่มใหม่ครับ`,
    intent: currentIntent,
    inferred_intent: currentIntent,
    reply_source: "lv5_model_alias_calendar_guard",
    handoff_required: true,
    handoff_reason: "model_alias_calendar_mapping_required",
    truth_authority: "KENJI_MODEL_ACCESS_V1",
    truth_status: "verified_model_access_calendar_mapping_pending",
    live_truth_used: true,
    live_truth_verified: false,
    operational: {
      phase: "P3_model_alias_calendar_guard",
      model_access_status: "match",
      requested_model_ref: requested,
      canonical_model_ref: canonical,
    },
  };
}

function needsCanonicalCalendarMapping(gate = {}) {
  if (gate.required !== true || gate.status !== "match") return false;
  const requested = normalizedModelRef(gate?.parsed?.model_name);
  const canonical = normalizedModelRef(gate?.model?.working_name);
  const modelCode = normalizedModelRef(gate?.model?.model_code);
  return Boolean(requested && canonical && requested !== canonical && requested !== modelCode);
}

function canonicalizeVerifiedModelIntent(parsedIntent = null, gate = {}) {
  if (!parsedIntent || typeof parsedIntent !== "object" || gate?.status !== "match") return parsedIntent;
  const requested = text(parsedIntent.model_name, 120);
  const requestedKey = normalizedModelRef(requested);
  const canonical = text(gate?.model?.working_name, 120);
  const canonicalKey = normalizedModelRef(canonical);
  const modelCodeKey = normalizedModelRef(gate?.model?.model_code);
  if (!requestedKey || !canonical || requestedKey === canonicalKey) return parsedIntent;
  if (requestedKey !== modelCodeKey) return parsedIntent;
  return {
    ...parsedIntent,
    requested_model_ref: requested,
    model_name: canonical,
  };
}

function isPreparedBookingDecision(decision = {}, modelGate = {}) {
  return decision?.live_truth_verified === true
    && text(decision?.operational?.primary_action, 80) === "prepare_booking_intent"
    && modelGate?.required === true
    && modelGate?.status === "match"
    && text(modelGate?.parsed?.type, 40) === "booking";
}

function guidedBookingDecision(currentIntent = "", accumulator = null) {
  if (accumulator?.active !== true || !accumulator?.draft) return null;
  const draft = accumulator.draft;
  const missing = Array.isArray(draft.missing_fields) ? draft.missing_fields : [];
  const next = missing.find((field) => ["model_name", "date", "time", "location"].includes(field));
  if (!next) return null;

  const model = text(draft.model_working_name_hint || draft.model_name, 120);
  let reply = "";
  if (next === "model_name") {
    reply = "ได้ครับ สนใจนายแบบคนไหนครับ พิมพ์ชื่อหรือรหัสมาได้เลยครับ";
  } else if (next === "date") {
    reply = `${model ? `รับ ${model} ไว้แล้วครับ ` : ""}ต้องการวันไหนครับ`;
  } else if (next === "time") {
    reply = "รับวันที่ไว้แล้วครับ ต้องการเวลาไหนครับ";
  } else if (next === "location") {
    reply = "รับเวลาไว้แล้วครับ ขอพื้นที่หรือสถานที่ที่ต้องการใช้บริการด้วยครับ";
  }
  if (!reply) return null;

  const intent = text(accumulator.resolved_intent || currentIntent, 120) || "mmd_companion";
  return {
    text: reply,
    intent,
    inferred_intent: intent,
    reply_source: "lv5_booking_guided_intake",
    handoff_required: false,
    handoff_reason: "",
    truth_authority: "",
    truth_status: "collecting_customer_input",
    live_truth_used: false,
    live_truth_verified: false,
    operational: {
      phase: "P2_guided_booking_intake",
      operational_intent: "booking",
      matrix_booking_draft_id: text(draft.draft_id, 80),
      matrix_booking_ready: draft.ready === true,
      matrix_booking_missing: missing,
      matrix_booking_revision: Number(draft.revision || 0),
      awaiting_field: next,
    },
  };
}

function isDepositBookingIntent(modelGate = {}) {
  return text(modelGate?.parsed?.type, 40) === "booking"
    && text(modelGate?.parsed?.trigger, 40) === "deposit";
}

function shouldCaptureIncompleteDepositDraft(accumulator = null) {
  const draft = accumulator?.draft || {};
  const intent = accumulator?.merged_intent || {};
  const revision = Math.max(0, Number(draft.revision) || 0);
  const capturedRevision = Math.max(0, Number(draft.capture_revision) || 0);
  return accumulator?.active === true
    && draft?.ready !== true
    && text(draft?.draft_id, 80)
    && text(intent?.type, 40) === "booking"
    && text(intent?.trigger, 40) === "deposit"
    && revision > capturedRevision;
}

async function captureIncompleteDepositDraft(env = {}, event = {}, currentIntent = "", accumulator = null) {
  if (!shouldCaptureIncompleteDepositDraft(accumulator)) {
    return { attempted: false, executed: false, status: "not_required" };
  }
  const canonical = await resolveCanonicalKenjiLineIdentity({ env, event }).catch(() => null);
  if (canonical?.resolved !== true || !/^rec[A-Za-z0-9]+$/.test(text(canonical?.client_record_id, 80))) {
    return canonicalClientRecheckFailure(canonical);
  }

  const result = await executeKenjiLv5LineBookingAction({
    env,
    event,
    modelGate: {
      required: false,
      status: "not_required",
      parsed: accumulator.merged_intent,
    },
    decision: {},
    canonicalClientId: text(canonical.client_record_id, 80),
  });

  await recordKenjiBookingAccumulatorAction({
    env,
    event,
    currentIntent,
    draft: accumulator.draft,
    actionResult: result,
  }).catch(() => null);

  return result;
}


async function applyP4Action(env, event, modelGate, decision, accumulator = null) {
  if (accumulator?.active === true && accumulator?.action_allowed !== true) {
    const status = accumulator?.locked === true ? "matrix_booking_already_actioned" : "matrix_booking_incomplete";
    return { decision, result: { attempted: false, executed: false, status } };
  }
  if (!isPreparedBookingDecision(decision, modelGate) && !isDepositBookingIntent(modelGate)) {
    return { decision, result: { attempted: false, executed: false, status: "not_eligible" } };
  }
  const canonical = await resolveCanonicalKenjiLineIdentity({ env, event }).catch(() => null);
  if (canonical?.resolved !== true || !/^rec[A-Za-z0-9]+$/.test(text(canonical?.client_record_id, 80))) {
    const result = canonicalClientRecheckFailure(canonical);
    return { decision: applyKenjiLv5BookingActionToDecision(decision, result), result };
  }
  const result = await executeKenjiLv5LineBookingAction({
    env,
    event,
    modelGate,
    decision,
    canonicalClientId: text(canonical.client_record_id, 80),
  });
  return { decision: applyKenjiLv5BookingActionToDecision(decision, result), result };
}

export async function tryHandleKenjiLv5LineOperationalRequest(request, env = {}, ctx = null) {
  if (!(request instanceof Request) || String(request.method || "GET").toUpperCase() !== "POST") return null;
  const rawBody = await request.clone().text().catch(() => "");
  const signature = text(request.headers.get("x-line-signature"), 500);
  if (!rawBody || !await verifyLineSignature(rawBody, signature, env.LINE_CHANNEL_SECRET).catch(() => false)) return null;

  let body;
  try { body = JSON.parse(rawBody); } catch { return null; }
  const events = Array.isArray(body?.events) ? body.events : [];
  if (events.length !== 1) return null;
  const event = events[0];
  if (event?.source?.type !== "user" || event?.deliveryContext?.isRedelivery === true || text(event?.mode, 20).toLowerCase() === "standby") return null;
  if (!replyToken(event)) return null;

  const raw = eventText(event);
  if (!raw) return null;
  // Let the existing Checkpts lane enforce truth and reply guards before any
  // pending booking draft can consume the command as customer input.
  if (isCheckptsShortcut(event)) return null;
  const currentIntent = inferLineIntent(raw, event);
  // Public CARE BACK questions belong to the normal reply lane, even when a
  // prior Model booking draft is active. Do not capture them as booking data.
  if (careBackOctoberReply(currentIntent, raw, Date.now())) return null;

  if (!enabled(env.LINE_KENJI_AI_ENABLED) || !enabled(env.LINE_KENJI_BOOKING_INTENT_ENABLED ?? "true")) return null;
  const runtime = await requestKenjiRuntimeStatus(env).catch(() => ({ ok: false }));
  const controls = runtime?.controls || {};
  if (runtime?.ok !== true || controls.all_kenji_mutations === true) return null;
  const replyAllowed = isLineReplyAllowed(env, controls);

  const paymentSlip = currentIntent === "payment_slip" && parseKenjiLv5LineIntent(event, currentIntent)?.type === "payment_slip";
  const booking = paymentSlip ? null : await accumulateKenjiLineBookingDraft({ env, event, currentIntent }).catch(() => null);
  const accumulator = booking?.accepted === true ? booking : null;
  if (!accumulator && !isKenjiLv5LineOperationalCandidate(event, currentIntent)) return null;

  const preCapture = await captureIncompleteDepositDraft(env, event, currentIntent, accumulator)
    .catch(() => ({ attempted: true, executed: false, status: "booking_intent_capture_failed" }));

  let guidedDecision = guidedBookingDecision(currentIntent, accumulator);
  if (guidedDecision) {
    if (preCapture.attempted === true) {
      guidedDecision = {
        ...guidedDecision,
        operational: {
          ...(guidedDecision.operational || {}),
          booking_intent_capture_attempted: true,
          booking_intent_capture_executed: preCapture.executed === true,
          booking_intent_capture_status: text(preCapture.status, 80),
          booking_intent_capture_reason: text(preCapture.identity_resolution_reason, 80),
        },
      };
    }
    const delivery = replyAllowed
      ? await sendReply(env, replyToken(event), guidedDecision.text)
      : { ok: false, suppressed: true, error: "line_auto_reply_paused" };
    return {
      handled: true,
      response: new Response(JSON.stringify({
        ok: true,
        route: "line_webhook",
        operational: "lv5_p2",
        action_executed: preCapture.executed === true,
        delivered: delivery.ok === true,
        reply_suppressed: delivery.suppressed === true,
      }), {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          "x-mmd-worker": "member-dashboard-chat-worker",
          "x-mmd-kenji-operational": "lv5-p2",
          "x-mmd-kenji-reply": delivery.suppressed === true ? "suppressed" : (delivery.ok === true ? "delivered" : "failed"),
        },
      }),
      event,
      decision: guidedDecision,
      delivered: delivery.ok === true,
      attempted: replyAllowed,
      delivery_status: Number.isInteger(delivery.status) ? delivery.status : null,
    };
  }

  const accumulatedIntent = accumulator?.merged_intent || null;
  let modelGate = await resolveKenjiLv5LineModelGate({
    env,
    event,
    currentIntent,
    parsedIntent: accumulatedIntent,
  }).catch(() => ({ required: true, status: "unavailable", parsed: accumulatedIntent }));
  let decision;
  if (modelGate.required === true && modelGate.status !== "match") {
    decision = gateDecision(currentIntent, modelGate);
  } else if (needsCanonicalCalendarMapping(modelGate)) {
    decision = aliasCalendarDecision(currentIntent, modelGate);
  } else {
    const liveIntent = canonicalizeVerifiedModelIntent(accumulatedIntent, modelGate);
    if (liveIntent && liveIntent !== modelGate.parsed) modelGate = { ...modelGate, parsed: liveIntent };
    decision = await resolveKenjiLv5LineOperationalDecision({
      env,
      event,
      currentIntent,
      parsedIntent: liveIntent,
    }).catch(() => null);
  }
  if (!decision?.text) return null;

  decision = {
    ...decision,
    intent: currentIntent,
    inferred_intent: currentIntent,
    operational: {
      ...(decision.operational || {}),
      operational_intent: text(modelGate?.parsed?.type || decision?.operational?.operational_intent, 80),
      model_access_status: modelGate.required === true ? text(modelGate.status, 80) : "not_required",
      matrix_booking_draft_id: text(accumulator?.draft?.draft_id, 80),
      matrix_booking_ready: accumulator?.draft?.ready === true,
      matrix_booking_missing: Array.isArray(accumulator?.draft?.missing_fields) ? accumulator.draft.missing_fields : [],
      matrix_booking_revision: Number(accumulator?.draft?.revision || 0),
      booking_intent_capture_attempted: preCapture.attempted === true,
      booking_intent_capture_executed: preCapture.executed === true,
      booking_intent_capture_status: text(preCapture.status, 80),
      booking_intent_capture_reason: text(preCapture.identity_resolution_reason, 80),
    },
  };

  const p4 = await applyP4Action(env, event, modelGate, decision, accumulator);
  decision = p4.decision;
  if (accumulator?.draft?.draft_id && p4?.result?.attempted === true) {
    const actionStateWrite = recordKenjiBookingAccumulatorAction({
      env,
      event,
      currentIntent,
      draft: accumulator.draft,
      actionResult: p4.result,
    }).catch(() => ({ skipped: true, reason: "matrix_action_state_write_failed" }));
    if (typeof ctx?.waitUntil === "function") ctx.waitUntil(actionStateWrite);
    else await actionStateWrite;
  }
  const owner = replyAllowed ? await readKenjiPerTakeover(env, event.source.userId) : null;
  const delivery = replyAllowed && owner?.ok === true && owner.taken !== true
    ? await sendReply(env, replyToken(event), decision.text)
    : { ok: false, suppressed: true, error: "line_auto_reply_paused" };
  const p4Attempted = p4?.result?.attempted === true;
  return {
    handled: true,
    response: new Response(JSON.stringify({
      ok: true,
      route: "line_webhook",
      operational: p4Attempted ? "lv5_p4" : "lv5_p3",
      action_executed: p4?.result?.executed === true,
      delivered: delivery.ok === true,
      reply_suppressed: delivery.suppressed === true,
    }), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-mmd-worker": "member-dashboard-chat-worker",
        "x-mmd-kenji-operational": p4Attempted ? "lv5-p4" : "lv5-p3",
        "x-mmd-kenji-reply": delivery.suppressed === true ? "suppressed" : (delivery.ok === true ? "delivered" : "failed"),
      },
    }),
    event,
    decision,
    delivered: delivery.ok === true,
    attempted: replyAllowed,
    delivery_status: Number.isInteger(delivery.status) ? delivery.status : null,
  };
}

export const KENJI_LV5_LINE_REQUEST_INTERNALS = Object.freeze({ needsCanonicalCalendarMapping, canonicalizeVerifiedModelIntent, guidedBookingDecision, isPreparedBookingDecision, isDepositBookingIntent, shouldCaptureIncompleteDepositDraft, isLineReplyAllowed, applyP4Action, captureIncompleteDepositDraft });
