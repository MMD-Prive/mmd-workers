import { verifyLineIdToken } from "./line-id-token-verification.js";
import { renderFirstContact } from "./first-contact-page.js";
import { resolvePreviewHandoff } from "./first-contact-preview-handoff.js";
import {
  FIRST_CONTACT_API, FIRST_CONTACT_LIFF_ID, FIRST_CONTACT_SCHEMA, firstContactRecordId,
} from "../../shared/first-contact.mjs";

const BUDGETS = {
  public: ["3500", "5000", "7000", "10000", "12000", "15000", "20000", "30000", "50000"],
  private: ["15000", "20000", "30000", "50000", "100000_plus"],
};
const HOSTS = new Set(["mmdbkk.com", "www.mmdbkk.com"]);
const MAX_BODY = 8192;
const HEADERS = {
  "cache-control": "private, no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex, nofollow, noarchive",
};

export function isFirstContactPath(url) {
  const path = url.pathname.replace(/\/$/, "");
  if (path === FIRST_CONTACT_API) return true;
  if (path !== "/member/liff") return false;
  const outerIntent = url.searchParams.get("intent") ?? url.searchParams.get("liff_intent");
  if (outerIntent !== null) return outerIntent === "first-contact";
  const query = liffState(url);
  return (query.get("intent") ?? query.get("liff_intent")) === "first-contact";
}

export async function handleFirstContact(request, env) {
  const url = new URL(request.url);
  if (url.pathname.replace(/\/$/, "") !== FIRST_CONTACT_API) {
    if (!["GET", "HEAD"].includes(request.method)) return reply(405, "METHOD_NOT_ALLOWED", { allow: "GET, HEAD" });
    const nonce = crypto.randomUUID().replaceAll("-", "");
    const configuredLiffId = String(env.LINE_LIFF_ID || env.LIFF_ID || "");
    const liffId = /^\d{8,16}-[\w-]{4,30}$/.test(configuredLiffId) ? configuredLiffId : FIRST_CONTACT_LIFF_ID;
    const receivedHandoff = url.searchParams.get("handoff") ?? liffState(url).get("handoff");
    const handoff = receivedHandoff && /^[a-f0-9]{56,260}$/.test(receivedHandoff) ? receivedHandoff : "";
    return new Response(request.method === "HEAD" ? null : renderFirstContact({ nonce, liffId, handoff, budgets: BUDGETS }), {
      headers: {
        ...HEADERS,
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": `default-src 'self'; script-src 'self' 'nonce-${nonce}' https://static.line-scdn.net; connect-src 'self' https://api.line.me https://access.line.me; style-src 'nonce-${nonce}' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' https://cdn.jsdelivr.net; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
      },
    });
  }
  if (request.method !== "POST") return reply(405, "METHOD_NOT_ALLOWED", { allow: "POST" });
  if (url.protocol !== "https:" || !HOSTS.has(url.hostname) || request.headers.get("origin") !== url.origin) {
    return reply(403, "ORIGIN_NOT_ALLOWED");
  }
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) return reply(415, "INVALID_INPUT");
  const body = await readBody(request);
  if (!body || !["contact", "preferences"].includes(body.stage)) return reply(400, "INVALID_INPUT");
  const details = body.stage === "contact" ? contactDetails(body) : preferenceDetails(body);
  if (!details || typeof body.id_token !== "string" || !body.id_token || body.id_token.length > 4096) return reply(400, "INVALID_INPUT");

  const verified = await verifyLineIdToken(body.id_token, env);
  if (!verified.ok) return reply(verified.status === 401 ? 401 : 503, verified.code);
  const uid = verified.sub;
  if (!/^U[a-f0-9]{32}$/i.test(uid)) return reply(401, "LINE_ID_TOKEN_INVALID");
  const contactId = await firstContactRecordId(uid, "contact");
  try {
    if (body.stage === "contact") {
      const handoff = body.handoff ? await resolvePreviewHandoff(body.handoff, env) : null;
      // An expired or unreadable Telegram link must not lose what the visitor typed.
      // Save the contact; only the self-reported gender is dropped.
      const previous = handoff ? null : await readContact(env, contactId, uid);
      const source = handoff || contactSource(previous)
        || (body.handoff ? { entry_source: "telegram_preview", handoff_status: "expired" } : { entry_source: "line" });
      await upsertInbox(env, {
        inbox_id: contactId,
        source: "line",
        intent: "note_only",
        member_name: details.name,
        member_email: details.email,
        member_phone: details.phone,
        line_user_id: uid,
        admin_note: "ข้อมูลติดต่อ · ลูกค้าใหม่",
        payload_json: JSON.stringify({
          schema: FIRST_CONTACT_SCHEMA,
          stage: "contact",
          identity: "verified_line",
          ...source,
        }),
        status: "new",
      });
    } else {
      const contact = await readContact(env, contactId, uid);
      if (!contact) return reply(409, "CONTACT_REQUIRED");
      await upsertInbox(env, {
        inbox_id: await firstContactRecordId(uid, "preferences"),
        source: "line",
        intent: "note_only",
        line_user_id: uid,
        admin_note: "ความชอบและงบ · ลูกค้าใหม่",
        payload_json: JSON.stringify({
          schema: FIRST_CONTACT_SCHEMA,
          stage: "preferences",
          contact_ref: contactId,
          ...details,
        }),
        status: "new",
      });
      return Response.json({
        ok: true,
        stage: "preferences",
        show_public_links: contactSource(contact)?.gender === "female",
      }, { headers: HEADERS });
    }
    return Response.json({ ok: true, stage: body.stage }, { headers: HEADERS });
  } catch {
    return reply(503, "SAVE_UNAVAILABLE");
  }
}

