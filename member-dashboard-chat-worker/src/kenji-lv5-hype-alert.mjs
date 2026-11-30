function text(value, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}

function eventRef(event = {}) {
  return text(event?.message?.id || event?.webhookEventId || event?.replyToken, 120);
}

function routeForDecision(env = {}, decision = {}) {
  const primary = text(decision?.operational?.primary_action, 80);
  const modelStatus = text(decision?.operational?.model_access_status, 80);
  const source = text(decision?.reply_source, 120);
  const reason = text(decision?.handoff_reason, 500);

  if (source === "lv5_live_fanin_degraded") {
    return {
      event: "auth_system_degraded",
      flow: "alert",
      thread_id: Number(env.TELEGRAM_ALERTS_THREAD_ID || env.TG_THREAD_ALERTS || 9) || 9,
      action: "Inspect the Admin Worker live context binding or response and retry after recovery.",
    };
  }
  if (primary === "dry_run_owner_receipt" && /model_photo_reveal/i.test(reason)) {
    return {
      event: "svip_photo_reveal_dry_run",
      flow: "alert",
      thread_id: Number(env.TELEGRAM_ALERTS_THREAD_ID || env.TG_THREAD_ALERTS || 9) || 9,
      action: "Dry-run only: gates resolved, no preview grant was created and no LINE message was sent. Review before moving to pilot/live.",
    };
  }
  if (/model_photo_reveal/i.test(reason) || (primary === "handoff_per" && /photo_reveal/i.test(reason))) {
    return {
      event: "svip_photo_reveal_review_required",
      flow: "alert",
      thread_id: Number(env.TELEGRAM_ALERTS_THREAD_ID || env.TG_THREAD_ALERTS || 9) || 9,
      action: "Per review required before any photo leaves the private-media boundary. Do not expose rate, offer, availability, booking or payment.",
    };
  }
  if (primary === "review_payment" || /payment_review|required.*payment|payment_match/i.test(reason)) {
    return {
      event: "payment_match_uncertain",
      flow: "payment_proof",
      thread_id: Number(env.TELEGRAM_PAYMENT_THREAD_ID || env.TG_THREAD_PAYMENTS_CONFIRM || env.TG_THREAD_PAYMENT || 22) || 22,
      action: "Review Payment Inbox; do not change money/access from LINE reply.",
    };
  }
  const identityStatus = text(decision?.operational?.identity_resolution_status, 40);
  if (identityStatus === "unavailable") {
    return {
      event: "auth_system_degraded",
      flow: "alert",
      thread_id: Number(env.TELEGRAM_ALERTS_THREAD_ID || env.TG_THREAD_ALERTS || 9) || 9,
      action: "Inspect canonical identity lookup availability/configuration; retry after recovery. Do not rename or relink Clients based on this transport failure.",
    };
  }
  if (primary === "resolve_identity" && identityStatus &&
    (decision.intent === "payment_slip" || decision.operational?.operational_intent === "payment_slip")) {
    return {
      event: "payment_identity_review_required",
      flow: "payment_proof",
      thread_id: Number(env.TELEGRAM_PAYMENT_THREAD_ID || env.TG_THREAD_PAYMENTS_CONFIRM || env.TG_THREAD_PAYMENT || 22) || 22,
      action: "Check the LINE OA conversation and Payment Inbox for matching evidence. Verify the canonical Client before linking it.",
    };
  }
  if (source === "lv5_operational_live" && decision?.operational?.fan_in_sources?.identity === "live" &&
    /^lv5:/.test(reason) && /(?:client_360|entitlement_truth|calendar_job_payment_projection)_unavailable/.test(reason)) {
    return {
      event: "auth_system_degraded",
      flow: "alert",
      thread_id: Number(env.TELEGRAM_ALERTS_THREAD_ID || env.TG_THREAD_ALERTS || 9) || 9,
      action: "Inspect the listed LV5 data sources and retry after recovery.",
    };
  }
  if (primary === "resolve_identity" || /canonical_client|client_360|identity/i.test(reason)) {
    return {
      event: "identity_client_verification_failed",
      flow: "alert",
      thread_id: Number(env.TELEGRAM_ALERTS_THREAD_ID || env.TG_THREAD_ALERTS || 9) || 9,
      action: "Resolve Canonical Client / Per Rename before operational continuation.",
    };
  }
  const silentOnly = modelStatus === "silent" && /^model_access:silent$/i.test(reason);
  if (silentOnly && primary !== "handoff_per") return null;

  if (primary === "handoff_per" || ["renewal", "verification_required"].includes(modelStatus) || /membership|entitlement/i.test(reason) || (/model_access/i.test(reason) && !silentOnly)) {
    return {
      event: "membership_review_required",
      flow: "membership",
      thread_id: Number(env.TELEGRAM_MEMBERSHIP_THREAD_ID || env.TG_THREAD_PAYMENTS_MEMBERSHIP || env.TG_THREAD_MEMBERSHIP || 20) || 20,
      action: "Review membership/model entitlement; do not widen visibility from Telegram.",
    };
  }
  if (/unavailable|degraded/i.test(reason)) {
    return {
      event: "auth_system_degraded",
      flow: "alert",
      thread_id: Number(env.TELEGRAM_ALERTS_THREAD_ID || env.TG_THREAD_ALERTS || 9) || 9,
      action: "Inspect LV5 live truth sources; no protected mutation was made.",
    };
  }
  return null;
}

