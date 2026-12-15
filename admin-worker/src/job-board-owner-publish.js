import { resolveJobBoardEntryMode } from "../../shared/job-board-entry-mode.mjs";

import { runChannelCheck } from "./job-board-channel-check.js";

export const ADMIN_JOB_BOARD_PUBLISH_PATH = "/v1/admin/job-board/publish";
const CUSTOMER_GENDERS = new Set(["male", "female", "couple", "mixed", "unspecified"]);

function clean(value, max = 1000) {
  return String(value ?? "").trim().slice(0, max);
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, private",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

function actorAllowed(actor) {
  return actor?.id && (actor.role === "owner" || actor.role === "admin");
}

function normalizeGender(value) {
  const gender = clean(value, 32).toLowerCase();
  return CUSTOMER_GENDERS.has(gender) ? gender : "unspecified";
}

export function normalizePublishInput(body = {}) {
  const boardText = clean(body.board_text || body.listing_description || body.brief, 1000);
  if (!boardText) throw Object.assign(new Error("job_board_text_required"), { status: 400 });
  if (String(body.board_text || body.listing_description || body.brief || "").trim().length > 1000) {
    throw Object.assign(new Error("job_board_text_too_long"), { status: 400 });
  }

  const world = clean(body.world || body.job_visibility, 20).toLowerCase() === "private" ? "private" : "public";
  const confidentiality = typeof body.confidentiality === "boolean"
    ? body.confidentiality
    : /🔐|ความลับ|confidential/i.test(boardText);
  const compensation = clean(body.compensation || body.budget_text || "", 120);
  const customerGender = normalizeGender(body.customer_gender);
  const listingKind = body.listing_kind === "recruitment" ? "recruitment" : "job";
  // Preserve the fingerprint of older publish retries that did not include this
  // option. The canonical worker resolves their historical default on creation.
  const entryMode = body.application_entry_mode === undefined ? undefined : resolveJobBoardEntryMode({
    application_entry_mode: body.application_entry_mode, world, listing_kind: listingKind,
  });

  return {
    id: clean(body.job_id || body.id, 128) || undefined,
    status: "published",
    listing_kind: listingKind,
    application_entry_mode: entryMode,
    brief: boardText,
    listing_description: boardText,
    title: clean(body.title, 160) || undefined,
    category: clean(body.category, 80) || undefined,
    duration: clean(body.duration, 80) || undefined,
    date: clean(body.date || body.job_date, 80) || undefined,
    time: clean(body.time || body.start_time, 80) || undefined,
    area: clean(body.area || body.district || body.province || body.location_name, 120) || undefined,
    venue_name: clean(body.venue_name, 160) || undefined,
    compensation: compensation || undefined,
    customer_count: Number.isInteger(Number(body.customer_count)) && Number(body.customer_count) > 0
      ? Number(body.customer_count)
      : 1,
    customer_gender: customerGender,
    world,
    confidentiality,
    budget_disclosure_approved: world === "private" && body.budget_disclosure_approved === true,
    safe_customer_description: clean(body.safe_customer_description, 500) || undefined,
    required_appearance_profile: clean(body.required_appearance_profile, 600) || undefined,
    owner_note: clean(body.owner_note, 1200) || undefined,
    media_requirements: {
      count: Number.isInteger(Number(body.media_count)) && Number(body.media_count) > 0
        ? Math.min(12, Number(body.media_count))
        : 1,
    },
  };
}

export function isAdminJobBoardPublishRequest(path, method) {
  return path === ADMIN_JOB_BOARD_PUBLISH_PATH && method === "POST";
}

export const ADMIN_BROADCAST_READ_PREFIX = "/v1/admin/jobs/broadcast";
const ENTRY_MODE_PATH = /^\/v1\/admin\/jobs\/broadcast\/([A-Za-z0-9][A-Za-z0-9_-]{2,99})\/entry-mode$/;
const BRIEF_EDIT_PATH = /^\/v1\/admin\/jobs\/broadcast\/([A-Za-z0-9][A-Za-z0-9_-]{2,99})\/brief$/;
const JOB_BOARD_CLOSE_PATH = /^\/v1\/admin\/jobs\/broadcast\/([A-Za-z0-9][A-Za-z0-9_-]{2,99})\/close$/;
const OWNER_REVIEW_PATH = /^\/v1\/admin\/jobs\/broadcast\/([A-Za-z0-9][A-Za-z0-9_-]{2,99})\/owner-review$/;
const SCREENING_PATH = /^\/v1\/admin\/jobs\/broadcast\/([A-Za-z0-9][A-Za-z0-9_-]{2,99})\/candidates\/([A-Za-z0-9][A-Za-z0-9_-]{2,99})\/screening$/;
export function isAdminBroadcastReadRequest(path, method) {
  return method === "POST" && (path === ADMIN_BROADCAST_READ_PREFIX + "/channel-check" || OWNER_REVIEW_PATH.test(path) || SCREENING_PATH.test(path)) || method === "GET" && (path === ADMIN_BROADCAST_READ_PREFIX || path.startsWith(`${ADMIN_BROADCAST_READ_PREFIX}/`));
}
export function isAdminJobBoardEntryModeRequest(path, method) {
  return method === "POST" && ENTRY_MODE_PATH.test(path);
}
export function isAdminJobBoardBriefRequest(path, method) {
  return method === "POST" && BRIEF_EDIT_PATH.test(path);
}
export function isAdminJobBoardCloseRequest(path, method) {
  return method === "POST" && JOB_BOARD_CLOSE_PATH.test(path);
}
async function ownerScope(actor) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`broadcast-owner:${actor.id}`));
  return [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function bridge(request, env, actor, path, body) {
  if (!actorAllowed(actor)) return json({ ok: false, error: "owner_admin_session_required", outcome: "rejected" }, 401);
  if (typeof env.PUBLIC_JOB_BOARD_WORKER?.fetch !== "function") return json({ ok: false, error: "public_job_board_binding_required", outcome: "uncertain" }, 503);
  try {
    const headers = { accept: "application/json", "x-mmd-owner-scope": await ownerScope(actor) };
    if (request.headers.has("range")) headers.range = request.headers.get("range");
    if (body) {
      headers["content-type"] = "application/json";
      const idempotencyKey = request.headers.get("idempotency-key");
      if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
    }
    const upstream = await env.PUBLIC_JOB_BOARD_WORKER.fetch(new Request(`https://public-job-board.internal/__internal/job-board/${path}`, {
      method: body ? "POST" : "GET", headers, ...(body ? { body: JSON.stringify(body) } : {}),
    }));
    if (/^jobs\/[^/]+\/candidates\/[^/]+\/media\/\d+$/.test(path) && upstream.ok) {
      const headers = new Headers({ "content-type": upstream.headers.get("content-type") || "application/octet-stream", "cache-control": "no-store, private", "x-content-type-options": "nosniff", "cross-origin-resource-policy": "same-origin" });
      for (const name of ["accept-ranges", "content-range", "content-length", "content-disposition", "content-security-policy"]) {
        if (upstream.headers.has(name)) headers.set(name, upstream.headers.get(name));
      }
      return new Response(upstream.body, { status: upstream.status, headers });
    }
    const data = await upstream.json();
    if (!data || typeof data !== "object") throw new Error("invalid_response");
    if (!upstream.ok || data.ok !== true) return json(data, upstream.status >= 400 ? upstream.status : 502);
    if (!body) return json(data);
    if (path.endsWith("/screening")) {
      const [, jobId, , applicationRef] = path.split("/");
      if (data.job_id !== jobId || data.application_ref !== applicationRef ||
          data.owner_screening?.excluded !== body.excluded || !data.owner_screening.revision) throw new Error("invalid_response");
      return json(data);
    }
    if (path.endsWith("/owner-review")) {
      if (data.job_id !== path.split("/")[1] || data.owner_review?.kind !== body.kind || data.owner_review?.completion !== body.completion || !data.owner_review?.revision) throw new Error("invalid_response");
      return json(data);
    }
    if (path.endsWith("/entry-mode") || path.endsWith("/brief") || path.endsWith("/close")) {
      if (data.job?.id !== path.split("/")[1] || !data.job.public) throw new Error("invalid_response");
      if (path.endsWith("/entry-mode") && data.job.public.application_entry_mode !== body.application_entry_mode) throw new Error("invalid_response");
      if (path.endsWith("/close") && data.job.status !== "closed") throw new Error("invalid_response");
      return json(data);
    }
    if (!data.job?.id || !data.job?.broadcast_url) throw new Error("invalid_response");
    const broadcastUrl = data.job.broadcast_url;
    if (!/^https:\/\/(?:www\.)?mmdbkk\.com\/j\/[A-F0-9]{12}$/i.test(broadcastUrl)) throw new Error("invalid_response");
    return json({ ...data, job_id: data.job.id, broadcast_url: broadcastUrl,
      board_destination: `https://sigil.mmdbkk.com/public/api/jobs/${encodeURIComponent(data.job.id)}`,
      authority: { listing: "public-access-worker", model_identity: "admin-worker", booking: "owner_review", payment: "payments-worker" },
    });
  } catch {
    return json({ ok: false, error: "job_board_read_or_publish_unavailable", outcome: "uncertain" }, 503);
  }
}
export async function handleAdminBroadcastRead(request, env, actor) {
  const url = new URL(request.url);
  const suffix = url.pathname.slice(ADMIN_BROADCAST_READ_PREFIX.length);
  if (request.method === "POST") {
    if (suffix === "/channel-check") return runChannelCheck(request, env, actor);
    const match = OWNER_REVIEW_PATH.exec(url.pathname);
    const screening = SCREENING_PATH.exec(url.pathname);
    if (!match && !screening) return json({ok:false,error:"not_found"},404);
    if (!actorAllowed(actor)) return json({ok:false,error:"owner_admin_session_required"},401);
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) return json({ok:false,error:"origin_not_allowed"},403);
    const body = await request.json().catch(()=>null);
    if (screening) {
      if (!body || typeof body.excluded !== "boolean" || !(body.expected_revision === null || typeof body.expected_revision === "string" && /^[a-f0-9-]{36}$/.test(body.expected_revision)) ||
          Object.keys(body).some(k=>!["excluded","expected_revision"].includes(k))) return json({ok:false,error:"owner_screening_invalid"},400);
      return bridge(request,env,actor,`jobs/${screening[1]}/candidates/${screening[2]}/screening`,body);
    }
    if (!body || !["unknown","real","qa"].includes(body.kind) || !["unknown","in_progress","completed","cancelled"].includes(body.completion) || !(body.expected_revision === null || typeof body.expected_revision === "string" && /^[a-f0-9-]{36}$/.test(body.expected_revision)) || Object.keys(body).some(k=>!["kind","completion","expected_revision"].includes(k))) return json({ok:false,error:"owner_review_invalid"},400);
    return bridge(request,env,actor,`jobs/${match[1]}/owner-review`,body);
  }
  if (request.method !== "GET") return json({ok:false,error:"not_found"},404);
  if (suffix === "" || suffix === "/") return bridge(request, env, actor, `jobs${url.search}`);
  if (/^\/[A-Za-z0-9][A-Za-z0-9_-]{2,99}\/candidates$/.test(suffix) && url.searchParams.has("page")) {
    return bridge(request, env, actor, `jobs${suffix}${url.search}`);
  }
  if (/^\/[A-Za-z0-9][A-Za-z0-9_-]{2,99}\/candidates(?:\/[A-Za-z0-9][A-Za-z0-9_-]{2,99}\/media\/(?:[1-9]|10))?$/.test(suffix)) return bridge(request, env, actor, `jobs${suffix}`);
  if (suffix === "/status") return bridge(request, env, actor, `status${url.search}`);
  if (/^\/[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/.test(suffix)) return bridge(request, env, actor, `jobs${suffix}`);
  return json({ ok: false, error: "not_found" }, 404);
}
export async function handleAdminJobBoardPublish(request, env, actor) {
  if (!actorAllowed(actor)) return json({ ok: false, error: "owner_admin_session_required", outcome: "rejected" }, 401);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return json({ ok: false, error: "origin_not_allowed", outcome: "rejected" }, 403);
  const key = request.headers.get("idempotency-key");
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(key || "")) return json({ ok: false, error: "idempotency_key_required", outcome: "rejected" }, 400);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_json", outcome: "rejected" }, 400);
  let input;
  try { input = normalizePublishInput(body); }
  catch (error) { return json({ ok: false, error: clean(error?.message, 120) || "job_board_publish_invalid", outcome: "rejected" }, error?.status || 400); }
  return bridge(request, env, actor, "publish", input);
}

