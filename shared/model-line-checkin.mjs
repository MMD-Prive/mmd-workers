// The model's LINE card: links and the safety record of taps. A tap record is never a payment step or payout input.
import { notificationDigest } from './payment-notification-outbox.mjs';

export const MODEL_TAP_PATH = '/v1/model/tap';
export const CARD_KINDS = ['offer', 'ack', 'travel', 'arrived', 'left'];
const ROOT = 'model-checkin/v1/', LIFE_MS = 24 * 3600000;
const bucketOf = env => {
  const bucket = env.SESSION_COMPLETION_STATE || env.PRIVATE_MODEL_MEDIA;
  if (!bucket?.get || !bucket?.put) throw new Error('checkin_storage_unavailable');
  return bucket;
};
const readJson = async (bucket, key) => { const object = await bucket.get(key); return object ? JSON.parse(await object.text()) : null; };
const save = (bucket, key, value) => bucket.put(key, JSON.stringify(value), { httpMetadata: { contentType: 'application/json' } });
const tapKey = async (sessionId, kind) => `${ROOT}taps/${await notificationDigest(sessionId)}-${kind}.json`;

// A random link per question. Only its digest is stored, so reading storage does not reveal a working link.
export async function createTapLink(env, { sessionId, modelId, kind, start, expected, world = 'curated' }, now) {
  const token = [...crypto.getRandomValues(new Uint8Array(24))].map(byte => byte.toString(16).padStart(2, '0')).join('');
  await save(bucketOf(env), `${ROOT}links/${await notificationDigest(token)}.json`, { session_id: sessionId, model_record_id: modelId, kind, start, expected, world, expires_at: ['offer', 'ack'].includes(kind) ? expected : now + LIFE_MS });
  return `https://mmdbkk.com${MODEL_TAP_PATH}?t=${token}`;
}
export async function readTapLink(env, token, now) {
  if (!/^[0-9a-f]{48}$/.test(token || '')) return null;
  const link = await readJson(bucketOf(env), `${ROOT}links/${await notificationDigest(token)}.json`);
  return link && link.expires_at > now ? link : null;
}
export async function recordTap(env, link, now) {
  const bucket = bucketOf(env), key = await tapKey(link.session_id, link.kind), prior = await readJson(bucket, key);
  if (prior?.start === link.start) return { first: false };
  await save(bucket, key, { start: link.start, tapped_at: now });
  return { first: true };
}
// A tap counts only for the same appointment. Unreadable storage counts as "no tap": a false alarm beats silence.
export async function readTaps(env, sessionId, start) {
  const one = async kind => { try { return (await readJson(bucketOf(env), await tapKey(sessionId, kind)))?.start === start; } catch { return false; } };
  const [arrived, left] = await Promise.all([one('arrived'), one('left')]);
  return { arrived, left };
}

export function checkinMessage(kind, link, clock) {
  const text = { offer: 'มีงานใหม่ครับ ดูก่อนว่ารับไหม', ack: `พรุ่งนี้มีงาน ${clock} น.`, travel: `วันนี้มีงาน ${clock} น.`, arrived: `ถึงยังครับ (นัด ${clock} น.)`, left: 'กลับแล้วใช่ไหมครับ' }[kind];
  const label = { offer: 'ดูงาน', ack: 'ดูงาน', travel: 'ออกเดินทางแล้ว', arrived: 'ถึงแล้ว', left: 'กลับแล้ว' }[kind];
  return { type: 'template', altText: text, template: { type: 'buttons', text, actions: [
    { type: 'uri', label, uri: link + (['offer', 'ack'].includes(kind) ? '&a=view' : '&a=ok') },
    ...(['offer', 'ack'].includes(kind) ? [] : [{ type: 'uri', label: 'ช่วยด้วย', uri: link + '&a=help' }]),
  ] } };
}
