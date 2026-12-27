import { resolveJobBoardEntryMode } from "../../shared/job-board-entry-mode.mjs";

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
  return method === "POST" && (path === ADMIN_BROADCAST_READ_PREFIX + "/candidate-notice" || path === ADMIN_BROADCAST_READ_PREFIX + "/channel-check" || OWNER_REVIEW_PATH.test(path) || SCREENING_PATH.test(path)) || method === "GET" && (path === ADMIN_BROADCAST_READ_PREFIX || path.startsWith(`${ADMIN_BROADCAST_READ_PREFIX}/`));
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
    if (suffix === "/candidate-notice") return candidateNotice(request,env,actor);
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


const channelReply = (state, status=200) => Response.json({ok:status===200,state}, {status,headers:{"cache-control":"no-store, private"}});

// One intentionally selected recipient per check, separate from customer decisions.
export async function runChannelCheck(request,env,actor) {
  if (!actor?.id || actor.role !== "owner" || request.method !== "POST" ||
      request.headers.get("origin") !== new URL(request.url).origin ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json") return channelReply("owner_required",403);
  const body=await request.json().catch(()=>null);
  if (!body || typeof body.model_record_id!=="string" || !/^rec[A-Za-z0-9]{14,24}$/.test(body.model_record_id) ||
      !["line","telegram"].includes(body.channel) || typeof body.name!=="string" || !body.name.trim() ||
      typeof body.operation_id!=="string" || !/^[a-f0-9-]{36}$/i.test(body.operation_id) ||
      Object.keys(body).some(k=>!["model_record_id","channel","operation_id","name"].includes(k))) return channelReply("invalid",400);
  const {model_record_id:id,channel,operation_id:operation}=body;
  if (!env.AIRTABLE_API_KEY || !env.JOB_BOARD_COMPCARDS?.put) return channelReply("unavailable",503);
  try {
    const base=env.AIRTABLE_BASE_ID||"appsV1ILPRfIjkaYg", table=env.AIRTABLE_TABLE_MODELS_ID||env.AIRTABLE_TABLE_MODELS||"Models";
    const r=await (env.AIRTABLE_FETCH||fetch)("https://api.airtable.com/v0/"+encodeURIComponent(base)+"/"+encodeURIComponent(table)+"/"+id,{
      headers:{authorization:"Bearer "+env.AIRTABLE_API_KEY},redirect:"error",signal:AbortSignal.timeout(6000)});
    if(!r.ok) return channelReply("lookup_failed",409);
    const record=await r.json(), f=record.fields||{};
    if(record.id!==id || clean(f.working_name)!==body.name.trim() || clean(f.status||f.Status).toLowerCase()!=="active")return channelReply("mismatch",409);
    const to=clean(f.telegram_user_id);
    if(channel==="telegram"){
      if (!/^[1-9][0-9]{4,19}$/.test(to) || clean(f.telegram_verification_status).toLowerCase()!=="verified" ||
          !Number.isFinite(Date.parse(f.telegram_verified_at)))return channelReply("contact_unverified",409);
      if (!env.TELEGRAM_ROUTER?.fetch || !env.AUTH_SERVICE_ADMIN_TO_TELEGRAM)return channelReply("unavailable",503);
    } else if(!/^U[0-9a-f]{32}$/i.test(clean(f[env.AT_MODELS__LINE_USER_ID||"line_user_id"])))return channelReply("contact_unverified",409);
    // An interrupted request may already have been accepted. Never implicitly resend.
    const key="job-board-channel-check/v1/"+id+"/"+channel+"/"+operation+".json";
    const store=env.JOB_BOARD_COMPCARDS;
    if(!await store.put(key,JSON.stringify({state:"attempted",at:new Date().toISOString()}),{onlyIf:{etagDoesNotMatch:"*"}}))return channelReply("already_attempted",409);
    let accepted;
    if(channel==="line"){
      const sent=await sendJobBoardLineTest(env,{model_record_id:id,operation_id:operation});
      accepted=sent.ok===true&&sent.status==="sent";
    }else{
      const response=await env.TELEGRAM_ROUTER.fetch(new Request("https://telegram-worker/telegram/internal/send",{
        method:"POST",headers:{"content-type":"application/json","x-internal-token":env.AUTH_SERVICE_ADMIN_TO_TELEGRAM},
        body:JSON.stringify({chat_id:to,text:"MMD · ทดสอบช่องทาง Telegram\nรบกวนตอบ «ได้รับ Telegram» เพื่อยืนยันครับ ข้อความนี้เป็นการทดสอบ ไม่มีการเสนองานหรือเปลี่ยนคิวครับ",disable_web_page_preview:true}),
        signal:AbortSignal.timeout(10000)}));
      const result=await response.json();
      accepted=response.ok&&result.ok===true&&result.telegram?.ok===true;
    }
    const state=accepted?"accepted":"unconfirmed";
    await store.put(key,JSON.stringify({state,at:new Date().toISOString()}));
    return channelReply(state,accepted?200:502);
  }catch{return channelReply("unconfirmed",503);}
}

// Owner action only. Events verifies the same binding independently and owns
// the fixed no-job message. Neither a LINE destination nor text is accepted.
export async function sendJobBoardLineTest(env, input) {
  return sendBoundLine(env,input,null);
}
async function sendBoundLine(env,input,invite) {
  const unavailable = {ok:false,status:'line_runtime_unavailable'};
  const unverified = {ok:false,status:'contact_unverified'};
  const model = input?.model_record_id, operation = input?.operation_id;
  if (typeof model !== 'string' || !/^rec[A-Za-z0-9]{14,24}$/.test(model) ||
      typeof operation !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(operation) ||
      Object.keys(input).length !== 2) return unverified;
  const auth = String(env.AUTH_SERVICE_ADMIN_TO_EVENTS || env.CONFIRM_KEY || '').trim();
  if (!env.EVENTS_WORKER?.fetch || !auth || !env.AIRTABLE_API_KEY) return unavailable;
  const base = env.AIRTABLE_BASE_ID || 'appsV1ILPRfIjkaYg';
  const table = env.AIRTABLE_TABLE_MODELS_ID || env.AIRTABLE_TABLE_MODELS || 'Models';
  let row;
  try {
    const res = await (env.AIRTABLE_FETCH || fetch)('https://api.airtable.com/v0/' + encodeURIComponent(base) +
      '/' + encodeURIComponent(table) + '/' + model, {
      headers:{authorization:'Bearer ' + env.AIRTABLE_API_KEY}, redirect:'error', signal:AbortSignal.timeout(6000),
    });
    if (!res.ok) return res.status === 404 ? unverified : unavailable;
    row = await res.json();
  } catch { return unavailable; }
  const to = row?.fields?.[env.AT_MODELS__LINE_USER_ID || 'line_user_id'];
  if (row?.id !== model || typeof to !== 'string' || !/^U[0-9a-f]{32}$/i.test(to.trim())) return unverified;
  const recipient = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(to.trim()))),
    byte => byte.toString(16).padStart(2,'0')).join('');
  try {
    const res = await env.EVENTS_WORKER.fetch(new Request('https://events-worker.internal/__internal/model/job-board/line', {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(16000),
      headers:{'content-type':'application/json','x-mmd-service-caller':'admin-worker','x-internal-token':auth},
      body:JSON.stringify({...(invite || {kind:'qa'}),model_record_id:model,operation_id:operation,recipient_hash:recipient}),
    }));
    const data = await res.json().catch(()=>null);
    if (res.ok && data?.ok === true && data.status === 'sent') return {ok:true,status:'sent'};
    if (data?.ok === false && /^(contact_unverified|line_runtime_unavailable|line_http_[45][0-9]{2})$/.test(data.status)) {
      return {ok:false,status:data.status};
    }
    if ([401,403,404].includes(res.status)) return unavailable;
  } catch { /* Transport may have completed. Reuse the operation ID on retry. */ }
  return {ok:false,status:'line_uncertain'};
}

