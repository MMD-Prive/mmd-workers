import test from "node:test";
import assert from "node:assert/strict";
import {
  extractOperationalDate,
  extractOperationalLocation,
  extractOperationalModelName,
  extractOperationalTime,
  isKenjiLv5LineOperationalCandidate,
  parseKenjiLv5LineIntent,
  renderKenjiLv5LineReply,
  resolveKenjiLv5LineOperationalDecision,
} from "../src/kenji-lv5-line-operational.mjs";
import { computeFixedCustomerDeposit } from "../../payments-worker/canonical-confirm-link.js";
import { renderKenjiLv5ModelGateReply } from "../src/kenji-lv5-line-model-gate.mjs";
import { KENJI_LV5_HYPE_INTERNALS } from "../src/kenji-lv5-hype-alert.mjs";
import { KENJI_LV5_LINE_REQUEST_INTERNALS, tryHandleKenjiLv5LineOperationalRequest } from "../src/kenji-lv5-line-operational-request.mjs";
import { mergeKenjiBookingDraftV1, parseKenjiBookingFragment } from "../src/kenji-line-booking-accumulator.mjs";
import { createHmac } from "node:crypto";

const NOW = new Date("2026-09-16T12:00:00+07:00");
const USER_ID = "U0123456789abcdef0123456789abcdef";

function event(message) {
  return {
    type: "message",
    mode: "active",
    replyToken: "reply-token",
    source: { type: "user", userId: USER_ID },
    deliveryContext: { isRedelivery: false },
    message: { id: "m1", type: "text", text: message },
  };
}

test("P3 parses model, Thai date, two-thum time and location from a natural booking message", () => {
  const raw = "จอง Rossi วันที่ 20 ก.ย. สองทุ่ม ที่สุขุมวิท";
  assert.equal(extractOperationalModelName(raw), "Rossi");
  assert.equal(extractOperationalDate(raw, NOW), "2026-09-20");
  assert.equal(extractOperationalTime(raw), "20:00");
  assert.equal(extractOperationalLocation(raw, "Rossi"), "สุขุมวิท");
  assert.deepEqual(parseKenjiLv5LineIntent(event(raw), "mmd_companion", NOW), {
    type: "booking",
    model_name: "Rossi",
    customer_name: "",
    date: "2026-09-20",
    time: "20:00",
    end_time: "",
    duration_hours: 0,
    location: "สุขุมวิท",
    amount_thb: 0,
    deposit_amount_thb: 0,
    raw,
  });
});

test("deposit wording starts booking capture and extracts the complete Create Job input", () => {
  const raw = "มัดจำ งานนายแบบ Rossi ลูกค้า คุณแชมป์ วันที่ 20 ก.ย. 20:00-22:00 ที่สุขุมวิท เรท 9,000 บาท มัดจำ 3,000";
  assert.deepEqual(parseKenjiLv5LineIntent(event(raw), "payment_status", NOW), {
    type: "booking",
    trigger: "deposit",
    model_name: "Rossi",
    customer_name: "คุณแชมป์",
    date: "2026-09-20",
    time: "20:00",
    end_time: "22:00",
    duration_hours: 0,
    location: "สุขุมวิท",
    amount_thb: 9000,
    deposit_amount_thb: 3000,
    raw,
  });
});

test("P3 supports relative Bangkok dates and non-office-hour Thai time", () => {
  assert.equal(extractOperationalDate("พรุ่งนี้", NOW), "2026-09-17");
  assert.equal(extractOperationalTime("นัดตีห้า"), "05:00");
  assert.equal(extractOperationalTime("บ่ายสอง"), "14:00");
});

test("customer asking whether full payment is required gets the 30 percent deposit policy", () => {
  const parsed = parseKenjiLv5LineIntent(event("จ่ายเต็มเลยเหรอครับ"), "payment_status", NOW);
  assert.equal(parsed.type, "payment_terms");
  const reply = renderKenjiLv5LineReply({}, parsed);
  // Policy copy follows the canonical baseline; transaction-specific balance
  // and a chosen deposit amount belong to the payment contract, not this turn.
  const baselinePercent = computeFixedCustomerDeposit(10000) / 100;
  assert.equal(baselinePercent, 30);
  assert.equal(reply, `มัดจำ ${baselinePercent}% ครับ`);
  assert.doesNotMatch(reply, /ส่งสลิป|ยังไม่พบสถานะชำระเงิน/);
});