export async function notifyKenjiLv5Hype(env = {}, event = {}, decision = {}) {
  if (decision?.handoff_required !== true) return { skipped: true, reason: "no_exception" };
  const route = routeForDecision(env, decision);
  if (!route) return { skipped: true, reason: "no_hype_route" };
  if (!env.TELEGRAM_WORKER?.fetch) return { skipped: true, reason: "telegram_binding_missing" };
  const token = text(env.AUTH_SERVICE_LINE_TO_TELEGRAM || env.INTERNAL_TOKEN, 2000);
  const chatId = text(env.TELEGRAM_OPS_CHAT_ID || env.TELEGRAM_CHAT_ID || env.HYPE_CHAT_ID, 80);
  if (!token || !chatId) return { skipped: true, reason: "telegram_config_missing" };

  const ref = eventRef(event);
  const intent = text(decision.intent || decision.inferred_intent, 80) || "unknown";
  const reason = text(decision.handoff_reason, 300) || "protected_operational_review";
  const body = {
    flow: route.flow,
    chat_id: chatId,
    message_thread_id: route.thread_id,
    text: [
      `⚠️ Kenji LV5 · ${route.event}`,
      `Intent: ${intent}`,
      ref ? `Reference: ${ref}` : "",
      `Reason: ${reason}`,
      Number.isInteger(decision?.operational?.identity_http_status) ? `Identity lookup HTTP: ${decision.operational.identity_http_status}` : "",
      Number.isInteger(decision?.operational?.fan_in_http_status) ? `Live context HTTP: ${decision.operational.fan_in_http_status}` : "",
      decision?.operational?.fan_in_sources?.client_360 === "skipped" ? "Skipped: Client 360, entitlement, calendar/job/payment." : "",
      `Action: ${route.action}`,
      "Authority: notification_only · Per/canonical backend remains final authority.",
    ].filter(Boolean).join("\n"),
  };
  try {
    const response = await env.TELEGRAM_WORKER.fetch(new Request("https://telegram-worker/telegram/internal/send", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    }));
    return { sent: response.ok, status: response.status, event: route.event, thread_id: route.thread_id };
  } catch {
    return { sent: false, status: 0, event: route.event, thread_id: route.thread_id };
  }
}

export const KENJI_LV5_HYPE_INTERNALS = Object.freeze({ routeForDecision });