async function candidateNotice(request,env,actor) {
  if (!actor?.id || actor.role!=="owner" || request.method!=="POST" || request.headers.get("origin")!==new URL(request.url).origin ||
      request.headers.get("content-type")?.split(";")[0]!=="application/json") return channelReply("owner_required",403);
  const input=await request.json().catch(()=>null);
  const {action,job_id,application_ref,operation_id,event_id,kind}=input||{};
  const invite=action==="invite_telegram";
  const keys=invite?["action","job_id","application_ref","operation_id"]:["action","job_id","application_ref","operation_id","event_id","kind"];
  if (!input || Object.keys(input).length!==keys.length || !keys.every(k=>typeof input[k]==="string") ||
      !/^JOB-\d{8}-[A-F0-9]{12}$/.test(job_id) || !/^APP-[A-Za-z0-9_-]{3,90}$/.test(application_ref) ||
      !/^[a-f0-9-]{36}$/.test(operation_id) || (!invite && (action!=="resend_final" || !/^[a-f0-9]{32}$/.test(event_id) ||
      !["selected","released"].includes(kind)))) return channelReply("invalid",400);
  const store=env.JOB_BOARD_COMPCARDS;
  if (!store?.put || !env.PUBLIC_JOB_BOARD_WORKER?.fetch) return channelReply("unavailable",503);
  try {
    const result=await env.PUBLIC_JOB_BOARD_WORKER.fetch(new Request("https://public-job-board.internal/__internal/job-board/curated-status-authority",{
      method:"POST",headers:{"content-type":"application/json","x-mmd-service-caller":"admin-worker"},
      body:JSON.stringify(input),signal:AbortSignal.timeout(12000)}));
    const data=await result.json();
    if(!result.ok || data.ok!==true || data.reference?.job_id!==job_id || data.reference?.application_ref!==application_ref ||
      data.kind!==(invite?action:kind) || (!invite && data.event_id!==event_id))return channelReply("refresh_required",409);
    let payload;
    if(invite){
      if(!/^rec[A-Za-z0-9]{14,24}$/.test(data.model_record_id||""))return channelReply("contact_unverified",409);
    }else{
      const to=data.telegram?.id;
      if(!/^[1-9][0-9]{4,19}$/.test(to||"") || !["telegram_bot_private_start","canonical_model_binding"].includes(data.telegram.verification))
        return channelReply("contact_unverified",409);
      if(data.telegram.verification==="canonical_model_binding"){
        if(!/^rec[A-Za-z0-9]{14,24}$/.test(data.model_record_id||"")||!env.AIRTABLE_API_KEY)return channelReply("contact_unverified",409);
        const base=env.AIRTABLE_BASE_ID||"appsV1ILPRfIjkaYg",table=env.AIRTABLE_TABLE_MODELS_ID||env.AIRTABLE_TABLE_MODELS||"Models";
        const r=await (env.AIRTABLE_FETCH||fetch)("https://api.airtable.com/v0/"+encodeURIComponent(base)+"/"+encodeURIComponent(table)+"/"+data.model_record_id,
          {headers:{authorization:"Bearer "+env.AIRTABLE_API_KEY},redirect:"error",signal:AbortSignal.timeout(6000)});
        const m=await r.json(),f=m.fields||{};
        if(!r.ok || m.id!==data.model_record_id || String(f.telegram_user_id)!==to || String(f.telegram_verification_status).toLowerCase()!=="verified" ||
          !Number.isFinite(Date.parse(f.telegram_verified_at)))return channelReply("contact_unverified",409);
      }
      const title=String(data.job?.title||job_id).replace(/[\r\n]/g," ").slice(0,160);
      const header="MMD · แจ้งผลอีกครั้ง · "+title+"\n";
      let text=header+"ลูกค้าเลือกโปรไฟล์ของคุณแล้วครับ กรุณารอ MMD ยืนยันรายละเอียดและคิวอีกครั้ง ยังไม่ใช่การยืนยันงาน";
      if(kind==="released"){
        const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(job_id+":"+application_ref));
        const transfer=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("").slice(0,32);
        const prefix="https://sigil.mmdbkk.com/public/api/jobs/curated/jbc_"+transfer+"#t=";
        if(!data.url?.startsWith(prefix)||!/^[\w.-]+$/.test(data.url.slice(prefix.length)))return channelReply("refresh_required",409);
        text=header+"รอบนี้ลูกค้าไม่ได้เลือกคุณ ไม่ต้องกันคิวสำหรับงานนี้แล้วครับ กดรับทราบได้ที่\n"+data.url;
      }
      if(!env.TELEGRAM_ROUTER?.fetch||!env.AUTH_SERVICE_ADMIN_TO_TELEGRAM)return channelReply("unavailable",503);
      payload={chat_id:to,text:text.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"),parse_mode:"HTML",disable_web_page_preview:true};
    }
    const key="job-board-notices/v1/"+job_id+"/"+application_ref+"/"+action+"/"+operation_id+".json";
    const audit={action,kind,event_id,at:new Date().toISOString()};
    if(!await store.put(key,JSON.stringify({...audit,state:"attempted"}),{onlyIf:{etagDoesNotMatch:"*"}}))return channelReply("already_attempted",409);
    let accepted=false;
    if(invite){
      const sent=await sendBoundLine(env,{model_record_id:data.model_record_id,operation_id},{kind:action,job_id,application_ref});
      accepted=sent.ok===true && sent.status==="sent";
    }else{
      const reply=await env.TELEGRAM_ROUTER.fetch(new Request("https://telegram-worker/telegram/internal/send",{
        method:"POST",headers:{"content-type":"application/json","x-internal-token":env.AUTH_SERVICE_ADMIN_TO_TELEGRAM},
        body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)}));
      const sent=await reply.json();
      accepted=reply.ok && sent.ok===true && sent.telegram?.ok===true;
    }
    const state=accepted?"accepted":"unconfirmed";
    await store.put(key,JSON.stringify({...audit,state}));
    return channelReply(state,accepted?200:502);
  } catch {return channelReply("unconfirmed",503);}
}