test("deposit reply is policy-only and does not claim transaction truth", async () => {
  const parsed = parseKenjiLv5LineIntent(event("จ่ายเต็มเลยเหรอครับ"), "payment_status", NOW);
  assert.equal(parsed.type, "payment_terms");
  const reply = renderKenjiLv5LineReply({}, parsed);
  assert.equal(reply, "มัดจำ 30% ครับ");
  const decision = await resolveKenjiLv5LineOperationalDecision({
    event: event("จ่ายเต็มเลยเหรอครับ"), currentIntent: "payment_status", now: NOW,
  });
  assert.equal(decision.truth_authority, "payments-worker/canonical-confirm-link");
  assert.equal(decision.truth_status, "policy");
  assert.equal(decision.live_truth_used, false);
  assert.equal(decision.live_truth_verified, false);
  assert.doesNotMatch(reply, /ยอดคงเหลือ|ชำระสำเร็จ|ตรวจสอบแล้ว|จ่ายครบแล้ว/);
  assert.doesNotMatch(reply, /ส่งสลิป|ยังไม่พบสถานะชำระเงิน/);
});

test("Payment Center navigation is not consumed as payment-status truth", () => {
  assert.equal(isKenjiLv5LineOperationalCandidate(event("ชำระเงิน"), "payment_center"), false);
  assert.equal(parseKenjiLv5LineIntent(event("ชำระเงิน"), "payment_center", NOW), null);
  assert.equal(isKenjiLv5LineOperationalCandidate(event("โอนแล้ว"), "payment_status"), true);
});

test("strong booking request is operational even when legacy intent is mmd_companion", () => {
  assert.equal(isKenjiLv5LineOperationalCandidate(event("จอง Rossi พรุ่งนี้ 20:00 ที่สุขุมวิท"), "mmd_companion"), true);
  assert.equal(isKenjiLv5LineOperationalCandidate(event("อยากรู้ว่ามีบริการอะไรบ้าง"), "service_guidance"), false);
});

test("an acknowledgment cannot advance an active booking, but a new booking field still can", () => {
  const prior = { draft_id: "kbd1_test", status: "collecting", model_name: "Rossi", updated_at: NOW.toISOString() };
  for (const [raw, accepted] of [["รับทราบครับ", false], ["พรุ่งนี้", true]]) {
    const fragment = parseKenjiBookingFragment(event(raw), "note_only", { now: NOW, priorActive: true });
    const result = mergeKenjiBookingDraftV1({ prior, fragment, now: NOW });
    assert.equal(result.accepted, accepted);
    if (!accepted) assert.deepEqual(result.draft, prior);
    else assert.equal(result.draft.date, "2026-09-17");
  }
});

