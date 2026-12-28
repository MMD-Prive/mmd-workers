// TMIB reader surfaces on the member origin, called from www.mmdbkk.com:
// - the "after EP05" gallery: verified members only
// - episode comments: anyone reads the few the owner chose, verified members write
import { readBoundedJsonObject } from './bounded-json.js';
import { MAX_SHOWN, isEpisode, readRows, saveComment } from '../../shared/tmib-comments.mjs';

export const galleryPath = "/member/api/liff/tmib/galleries/hima-after-05";
export const galleryKey = "tmib/members/hima-after-05-v2.html";
const commentsBase = "/member/api/liff/tmib/comments/";
const webOrigin = "https://www.mmdbkk.com";
const accountOrigin = "https://mmdbkk.com";
const members = new Set(["public_member", "elite", "red_card", "private_standard",
  "private_premium", "vip", "svip", "black_card"]);

export const isTmibReaderPath = path => path === galleryPath || path.startsWith(commentsBase);

function memberStatus(session, resolved) {
  if (!resolved) return 503;
  if (!resolved.memberId || resolved.memberId !== session.memberId) return 403;
  const s = resolved.entitlementSnapshot;
  if (!s || s.schema_version !== "my_mmd_entitlement_resolver_v1" ||
      s.source_status !== "verified" || s.fail_closed !== true ||
      !Array.isArray(s.capability_state?.active) || !Array.isArray(s.entitlements)) return 503;
  if (s.member_blocked !== false || s.fast_trust?.active === true) return 403;
  // The resolver includes expiring_soon in active. Guest Pass and grace alone are not memberships.
  const valid = s.capability_state.active.some(cap => members.has(cap) &&
    (cap === "red_card" ? s.access?.red_card_request_lane : s.access?.public_service_access) === true &&
    s.entitlements.some(row => row?.capability === cap &&
      ![row.member_status, row.access_status].some(state =>
        ["blocked","suspended","revoked","expired","pending","pending_review","under_review","restricted","inactive"].includes(state)) &&
      (row.lifecycle === "active" || row.lifecycle === "expiring_soon")));
  return valid ? 200 : 403;
}

async function checkMember(request, env, readSession, readProfile) {
  const session = await readSession(request, env);
  if (!session?.lineUserId || session.readGraceOnly === true) return { status: 401 };
  if (session.memberExists !== true || !session.memberId) return { status: 403 };
  return { status: memberStatus(session, await readProfile(env, session.lineUserId)), memberId: session.memberId };
}

const clean = value => String(value ?? "").normalize("NFC")
  .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\n{3,}/g, "\n\n").trim();
// Comments are public, so contact details and links are refused.
const contact = /https?:|www\.|\b[\w-]+\.(?:com|net|org|co|me|io|app|th|ly)\b|@\w|\S+@\S+|(?:\d[\s.-]?){8,}|(?:line|ไลน์|ไอดี|telegram|whatsapp|ig)\s*(?:id)?\s*[:：=]/i;

// Match LINE handles without punctuation, but not the "line" in "online".
const lineHandle = /(?:\bline|ไลน์)(?:\s*(?:id|ไอดี))?\s+[a-z0-9._-]+|(?:\bid|ไอดี)\s*(?:line|ไลน์)\s+[a-z0-9._-]+/i;
function hasContact(value) {
  const normalized = value.normalize('NFKC').replace(/[๐-๙]/g, d => String(d.charCodeAt(0) - 0x0e50));
  return contact.test(normalized) || lineHandle.test(normalized);
}

function readComment(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) || body.consent !== true) return { error: "CONSENT_REQUIRED" };
  const name = clean(body.name).replace(/\n/g, " "), text = clean(body.text);
  if (!name || [...name].length > 32 || !text || [...text].length > 350) return { error: "INVALID_LENGTH" };
  if (hasContact(name) || hasContact(text)) return { error: "NO_CONTACT_OR_LINKS" };
  return { name, text };
}

async function owner(episode, memberId) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`tmib-comment:${episode}:${memberId}`));
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, "0")).join("");
}

async function handleComments(request, env, headers, origin, episode, readSession, readProfile) {
  const json = (body, status = 200) => {
    headers.set("Content-Type", "application/json; charset=utf-8");
    return new Response(JSON.stringify(body), { status, headers });
  };
  if (request.method === "OPTIONS" && origin === webOrigin) {
    headers.set("Access-Control-Allow-Methods", "GET, POST");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
    headers.set("Access-Control-Max-Age", "600");
    return new Response(null, { status: 204, headers });
  }
  if (request.method === "GET") {
    const { rows } = await readRows(env.PRIVATE_MODEL_MEDIA, episode);
    return json({ ok: true, items: rows.filter(row => row.show === true).slice(0, MAX_SHOWN)
      .map(({ id, name, text }) => ({ id, name, text })) });
  }
  if (request.method !== "POST") {
    headers.set("Allow", "GET, POST, OPTIONS");
    return json({ ok: false, error: "METHOD_NOT_ALLOWED" }, 405);
  }
  if (origin !== webOrigin || !/^application\/json\b/i.test(request.headers.get("content-type") || ""))
    return json({ ok: false, error: "FORBIDDEN" }, 403);
  const { status, memberId } = await checkMember(request, env, readSession, readProfile);
  if (status !== 200) return json({ ok: false, error: status === 401 ? "LOGIN_REQUIRED" : status === 403 ? "MEMBERS_ONLY" : "UNAVAILABLE" }, status);
  const parsed = await readBoundedJsonObject(request, 4096);
  if (!parsed.ok) return json({ ok: false, error: "INVALID_LENGTH" }, 422);
  const comment = readComment(parsed.value);
  if (comment.error) return json({ ok: false, error: comment.error }, 422);
  const saved = await saveComment(env.PRIVATE_MODEL_MEDIA, episode, await owner(episode, memberId), comment, Date.now());
  if (saved.error) return json({ ok: false, error: saved.error }, 503);
  return json({ ok: true, shown: saved.row.show === true }, 201);
}

export async function handleTmibReader(request, env, readSession, readProfile) {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const headers = new Headers({
    "Cache-Control": "private, no-store, max-age=0",
    "Vary": "Origin, Cookie",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, noarchive, noimageindex",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Cross-Origin-Resource-Policy": "same-site"
  });
  const empty = status => new Response(null, { status, headers });
  if (url.origin !== accountOrigin || url.search) return empty(404);
  const episode = url.pathname.startsWith(commentsBase) ? url.pathname.slice(commentsBase.length) : null;
  if (episode === null ? url.pathname !== galleryPath : !isEpisode(episode)) return empty(404);
  if (origin && origin !== webOrigin && origin !== accountOrigin) return empty(403);
  if (origin === webOrigin) {
    headers.set("Access-Control-Allow-Origin", webOrigin);
    headers.set("Access-Control-Allow-Credentials", "true");
    headers.set("Access-Control-Expose-Headers", "X-TMIB-Gallery");
  }
  try {
    if (episode) return await handleComments(request, env, headers, origin, episode, readSession, readProfile);
    if (request.method !== "GET") {
      headers.set("Allow", "GET");
      return empty(405);
    }
    const { status } = await checkMember(request, env, readSession, readProfile);
    if (status !== 200) return empty(status);
    const file = await env.PRIVATE_MODEL_MEDIA.get(galleryKey);
    if (!file?.body || !file.size) return empty(503);
    headers.set("Content-Type", "text/plain; charset=utf-8");
    headers.set("X-TMIB-Gallery", "hima-after-05-v2");
    return new Response(file.body, { headers });
  } catch {
    return empty(503);
  }
}
