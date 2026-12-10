import { dispatchPaymentNotification, drainPaymentNotifications } from "../../shared/payment-notification-outbox.mjs";
import { readTravelSession, travelBinding } from "../../shared/model-travel-store.mjs";
import { deliverTelegramOnce } from "../../shared/telegram-delivery-once.mjs";
import { resolveOwnerDestination } from "./model-reconfirm-guard.js";

export const MODEL_COMPLETION_OWNER_LANE = "model-completion-owner";
const reviewStates = new Set(["separated", "under_review", "payout_pending"]);

function privateOwner(env) {
  const owner = resolveOwnerDestination(env);
  return owner && /^[1-9]\d*$/.test(owner.chat_id) && !owner.thread_id ? owner.chat_id : "";
}

export async function deliverModelCompletionOwner(env, journal, checkpoint, validateOnly = false) {
  const { session_id: sessionId, binding, owner_id: ownerId } = journal.payload;
  if (!ownerId || privateOwner(env) !== ownerId) return { ok: false, retryable: false, error: "completion_owner_changed" };
  const fresh = await readTravelSession(env, sessionId);
  if (!reviewStates.has(fresh.fields?.model_session_state) || await travelBinding(fresh) !== binding) {
    return { ok: false, retryable: false, error: "completion_context_changed" };
  }
  const service = env.TELEGRAM_WORKER;
  const url = service?.fetch ? "https://telegram-worker/telegram/internal/send" : env.TELEGRAM_INTERNAL_SEND_URL;
  const token = env.AUTH_SERVICE_STUDIO_TO_TELEGRAM;
  if (!url || !token) return { ok: false, error: "owner_transport_unavailable" };
  if (validateOnly) return { ok: true, recipient: ownerId, state: fresh.fields.model_session_state, binding };
  const link = "https://mmdbkk.com/internal/admin/jobs/completion?session_id=" + encodeURIComponent(sessionId);
  const request = new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-internal-token": token },
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify({
      chat_id: ownerId,
      text: ["นายแบบแจ้งแยกย้ายเรียบร้อย", "งาน " + sessionId, "เปิดรายการเพื่อตรวจสถานะจบงานและค่าตอบแทน", link].join("\n"),
      source: "admin-worker",
      intent: "model_completion_review",
      idempotency_key: journal.id,
    }),
  });
  return deliverTelegramOnce(journal, checkpoint, () => service?.fetch ? service.fetch(request) : fetch(request));
}

export async function notifyModelCompletionOwner(env, record) {
  const bucket = env.PRIVATE_MODEL_MEDIA;
  const ownerId = privateOwner(env);
  if (!ownerId || !bucket?.get || !bucket?.put) return { delivered: false, status: "unavailable" };
  try {
    const sessionId = record.fields.session_id;
    const binding = await travelBinding(record);
    const result = await dispatchPaymentNotification({
      bucket,
      lane: MODEL_COMPLETION_OWNER_LANE,
      eventKey: JSON.stringify([sessionId, binding, ownerId]),
      payload: { session_id: sessionId, binding, owner_id: ownerId },
      deliver: (journal, checkpoint) => deliverModelCompletionOwner(env, journal, checkpoint),
    });
    return { delivered: result.delivered === true, status: result.status };
  } catch {
    return { delivered: false, status: "unavailable" };
  }
}

export function drainModelCompletionOwner(env, now = Date.now()) {
  return drainPaymentNotifications({
    bucket: env.PRIVATE_MODEL_MEDIA,
    lane: MODEL_COMPLETION_OWNER_LANE,
    now,
    limit: 5,
    deliver: (journal, checkpoint) => deliverModelCompletionOwner(env, journal, checkpoint),
  });
}
