import { deliverNoticeOnce, notificationDigest } from "./payment-notification-outbox.mjs";

export const NOTICE_RPC = "/v1/internal/kenji/owner-membership-notice";
export const validRecipient = value => typeof value === "string" && /^U[0-9a-f]{32}$/.test(value);
export const fingerprint = ({ id, to, text, revision, nonce }) =>
  notificationDigest(JSON.stringify(["@mmdprive", "push", id, to, text, revision, nonce]));

// Called only behind the admin service-binding AND internal bearer checks.
// A service credential alone cannot authorize arbitrary push copy or replay it.
export async function receiveMembershipNotice(request, env, sender) {
  if (request.method !== "POST") return Response.json({ error: "post_required" }, { status: 405 });
  try {
    const payload = await request.json();
    const { id, to, text, nonce, revision } = payload;
    if (!validRecipient(to) || typeof text !== "string" || !text.trim() || text.length > 500 ||
        !/^[a-f0-9]{64}$/.test(revision) || !/^[0-9a-f-]{36}$/.test(nonce)) {
      return Response.json({ error: "invalid_notice" }, { status: 400 });
    }
    const outcome = await deliverNoticeOnce(env.LINE_SLIP_EVIDENCE, id, await fingerprint(payload),
      () => sender(env, to, text, {
        trusted_event: true, noticeKey: nonce, signal: AbortSignal.timeout(8000),
      }));
    if (outcome) return Response.json(outcome);
  } catch { /* Never forward payloads, upstream bodies or raw exceptions. */ }
  return Response.json({ result: "DELIVERY_UNKNOWN" }, { status: 409 });
}
