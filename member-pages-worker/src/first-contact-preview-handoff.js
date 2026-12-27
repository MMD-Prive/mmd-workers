import { FIRST_CONTACT_PREVIEW_ISSUER, PREVIEW_GENDERS } from "../../shared/first-contact.mjs";

const ISSUER = new URL(FIRST_CONTACT_PREVIEW_ISSUER);
const TTL_MS = 30 * 60 * 1000;
const ENCODER = new TextEncoder();
const TOKEN_FORMAT = /^[a-f0-9]{56,260}$/;

export function isPreviewHandoffIssuer(url) {
  return url.pathname === ISSUER.pathname;
}

export async function issuePreviewHandoff(request, env) {
  const url = new URL(request.url);
  if (url.origin !== ISSUER.origin || request.method !== "POST"
    || request.headers.get("x-mmd-service-binding") !== "telegram-worker") return response(404, { ok: false });
  const body = await request.json().catch(() => null);
  if (!PREVIEW_GENDERS.includes(body?.gender)) return response(400, { ok: false });
  const key = await handoffKey(env);
  if (!key) return response(503, { ok: false });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = ENCODER.encode(JSON.stringify([body.gender, Date.now() + TTL_MS]));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext));
  const handoff = Array.from([...iv, ...encrypted], (byte) => byte.toString(16).padStart(2, "0")).join("");
  return response(200, { ok: true, handoff });
}

export async function resolvePreviewHandoff(token, env) {
  if (typeof token !== "string" || !TOKEN_FORMAT.test(token) || token.length % 2) return null;
  try {
    const key = await handoffKey(env);
    if (!key) return null;
    const bytes = Uint8Array.from(token.match(/../g), (pair) => Number.parseInt(pair, 16));
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, key, bytes.slice(12));
    const [gender, expiresAt] = JSON.parse(new TextDecoder().decode(plaintext));
    if (!PREVIEW_GENDERS.includes(gender) || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return null;
    return {
      entry_source: "telegram_preview",
      ...(gender === "prefer_not_to_say" ? {} : { gender, gender_source: "telegram_preview_self_reported" }),
    };
  } catch {
    return null;
  }
}

async function handoffKey(env) {
  const secret = String(env.LIFF_SESSION_SECRET || "");
  if (secret.length < 32) return null;
  const hash = await crypto.subtle.digest("SHA-256", ENCODER.encode(`mmd-telegram-preview-first-contact-v1\n${secret}`));
  return crypto.subtle.importKey("raw", hash, "AES-GCM", false, ["encrypt", "decrypt"]);
}

function response(status, payload) {
  return Response.json(payload, { status, headers: { "cache-control": "no-store" } });
}
