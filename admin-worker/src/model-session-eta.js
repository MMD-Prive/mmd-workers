import { readTravelSession, ETA_AUTHORITY_HEADER, declaredEtaAuthority } from "../../shared/model-travel-store.mjs";
import { notifyTravelEvent } from "./model-travel-notification.js";

// Both entry points check the caller and allowed actions first. Events rechecks
// assignment, state and intent against the session immediately before writing.
export async function sendVerifiedModelEta(env, modelId, sessionId, etaMinutes, body) {
  const failure = (status, error, detail) => ({ status, data: { ok: false, error, detail } });
  if (!env.EVENTS_WORKER || typeof env.EVENTS_WORKER.fetch !== "function") {
    return failure(503, "eta_service_not_ready");
  }
  const serviceToken = String(env.AUTH_SERVICE_ADMIN_TO_EVENTS || env.CONFIRM_KEY || "").trim();
  if (!serviceToken) return failure(503, "eta_service_auth_not_ready");

  const upstream = await env.EVENTS_WORKER.fetch(new Request("https://events-worker.internal/__internal/model/session/eta", {
    method: "POST",
    headers: { "content-type": "application/json", "X-Internal-Token": serviceToken, [ETA_AUTHORITY_HEADER]: declaredEtaAuthority(env) },
    body: JSON.stringify({
      session_id: sessionId,
      eta_minutes: etaMinutes,
      intent_key:body.intent_key,
      expected_eta_updated_at:body.expected_eta_updated_at??null,
      model_record_id: modelId,
      source: "model_liff",
    }),
  }));
  const eta = await upstream.json().catch(() => ({}));
  if (!upstream.ok) return failure(upstream.status, eta.error || "eta_update_failed", eta);
  if (eta.ok !== true || eta.session_id !== sessionId || eta.eta_minutes !== etaMinutes ||
      !Number.isFinite(Date.parse(eta.eta_updated_at)) || !Number.isFinite(Date.parse(eta.eta_arrival_at))) {
    return failure(502, "eta_receipt_invalid");
  }

  let delivery = { delivered: false, status: "unavailable" };
  try { delivery = await notifyTravelEvent(env, await readTravelSession(env, sessionId), `eta:${eta.eta_updated_at}`, "eta"); } catch {}

  return { status: 200, data: {
    ok: true,
    eta: { owner: "events-worker", eta_minutes: etaMinutes, updated_at: eta.eta_updated_at || null, arrival_at: eta.eta_arrival_at || null, server_now: eta.server_now || null },
    delivery,
  } };
}