export async function handleAdminJobBoardEntryMode(request, env, actor) {
  if (!actorAllowed(actor)) return json({ ok: false, error: "owner_admin_session_required", outcome: "rejected" }, 401);
  const url = new URL(request.url);
  const match = ENTRY_MODE_PATH.exec(url.pathname);
  if (request.method !== "POST" || !match) return json({ ok: false, error: "not_found" }, 404);
  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) return json({ ok: false, error: "origin_not_allowed", outcome: "rejected" }, 403);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_json", outcome: "rejected" }, 400);
  if (!["my_model", "direct"].includes(body.application_entry_mode)) return json({ ok: false, error: "job_entry_mode_invalid", outcome: "rejected" }, 400);
  if (typeof body.expected_updated_at !== "string" || body.expected_updated_at.length > 40 || !Number.isFinite(Date.parse(body.expected_updated_at))) {
    return json({ ok: false, error: "job_updated_at_required", outcome: "rejected" }, 400);
  }
  // Only this narrow setting crosses the owner bridge; supplied job fields and
  // owner-scope headers can never alter the existing listing or identity.
  return bridge(request, env, actor, `jobs/${match[1]}/entry-mode`, {
    application_entry_mode: body.application_entry_mode,
    expected_updated_at: body.expected_updated_at,
  });
}