test("P3 uses the canonical identity without Memory and preserves the cause when it cannot proceed", async (t) => {
  const clientId = "recClient123";
  let clientStatus = 200;
  let linkedClient = clientId;
  let expectedLiveCalls = 0;
  let liveHttpStatus = 200;
  const requests = [];
  const env = {
    AIRTABLE_API_KEY: "test", AIRTABLE_BASE_ID: "appTest", INTERNAL_TOKEN: "test",
    LINE_KENJI_AI_ENABLED: "true", LINE_CHANNEL_SECRET: "test-line-secret",
    ADMIN_WORKER: { async fetch(request) {
      if (new URL(request.url).pathname.endsWith("/runtime/status")) {
        return Response.json({ ok: true, controls: {} });
      }
      assert.ok(expectedLiveCalls > 0, "an unresolved identity must not be passed to the admin fallback");
      expectedLiveCalls--;
      const payload = await request.json();
      assert.deepEqual(payload.client, { canonical_client_id: clientId, line_user_id: USER_ID });
      if (liveHttpStatus !== 200) return Response.json({ ok: false, error: "canonical_client_lookup_unavailable" }, { status: liveHttpStatus });
      return Response.json({ ok: true, readiness: "ready", live_truth_complete: true, fan_in: { identity_resolution: "canonical" } });
    } },
  };
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    requests.push(String(url));
    assert.equal(init.method || "GET", "GET");
    if (String(url).includes("tblVv58TCbwh5j1fS")) {
      return Response.json({ records: [{ id: clientId }] }, { status: clientStatus });
    }
    if (String(url).includes("Client%20Import%20Staging")) {
      return Response.json({ records: [{ fields: { "LINE User ID": USER_ID, "Current LINE Rename": "คุณโจ้", "Canonical Client": [linkedClient] } }] });
    }
    return Response.json({ records: [] }, { status: 503 });
  });
  const decide = () => resolveKenjiLv5LineOperationalDecision({ env, event: event("ส่งสลิป"), currentIntent: "payment_slip", now: NOW });

  expectedLiveCalls = 1;
  assert.equal((await decide()).truth_status, "verified_live");
  assert.equal(expectedLiveCalls, 0);
  assert.equal(requests.length, 2, "only Clients and Per Rename are queried by the LINE worker");

  requests.length = 0;
  expectedLiveCalls = 1;
  const body = JSON.stringify({ events: [event("ส่งสลิป")] });
  const signature = createHmac("sha256", env.LINE_CHANNEL_SECRET).update(body).digest("base64");
  const webhook = await tryHandleKenjiLv5LineOperationalRequest(new Request("https://example.test/line/webhook", {
    method: "POST", headers: { "x-line-signature": signature }, body,
  }), env);
  assert.equal(webhook?.decision.intent, "payment_slip");
  assert.equal(webhook?.decision.operational.operational_intent, "payment_slip");
  assert.equal(webhook?.attempted, false);
  assert.equal(expectedLiveCalls, 0);
  assert.equal(requests.length, 2, "a payment-slip turn must not read or update a booking draft");

  linkedClient = "recOther";
  const conflict = await decide();
  assert.equal(conflict.handoff_reason, "lv5_identity:per_rename_client_conflict");
  assert.equal(conflict.live_truth_used, false);
  const review = KENJI_LV5_HYPE_INTERNALS.routeForDecision({ TELEGRAM_PAYMENT_THREAD_ID: "22" }, conflict);
  assert.equal(review.event, "payment_identity_review_required");
  assert.equal(review.thread_id, 22);

  clientStatus = 503;
  const unavailable = await decide();
  assert.equal(unavailable.handoff_reason, "lv5_identity:airtable_read_failed");
  assert.equal(unavailable.operational.identity_http_status, 503);
  assert.equal(KENJI_LV5_HYPE_INTERNALS.routeForDecision({}, unavailable).event, "auth_system_degraded");

  clientStatus = 200;
  linkedClient = clientId;
  liveHttpStatus = 429;
  expectedLiveCalls = 1;
  const fanInUnavailable = await decide();
  assert.equal(fanInUnavailable.operational.fan_in_http_status, 429);
  assert.equal(KENJI_LV5_HYPE_INTERNALS.routeForDecision({}, fanInUnavailable).event, "auth_system_degraded");
});

test("partial deposit draft is captured once per revision before guided intake continues", () => {
  const base = {
    active: true,
    merged_intent: { type: "booking", trigger: "deposit", model_name: "Rossi" },
    draft: {
      draft_id: "kbd1_partial_deposit",
      revision: 2,
      capture_revision: 1,
      ready: false,
      missing_fields: ["date", "time", "location", "amount_thb"],
    },
  };
  assert.equal(KENJI_LV5_LINE_REQUEST_INTERNALS.shouldCaptureIncompleteDepositDraft(base), true);
  assert.equal(KENJI_LV5_LINE_REQUEST_INTERNALS.shouldCaptureIncompleteDepositDraft({
    ...base,
    draft: { ...base.draft, capture_revision: 2 },
  }), false);
  assert.equal(KENJI_LV5_LINE_REQUEST_INTERNALS.shouldCaptureIncompleteDepositDraft({
    ...base,
    draft: { ...base.draft, ready: true, missing_fields: [] },
  }), false);
  assert.equal(KENJI_LV5_LINE_REQUEST_INTERNALS.shouldCaptureIncompleteDepositDraft({
    ...base,
    merged_intent: { type: "booking", model_name: "Rossi" },
  }), false);
});

test("guided booking asks exactly one missing customer field at a time", () => {
  const base = {
    active: true,
    resolved_intent: "mmd_companion",
    draft: {
      draft_id: "kbd1_guided",
      revision: 1,
      ready: false,
      missing_fields: ["model_name", "date", "time", "location", "amount_thb"],
    },
  };

  const askModel = KENJI_LV5_LINE_REQUEST_INTERNALS.guidedBookingDecision("mmd_companion", base);
  assert.match(askModel.text, /นายแบบคนไหน/);
  assert.equal(askModel.operational.awaiting_field, "model_name");

  const askDate = KENJI_LV5_LINE_REQUEST_INTERNALS.guidedBookingDecision("model_lookup", {
    ...base,
    draft: {
      ...base.draft,
      model_name: "MX17",
      model_working_name_hint: "Jasper",
      missing_fields: ["date", "time", "location", "amount_thb"],
    },
  });
  assert.match(askDate.text, /Jasper/);
  assert.match(askDate.text, /วันไหน/);
  assert.doesNotMatch(askDate.text, /เวลาไหน|สถานที่/);

  const askTime = KENJI_LV5_LINE_REQUEST_INTERNALS.guidedBookingDecision("note_only", {
    ...base,
    draft: {
      ...base.draft,
      model_name: "MX17",
      date: "2026-09-20",
      missing_fields: ["time", "location", "amount_thb"],
    },
  });
  assert.match(askTime.text, /เวลาไหน/);
  assert.doesNotMatch(askTime.text, /สถานที่/);

  const askLocation = KENJI_LV5_LINE_REQUEST_INTERNALS.guidedBookingDecision("note_only", {
    ...base,
    draft: {
      ...base.draft,
      model_name: "MX17",
      date: "2026-09-20",
      time: "20:00",
      missing_fields: ["location", "amount_thb"],
    },
  });
  assert.match(askLocation.text, /พื้นที่หรือสถานที่/);

  const noCustomerField = KENJI_LV5_LINE_REQUEST_INTERNALS.guidedBookingDecision("note_only", {
    ...base,
    draft: {
      ...base.draft,
      model_name: "MX17",
      date: "2026-09-20",
      time: "20:00",
      location: "สุขุมวิท",
      missing_fields: ["amount_thb"],
    },
  });
  assert.equal(noCustomerField, null);
});