function liffState(url) {
  const state = url.searchParams.get("liff.state") || url.searchParams.get("liff_state") || "";
  return new URLSearchParams(state.includes("?") ? state.slice(state.indexOf("?") + 1) : state);
}

async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      size += value.byteLength;
      if (size > MAX_BODY) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  }
}

function contactDetails(body) {
  const name = boundedText(body.name, 100);
  const email = boundedText(body.email, 254).toLowerCase();
  const rawPhone = boundedText(body.phone, 40);
  const phone = rawPhone.replace(/[().\s-]/g, "");
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\+?[0-9]{8,15}$/.test(phone)) return null;
  return { name, email, phone };
}

function preferenceDetails(body) {
  const { world, model_preference, budget } = body;
  const bodyType = boundedText(body.body_type, 120);
  const skinTone = boundedText(body.skin_tone, 120);
  if (typeof world !== "string" || !Object.hasOwn(BUDGETS, world) || !BUDGETS[world].includes(budget)
    || !["straight", "gay", "both"].includes(model_preference) || !bodyType || !skinTone) return null;
  return {
    world,
    model_preference,
    body_type: bodyType,
    skin_tone: skinTone,
    budget_choice: budget,
    budget_max_thb: budget === "100000_plus" ? null : Number(budget),
  };
}

function boundedText(value, max) {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length <= max && !/[\u0000-\u001f\u007f]/u.test(text) ? text : "";
}

async function readContact(env, contactId, uid) {
  const url = new URL(inboxUrl(env));
  url.searchParams.set("filterByFormula", `AND({inbox_id}='${contactId}',{line_user_id}='${uid}')`);
  url.searchParams.set("maxRecords", "2");
  url.searchParams.append("fields[]", "inbox_id");
  url.searchParams.append("fields[]", "payload_json");
  const result = await inboxRequest(env, url);
  if (!Array.isArray(result.records) || result.records.length > 1) throw new Error("contact_lookup_unavailable");
  const fields = result.records[0]?.fields;
  const payload = JSON.parse(fields?.payload_json || "null");
  return fields?.inbox_id === contactId && payload?.schema === FIRST_CONTACT_SCHEMA
    && payload.stage === "contact" && payload.identity === "verified_line" ? payload : null;
}

function contactSource(payload) {
  if (payload?.entry_source !== "telegram_preview") return null;
  const { gender, gender_source } = payload;
  return {
    entry_source: "telegram_preview",
    ...(gender_source === "telegram_preview_self_reported" && gender ? { gender, gender_source } : {}),
  };
}

async function upsertInbox(env, fields) {
  const data = await inboxRequest(env, inboxUrl(env), {
    method: "PATCH",
    body: JSON.stringify({ performUpsert: { fieldsToMergeOn: ["inbox_id"] }, records: [{ fields }] }),
  });
  if (data.records?.length !== 1 || data.records[0].fields?.inbox_id !== fields.inbox_id) throw new Error("inbox_not_saved");
}

function inboxUrl(env) {
  return `https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID || "")}/${encodeURIComponent(env.AIRTABLE_TABLE_CONSOLE_INBOX || "MMD — Console Inbox")}`;
}

async function inboxRequest(env, url, init = {}) {
  if (!env.AIRTABLE_BASE_ID || !env.AIRTABLE_API_KEY) throw new Error("inbox_not_configured");
  const request = new Request(url, {
    ...init,
    headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(6500),
  });
  const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(request) : await fetch(request);
  if (!response.ok) throw new Error("inbox_unavailable");
  return response.json();
}

function reply(status, code, extra = {}) {
  return Response.json({ ok: false, code }, { status, headers: { ...HEADERS, ...extra } });
}
