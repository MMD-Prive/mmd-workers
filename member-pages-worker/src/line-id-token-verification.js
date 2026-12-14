import { approvedLineChannelIds } from "./line-channel-audiences.js";

const LINE_VERIFY_URL = "https://api.line.me/oauth2/v2.1/verify";
const VERIFY_TIMEOUT_MS = 5000;

export async function verifyLineIdToken(idToken, env) {
  const channelIds = approvedLineChannelIds(env);
  if (!channelIds.length) return { ok: false, status: 503, code: "LINE_CHANNEL_NOT_CONFIGURED", message: "LINE verification is not configured." };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Number(env.LIFF_VERIFY_TIMEOUT_MS || VERIFY_TIMEOUT_MS));
  try {
    const verifyUrl = env.LINE_ID_TOKEN_VERIFY_URL || LINE_VERIFY_URL;
    let expired = false;
    // The browser supplies only the opaque token. The server owns its approved audiences.
    for (const channelId of channelIds) {
      const verifyInit = {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ id_token: idToken, client_id: channelId }),
        signal: controller.signal,
      };
      const response = env.LINE_ID_TOKEN_VERIFIER?.fetch
        ? await env.LINE_ID_TOKEN_VERIFIER.fetch(new Request(verifyUrl, verifyInit))
        : await fetch(verifyUrl, verifyInit);
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload || typeof payload !== "object") {
        // LINE alone distinguishes expiration; never decode browser claims for identity.
        if (response.status === 400 && payload?.error === "invalid_request" && payload?.error_description === "IdToken expired.") expired = true;
        continue;
      }
      const sub = String(payload.sub || "").trim();
      const aud = String(payload.aud || "").trim();
      const exp = Number(payload.exp || 0);
      if (sub && aud === channelId && Number.isFinite(exp) && exp * 1000 > Date.now()) return { ok: true, sub };
      if (sub && aud === channelId && Number.isFinite(exp) && exp > 0 && exp * 1000 <= Date.now()) expired = true;
    }
    if (expired) return { ok: false, status: 401, code: "LINE_ID_TOKEN_EXPIRED", message: "LINE identity verification expired." };
    return { ok: false, status: 401, code: "LINE_ID_TOKEN_INVALID", message: "LINE identity verification failed." };
  } catch (error) {
    if (error?.name === "AbortError") return { ok: false, status: 504, code: "LINE_VERIFY_TIMEOUT", message: "LINE identity verification timed out." };
    return { ok: false, status: 502, code: "LINE_VERIFY_FAILED", message: "LINE identity verification failed." };
  } finally {
    clearTimeout(timeout);
  }
}
