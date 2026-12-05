import { callState, queueProtectedRoomCheck } from "./protected-room-lifecycle.js";

export const CONTROL_PATH = "/__internal/hype/protected-rooms";
const PRIVATE_HOST = "telegram-worker.internal";

// Staging Airtable Automation calls this only after a canonical entitlement changes.
export async function airtableProtectedRoomChange(request, env) {
  const host = new URL(request.url).hostname;
  if (request.method !== "POST" || !env.HYPE_AIRTABLE_CHANGE_HOST || host !== env.HYPE_AIRTABLE_CHANGE_HOST
    || !env.HYPE_AIRTABLE_CHANGE_SECRET || request.headers.get("authorization") !== "Bearer " + env.HYPE_AIRTABLE_CHANGE_SECRET) {
    return reply({ error: "unauthorized" }, 403);
  }
  const body = await request.json().catch(() => null);
  if (!/^rec[A-Za-z0-9]{14}$/.test(body?.recordId || "")) return reply({ error: "invalid_record" }, 400);
  return scheduleSubject(env, { record_id: body.recordId });
}

async function scheduleSubject(env, identity) {
  if (env.HYPE_BLACK_ROOM_ENABLED !== "true" && env.HYPE_INNER_ROOM_ENABLED !== "true") return reply({ state: "disabled" });
  try {
    const source = await env.TELEGRAM_BIND_AUTHORITY.fetch(new Request("https://admin-worker.internal/__internal/telegram-identity-bind", {
      method: "POST", headers: { "content-type": "application/json", "x-mmd-service-binding": "telegram-worker" },
      body: JSON.stringify({ operation: "protected_room_subject", ...identity }),
    }));
    if (!source.ok) return reply({ state: "authority_unavailable" }, 503);
    const subject = await source.json();
    if (!subject.telegram_user_id) return reply({ state: "identity_review" });
    return reply(await queueProtectedRoomCheck(env, subject.telegram_user_id));
  } catch { return reply({ state: "authority_unavailable" }, 503); }
}

export async function protectedRoomControl(request, env) {
  if (request.method !== "POST" || new URL(request.url).hostname !== PRIVATE_HOST) return reply({ error: "internal_only" }, 403);
  const body = await request.json().catch(() => null);
  if (!body) return reply({ error: "invalid_request" }, 400);
  const provided = request.headers.get("x-hype-room-secret");
  if (body.operation === "entitlement_changed") {
    const secret = body.caller === "admin" ? env.AUTH_SERVICE_STUDIO_TO_TELEGRAM :
      body.caller === "payments" ? env.AUTH_SERVICE_PAYMENTS_TO_TELEGRAM : "";
    if (!secret || secret !== provided) return reply({ error: "unauthorized" }, 403);
    if (!/^U[0-9a-f]{32}$/i.test(body.lineId || "")) return reply({ state: "identity_required" }, 400);
    return scheduleSubject(env, { line_user_id: body.lineId });
  }
  if (!env.HYPE_ROOM_OWNER_SECRET || provided !== env.HYPE_ROOM_OWNER_SECRET) return reply({ error: "owner_service_required" }, 403);
  const namespace = env.HYPE_PROTECTED_ROOM_STATE;
  if (!namespace) return reply({ error: "storage_unavailable" }, 503);
  const ids = [...new Set(String(env.HYPE_PROTECTED_ROOM_TEST_USERS || "").split(",").map(id => id.trim()).filter(id => /^\d{5,20}$/.test(id)))];
  const subjects = ids.map(id => ({ id, ref: namespace.idFromName(id).toString() }));
  if (body.operation === "audit") {
    const page = Number(body.page ?? 0);
    if (!Number.isSafeInteger(page) || page < 0) return reply({ error: "invalid_page" }, 400);
    const batch = subjects.slice(page * 10, page * 10 + 10);
    const items = await Promise.all(batch.map(async subject => {
      const result = await callState(env, subject.id, { operation: "audit" });
      return { ref: subject.ref, history: result.history || [], cases: Object.values(result.cases || {}), unavailable: !Array.isArray(result.history) };
    }));
    return reply({ items, more: subjects.length > (page + 1) * 10 });
  }
  if (body.operation === "review") {
    const subject = subjects.find(item => item.ref === body.ref);
    if (!subject) return reply({ error: "case_not_found" }, 404);
    const result = await callState(env, subject.id, { operation: "review", room: body.room, eventId: body.eventId, decision: body.decision });
    return reply(result, ["owner_acknowledge", "owner_recheck"].includes(result.state) ? 200 : 409);
  }
  return reply({ error: "invalid_operation" }, 400);
}
function reply(body, status = 200) {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}
