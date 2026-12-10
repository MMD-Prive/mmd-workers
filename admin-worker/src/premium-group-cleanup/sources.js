// Read-only Airtable sources for the premium group cleanup audit. Never writes.
import { clean } from "../hype-job-daily/util.js";

const DEFAULT_BASE = "appsV1ILPRfIjkaYg";
const DEFAULT_ENTITLEMENTS = "tblNImdF9PKAxhXGi";
const DEFAULT_CLIENTS = "tblVv58TCbwh5j1fS";
const MAX_PAGES = 5;

function cfg(env = {}) {
  return {
    token: clean(env.AIRTABLE_API_KEY || env.AIRTABLE_TOKEN, 400),
    base: clean(env.AIRTABLE_BASE_ID, 40) || DEFAULT_BASE,
    entitlements: clean(env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS_ID, 40) || DEFAULT_ENTITLEMENTS,
    clients: clean(env.AIRTABLE_TABLE_CLIENTS_ID, 40) || DEFAULT_CLIENTS,
  };
}

async function getJson(url, token, fetchImpl) {
  const res = await fetchImpl(url, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`airtable_http_${res.status}`);
  return res.json();
}

export async function readEntitlements(env, fetchImpl = fetch) {
  const c = cfg(env);
  if (!c.token) throw new Error("airtable_token_missing");
  const records = [];
  let offset = "";
  for (let page = 0; page < MAX_PAGES; page++) {
    const qs = new URLSearchParams({ pageSize: "100" });
    if (offset) qs.set("offset", offset);
    const data = await getJson(`https://api.airtable.com/v0/${c.base}/${c.entitlements}?${qs}`, c.token, fetchImpl);
    records.push(...(data.records || []));
    offset = data.offset || "";
    if (!offset) return { records, truncated: false };
  }
  return { records, truncated: true };
}

function profilePhotoUrl(client) {
  const attachments = Array.isArray(client["Profile Photo"]) ? client["Profile Photo"] : [];
  for (const attachment of [...attachments].reverse()) {
    if (!["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"].includes(attachment?.type)) continue;
    for (const candidate of [attachment.thumbnails?.small?.url, attachment.url]) {
      try {
        const url = new URL(candidate);
        if (url.protocol === "https:" && !url.username && !url.password && !url.port
          && url.hostname.endsWith(".airtableusercontent.com")) return url.href;
      } catch { /* An attachment may have no thumbnail or usable URL. */ }
    }
  }
  try {
    const url = new URL(clean(client.line_picture_url, 800));
    if (url.origin === "https://profile.line-scdn.net" && !url.username && !url.password) return url.href;
  } catch { /* Older customer records may have no LINE profile image. */ }
  return "";
}

export function makeTelegramLookup(env, fetchImpl = fetch) {
  const c = cfg(env);
  return async function lookupTelegram(lineUserId, { includeProfile = false, clientId = "" } = {}) {
    const id = clean(lineUserId, 80);
    if (!id && !(includeProfile && /^rec[A-Za-z0-9]{14}$/.test(clientId))) return { state: "not_linked" };
    if (/["\\]/.test(id)) return { state: "not_linked" };
    const qs = new URLSearchParams({ maxRecords: "3", filterByFormula: id ? `{line_user_id}="${id}"` : `RECORD_ID()="${clientId}"` });
    let data;
    try {
      data = await getJson(`https://api.airtable.com/v0/${c.base}/${c.clients}?${qs}`, c.token, fetchImpl);
    } catch {
      return { state: "lookup_failed" };
    }
    const rows = (data.records || []).map((r) => r.fields || {});
    const verified = rows.filter((f) => clean(f.telegram_verification_status, 40).toLowerCase() === "verified" && clean(f.telegram_user_id, 40));
    const ids = new Set(verified.map((f) => clean(f.telegram_user_id, 40)));
    if (rows.length === 1 && (ids.size === 1 || includeProfile)) {
      const client = rows[0];
      const displayName = [client["Per Rename"], client.mmd_client_name, client["Client Name (Display)"], client["Client Name"], client.line_display_name]
        .map((value) => clean(value, 100)).find(Boolean) || "";
      const photoUrl = profilePhotoUrl(client);
      return { state: ids.size ? "linked" : "not_linked", telegram_user_id: [...ids][0], display_name: displayName, photo_url: photoUrl };
    }
    if (ids.size > 1 || rows.length > 1) return { state: "ambiguous" };
    return { state: "not_linked" };
  };
}

// Read-only presence check via telegram-worker (getChatMember only). Returns { presence }.
export function makePresenceCheck(env, fetchImpl = fetch) {
  const base = clean(env.TELEGRAM_INTERNAL_SEND_URL, 500).replace(/\/telegram\/internal\/send.*$/, "");
  const serviceToken = clean(env.AUTH_SERVICE_STUDIO_TO_TELEGRAM, 500);
  if (!base || !serviceToken) return null;
  return async function checkPresence(telegramUserId, room = "premium") {
    const res = await fetchImpl(`${base}/telegram/internal/member-presence`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-internal-token": serviceToken },
      body: JSON.stringify({ telegram_user_id: String(telegramUserId), room: String(room) }),
      signal: AbortSignal.timeout(8000),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || body?.ok !== true) return { presence: "unknown" };
    return { presence: body.presence };
  };
}