export async function handleAdminJobBoardBrief(request, env, actor) {
  if (!actorAllowed(actor)) return json({ok: false, error: "owner_admin_session_required", outcome: "rejected"}, 401);
  const url = new URL(request.url), match = BRIEF_EDIT_PATH.exec(url.pathname);
  if (request.method !== "POST" || !match) return json({ok: false, error: "not_found"}, 404);
  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) return json({ok: false, error: "origin_not_allowed"}, 403);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some(key => !["expected_updated_at", "reviewed_public_copy", "fields"].includes(key))) {
    return json({ok: false, error: "job_brief_payload_invalid"}, 400);
  }
  if (!body.fields || typeof body.fields !== "object" || Array.isArray(body.fields) ||
      Object.keys(body.fields).length === 0 || Object.keys(body.fields).length > 14 ||
      Object.values(body.fields).some(value => value !== null && !["string","number"].includes(typeof value))) {
    return json({ok: false, error: "job_brief_fields_required"}, 400);
  }
  if (body.reviewed_public_copy !== true) return json({ok: false, error: "job_brief_review_required"}, 400);
  if (typeof body.expected_updated_at !== "string" || body.expected_updated_at.length > 40 ||
      !Number.isFinite(Date.parse(body.expected_updated_at))) {
    return json({ok: false, error: "job_updated_at_required"}, 400);
  }
  return bridge(request, env, actor, `jobs/${match[1]}/brief`, {
    expected_updated_at: body.expected_updated_at,
    reviewed_public_copy: true,
    fields: body.fields,
  });
}

