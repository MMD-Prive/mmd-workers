// Owner-only safety messages for a working model. Never sent to a customer or a shared room.
import { resolveOwnerDestination } from '../admin-worker/src/model-reconfirm-guard.js';

const text = (value, max = 200) => String(value ?? '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max);
export const escapeTelegram = value => text(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const ictClock = ms => new Date(Number(ms) + 7 * 3600000).toISOString().slice(11, 16);

export function jobLink(sessionId) {
  return `https://mmdbkk.com/internal/admin/jobs/completion?session_id=${encodeURIComponent(sessionId)}`;
}

// Resolves to a confirmed result only when Telegram itself accepted the message.
// `rejected` proves non-delivery; `unknown` means the reply was lost.
export async function sendOwnerSafetyMessage(env, { message, intent, source, sessionId = '', token, timeoutMs = 8000 }) {
  const owner = resolveOwnerDestination(env);
  if (!owner) return { delivered: false, status: 'owner_destination_missing' };
  const service = env.TELEGRAM_WORKER || env.TELEGRAM_ROUTER;
  if (!token || !(service?.fetch || env.TELEGRAM_INTERNAL_SEND_URL)) return { delivered: false, status: 'owner_transport_unavailable' };
  const request = new Request(service?.fetch ? 'https://telegram-worker/telegram/internal/send' : env.TELEGRAM_INTERNAL_SEND_URL, {
    method: 'POST', signal: AbortSignal.timeout(timeoutMs),
    headers: { 'content-type': 'application/json', 'x-internal-token': token },
    body: JSON.stringify({ chat_id: owner.chat_id, text: message, parse_mode: 'HTML', disable_web_page_preview: true, source, intent,
      ...(sessionId ? { session_id: sessionId } : {}),
      ...(owner.thread_id ? { message_thread_id: owner.thread_id, thread_id: owner.thread_id } : {}) }),
  });
  try {
    const response = await (service?.fetch ? service.fetch(request) : fetch(request));
    const body = await response.json();
    if (response.ok && body?.telegram?.ok === true) return { delivered: true, status: 'delivered' };
    return { delivered: false, status: body?.telegram?.ok === false ? 'rejected' : 'unknown' };
  } catch { return { delivered: false, status: 'unknown' }; }
}