test("rate-only missing state is reviewed by Per instead of asking the customer to supply a rate", () => {
  const reply = renderKenjiLv5LineReply({
    ok: true,
    client_360: { canonical_client_id: "recClient", display_name: "คุณเอ็ม" },
    fan_in: { identity_resolution: "canonical" },
    entitlement_live: { member_blocked: false },
    missing: ["rate"],
    next_actions: [{ action: "request_missing_input" }],
  }, { type: "booking", model_name: "Rossi", date: "2026-09-20", time: "20:00", location: "สุขุมวิท" });
  assert.match(reply, /เปอร์ตรวจเรท/);
  assert.match(reply, /ไม่ต้องส่งข้อมูลเดิมซ้ำ/);
  assert.doesNotMatch(reply, /ส่งเรทราคา/);
});

test("P3 asks only for missing booking inputs and preserves known inputs", () => {
  const reply = renderKenjiLv5LineReply({
    ok: true,
    client_360: { canonical_client_id: "recClient", display_name: "คุณเอ็ม" },
    fan_in: { identity_resolution: "canonical" },
    entitlement_live: { member_blocked: false },
    missing: ["location"],
    next_actions: [{ action: "request_missing_input" }],
  }, { type: "booking", model_name: "Rossi", date: "2026-09-20", time: "20:00" });
  assert.match(reply, /โซนหรือสถานที่/);
  assert.doesNotMatch(reply, /ชื่อนายแบบหรือบริการ.*วันที่.*เวลา/);
  assert.match(reply, /ไม่ต้องเริ่มใหม่/);
});

test("P3 never calls a conflict a confirmed booking", () => {
  const reply = renderKenjiLv5LineReply({
    ok: true,
    client_360: { canonical_client_id: "recClient" },
    fan_in: { identity_resolution: "canonical" },
    entitlement_live: { member_blocked: false },
    calendar_live: {
      status: "unavailable",
      conflicts: [{ end_at: "2026-09-20T21:00:00+07:00" }],
    },
    next_actions: [{ action: "offer_alternate_slot" }],
    missing: [],
  }, { type: "booking" });
  assert.match(reply, /ชนกับคิว/);
  assert.doesNotMatch(reply, /ยืนยันการจอง|คอนเฟิร์มแล้ว/);
});

test("P3 prepared booking copy states that final confirmation has not happened", () => {
  const reply = renderKenjiLv5LineReply({
    ok: true,
    live_truth_complete: true,
    client_360: { canonical_client_id: "recClient" },
    fan_in: { identity_resolution: "canonical" },
    entitlement_live: { member_blocked: false },
    calendar_live: { status: "available", conflicts: [] },
    next_actions: [{ action: "prepare_booking_intent" }],
    missing: [],
  }, { type: "booking", model_name: "Rossi", date: "2026-09-20", time: "20:00", location: "สุขุมวิท" });
  assert.match(reply, /ยังไม่ถือว่าคอนเฟิร์ม/);
  assert.match(reply, /Rossi/);
});

test("model access silent state does not reveal private model existence or schedule", () => {
  const reply = renderKenjiLv5ModelGateReply({ required: true, status: "silent" });
  assert.match(reply, /ยังยืนยันสิทธิ์กับนายแบบที่ขอ/);
  assert.doesNotMatch(reply, /ว่าง|ไม่ว่าง|มีนายแบบ|ไม่มีนายแบบ/);
});