export async function handleAdminJobBoardClose(request, env, actor) {
  if (!actorAllowed(actor)) return json({ ok: false, error: "owner_admin_session_required", outcome: "rejected" }, 401);
  const url = new URL(request.url), jobBoardCloseMatch = JOB_BOARD_CLOSE_PATH.exec(url.pathname);
  if (request.method !== "POST" || !jobBoardCloseMatch) return json({ ok: false, error: "not_found" }, 404);
  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) return json({ ok: false, error: "origin_not_allowed", outcome: "rejected" }, 403);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => key !== "expected_updated_at")) {
    return json({ ok: false, error: "job_close_payload_invalid", outcome: "rejected" }, 400);
  }
  if (typeof body.expected_updated_at !== "string" || body.expected_updated_at.length > 40 || !Number.isFinite(Date.parse(body.expected_updated_at))) {
    return json({ ok: false, error: "job_updated_at_required", outcome: "rejected" }, 400);
  }
  // The exact route closes only this job; callers cannot supply another status
  // or change the listing, candidates, request, or Presentation.
  return bridge(request, env, actor, `jobs/${jobBoardCloseMatch[1]}/close`, { expected_updated_at: body.expected_updated_at });
}

export const JOB_BOARD_CONTACT_ALERT_PATH = "/__internal/job-board/direct-contact-alert";

// Narrow, service-only notification gateway: only a durable claimed callback
// may send a fixed, redacted alert through the existing canonical Telegram router.
export async function handleJobBoardContactAlert(request, env) {
  if (request.method !== "POST" || new URL(request.url).hostname !== "model-auth.internal" ||
      request.headers.get("x-mmd-service-caller") !== "public-access-worker") {
    return json({ ok: false, error: "service_auth_required" }, 403);
  }
  const body = await request.json().catch(() => null);
  const jobId = body?.job_id, contactRef = body?.contact_ref;
  if (typeof jobId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/.test(jobId) ||
      typeof contactRef !== "string" || !/^APP-CONTACT-[a-f0-9]{64}$/.test(contactRef)) {
    return json({ ok: false, delivery: "not_sent", error: "invalid_contact_ref" }, 400);
  }
  const token = String(env.AUTH_SERVICE_ADMIN_TO_TELEGRAM || "").trim();
  if (!token || typeof env.TELEGRAM_ROUTER?.fetch !== "function" || typeof env.PUBLIC_JOB_BOARD_WORKER?.fetch !== "function") {
    return json({ ok: false, delivery: "not_configured" }, 503);
  }
  const reference = { job_id: jobId, contact_ref: contactRef };
  try {
    const claim = await env.PUBLIC_JOB_BOARD_WORKER.fetch(new Request("https://public-job-board.internal/__internal/job-board/direct-contact-alert/claim", {
      method: "POST", headers: { "content-type": "application/json", "x-mmd-service-caller": "admin-worker" },
      body: JSON.stringify(reference), signal: AbortSignal.timeout(5000),
    }));
    const saved = await claim.json().catch(() => null);
    if (!claim.ok || saved?.ok !== true || saved.job_id !== jobId || saved.contact_ref !== contactRef) {
      return json({ ok: false, delivery: claim.status === 404 || claim.status === 403 ? "not_sent" : "unconfirmed" }, 409);
    }
    const reviewUrl = "https://mmdbkk.com/internal/admin/jobs/job-board?job_id=" + encodeURIComponent(jobId) + "#jb-review";
    const text = ["🔒 <b>JOB BOARD · ขอติดต่อส่วนตัว</b>", "มีข้อความใหม่รอพี่เปอร์ตรวจและติดต่อกลับ",
      "Job: <code>" + jobId + "</code>", "Ref: <code>" + contactRef + "</code>",
      "ข้อมูลผู้ติดต่ออยู่ในหลังบ้านเท่านั้น", '<a href="' + reviewUrl + '">เปิดดูคำขอใน Job Board</a>'].join("\n");
    const response = await env.TELEGRAM_ROUTER.fetch(new Request("https://telegram-worker.internal/telegram/internal/send", {
      method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + token },
      body: JSON.stringify({ flow: "public_model", text, parse_mode: "HTML", disable_web_page_preview: true,
        source: "admin-worker", intent: "job_board_direct_contact", idempotency_key: "job-board-contact:" + contactRef }),
      signal: AbortSignal.timeout(8000),
    }));
    const result = await response.json().catch(() => null);
    if (response.ok && result?.ok === true && result.telegram?.ok === true) return json({ ok: true, delivery: "sent" });
    return json({ ok: false, delivery: result?.telegram?.ok === false ? "not_sent" : "unconfirmed" }, 502);
  } catch {
    // Do not automatically re-send an ambiguous Telegram delivery.
    return json({ ok: false, delivery: "unconfirmed" }, 503);
  }
}