test("matched Model with Sales Control off stops booking progression without exposing a price", () => {
  const reply = renderKenjiLv5ModelGateReply({
    required: true,
    status: "match",
    model: {
      model_code: "EMs21",
      working_name: "J Dye",
      sales: {
        sellable: false,
        visibility: "off",
        customer_rate_thb: null,
        price_visible: false,
        reason_code: "sales_visibility_off",
      },
    },
  });
  assert.match(reply, /เงื่อนไขการขาย/);
  assert.match(reply, /ยังไม่เสนอราคา/);
  assert.doesNotMatch(reply, /\d[\d,]*\s*(?:บาท|THB)/i);
});

test("matched Model with an allowed Sales Control offer continues the existing booking lane", () => {
  const reply = renderKenjiLv5ModelGateReply({
    required: true,
    status: "match",
    model: { sales: { sellable: true, price_visible: true, customer_rate_thb: 25000 } },
  });
  assert.equal(reply, "");
});

test("verified model code maps to canonical Calendar name while an unverified alias still blocks", () => {
  const same = KENJI_LV5_LINE_REQUEST_INTERNALS.needsCanonicalCalendarMapping({
    required: true,
    status: "match",
    parsed: { model_name: "Rossi" },
    model: { working_name: "Rossi", model_code: "EMs20" },
  });
  const code = KENJI_LV5_LINE_REQUEST_INTERNALS.needsCanonicalCalendarMapping({
    required: true,
    status: "match",
    parsed: { model_name: "EMs20" },
    model: { working_name: "Rossi", model_code: "EMs20" },
  });
  const alias = KENJI_LV5_LINE_REQUEST_INTERNALS.needsCanonicalCalendarMapping({
    required: true,
    status: "match",
    parsed: { model_name: "Ross" },
    model: { working_name: "Rossi", model_code: "EMs20" },
  });
  const mapped = KENJI_LV5_LINE_REQUEST_INTERNALS.canonicalizeVerifiedModelIntent(
    { type: "booking", model_name: "EMs20", date: "2026-09-20" },
    { status: "match", model: { working_name: "Rossi", model_code: "EMs20" } },
  );
  assert.equal(same, false);
  assert.equal(code, false);
  assert.equal(alias, true);
  assert.equal(mapped.model_name, "Rossi");
  assert.equal(mapped.requested_model_ref, "EMs20");
});

test("LINE auto-reply pause suppresses customer delivery without disabling booking mutation flow", () => {
  assert.equal(KENJI_LV5_LINE_REQUEST_INTERNALS.isLineReplyAllowed({ LINE_AUTO_REPLY_ENABLED: "true" }, { line_oa_auto_reply: true }), false);
  assert.equal(KENJI_LV5_LINE_REQUEST_INTERNALS.isLineReplyAllowed({ LINE_AUTO_REPLY_ENABLED: "true" }, { line_oa_auto_reply: false }), true);
});

test("HYPE exception routing keeps payment, membership and identity in canonical threads", () => {
  const env = {
    TELEGRAM_PAYMENT_THREAD_ID: "22",
    TELEGRAM_MEMBERSHIP_THREAD_ID: "20",
    TELEGRAM_ALERTS_THREAD_ID: "9",
  };
  const payment = KENJI_LV5_HYPE_INTERNALS.routeForDecision(env, { handoff_reason: "payment_review_required", operational: { primary_action: "review_payment" } });
  const membership = KENJI_LV5_HYPE_INTERNALS.routeForDecision(env, { handoff_reason: "model_access:renewal", operational: { model_access_status: "renewal" } });
  const identity = KENJI_LV5_HYPE_INTERNALS.routeForDecision(env, { handoff_reason: "canonical_client_unresolved", operational: { primary_action: "resolve_identity" } });
  const silent = KENJI_LV5_HYPE_INTERNALS.routeForDecision(env, { handoff_reason: "model_access:silent", operational: { model_access_status: "silent" } });
  assert.equal(payment.thread_id, 22);
  assert.equal(payment.event, "payment_match_uncertain");
  assert.equal(membership.thread_id, 20);
  assert.equal(membership.event, "membership_review_required");
  assert.equal(identity.thread_id, 9);
  assert.equal(identity.event, "identity_client_verification_failed");
  const unavailable = KENJI_LV5_HYPE_INTERNALS.routeForDecision(env, {
    reply_source: "lv5_operational_live",
    handoff_reason: "lv5:client_360_unavailable,calendar_job_payment_projection_unavailable",
    operational: { fan_in_sources: { identity: "live" } },
  });
  assert.equal(unavailable.event, "auth_system_degraded");
  assert.equal(silent, null);
});
