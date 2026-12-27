const ROOT = "public-job-board/v2";
const CONTACT_SCHEMA = "mmd_job_board_telegram_contact_v1";
const CHALLENGE_SCHEMA = "mmd_job_board_telegram_challenge_v1";
const SESSION_SCHEMA = "mmd_job_board_telegram_session_v1";
const TTL_MS = 15 * 60 * 1000;
const REF = /^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/;
const HASH = /^[a-f0-9]{64}$/;
const START = /^jbt_[A-Za-z0-9_-]{43}$/;
const TELEGRAM_ID = /^[1-9][0-9]{4,19}$/;
const encoder = new TextEncoder();

function fail(code, status = 400) { throw Object.assign(new Error(code), { status }); }
function json(value, status = 200) { return Response.json(value, { status, headers: { "cache-control": "no-store, private", "x-robots-tag": "noindex, nofollow" } }); }
function username(value) { const name = String(value || "").replace(/^@/, ""); return /^[A-Za-z0-9_]{3,64}$/.test(name) ? name : ""; }
function bucket(env) { if (!env.PUBLIC_ACCESS_EVIDENCE?.get || !env.PUBLIC_ACCESS_EVIDENCE?.put) fail("telegram_contact_store_unavailable", 503); return env.PUBLIC_ACCESS_EVIDENCE; }
async function digest(value) { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)))].map(x => x.toString(16).padStart(2, "0")).join(""); }
async function read(env, key) {
  const object = await bucket(env).get(key);
  if (!object) return null;
  let data; try { data = JSON.parse(await object.text()); } catch { fail("telegram_contact_record_invalid", 503); }
  return { data, etag: object.etag };
}
async function put(env, key, data, prior) {
  if (prior && (typeof prior.etag !== "string" || !prior.etag)) fail("telegram_contact_store_unavailable", 503);
  const result = await bucket(env).put(key, JSON.stringify(data), {
    onlyIf: prior ? { etagMatches: prior.etag } : { etagDoesNotMatch: "*" },
    httpMetadata: { contentType: "application/json" }, customMetadata: { schema: data.schema },
  });
  if (result === null) return false;
  if (!result) fail("telegram_contact_store_unavailable", 503);
  return true;
}
const applicationKey = (job, application) => `${ROOT}/applications/${job}/${application}.json`;
const contactKey = (job, application) => `${ROOT}/telegram-contacts/${job}/${application}.json`;
const sessionKey = ({ jobId, applicationRef, actorHash }) => `${ROOT}/telegram-contact-sessions/${jobId}/${applicationRef}/${actorHash}.json`;
const challengeKey = hash => `${ROOT}/telegram-contact-challenges/${hash}.json`;

async function ownedApplication(env, context) {
  const { jobId, applicationRef, anonymousId } = context || {};
  if (!REF.test(jobId || "") || !REF.test(applicationRef || "")) fail("telegram_application_required");
  if (typeof anonymousId !== "string" || !anonymousId || anonymousId.length > 160) fail("anonymous_session_required", 401);
  const actorHash = await digest(`${jobId}:${anonymousId}`);
  const application = await ownedByHash(env, { jobId, applicationRef, actorHash });
  const modelRecordId = /^rec[A-Za-z0-9]{14,24}$/.test(context.modelRecordId || "") &&
    ["VERIFIED_LINE_MODEL", "APPROVED_LINKED_MODEL"].includes(application.identity?.identity_class) &&
    application.identity?.verified_model_record_id === context.modelRecordId ? context.modelRecordId : "";
  return { jobId, applicationRef, actorHash, modelRecordId, application };
}
async function ownedByHash(env, { jobId, applicationRef, actorHash }) {
  if (!REF.test(jobId || "") || !REF.test(applicationRef || "") || !HASH.test(actorHash || "")) fail("telegram_application_owner_mismatch", 403);
  const dedupe = (await read(env, `${ROOT}/dedupe/${jobId}/${actorHash}.json`))?.data;
  if (dedupe?.application_ref !== applicationRef) fail("telegram_application_owner_mismatch", 403);
  const application = (await read(env, applicationKey(jobId, applicationRef)))?.data;
  if (application?.schema !== "mmd_public_job_board_v2.application" || application.job_id !== jobId || application.application_ref !== applicationRef ||
      application.application_kind === "direct_contact" || application.form_version !== "job-interest-short-v1") fail("telegram_application_not_supported", 409);
  if (application.submission_status !== "submitted") fail("telegram_application_not_submitted", 409);
  return application;
}
function validContact(value, jobId, applicationRef) {
  return value?.schema === CONTACT_SCHEMA && value.verified === true && value.job_id === jobId && value.application_ref === applicationRef &&
    HASH.test(value.actor_hash || "") && TELEGRAM_ID.test(value.telegram_user_id || "") && Number.isFinite(Date.parse(value.verified_at)) &&
    ["telegram_bot_private_start", "canonical_model_binding"].includes(value.verification) && value.notification_scope === "job_result";
}
async function contact(env, scope) {
  const saved = (await read(env, contactKey(scope.jobId, scope.applicationRef)))?.data;
  if (!saved) return null;
  if (!validContact(saved, scope.jobId, scope.applicationRef) || saved.actor_hash !== scope.actorHash) fail("telegram_contact_conflict", 409);
  return saved;
}
function status(contactValue, state = "not_connected", expiresAt = null) {
  return { ok: true, state: contactValue ? "verified" : state, telegram_verified: Boolean(contactValue),
    telegram_username: contactValue ? username(contactValue.telegram_username) || null : null, expires_at: expiresAt };
}
async function startToken(env, nonce) {
  const secret = String(env.PUBLIC_JOB_BOARD_SIGNING_SECRET || "").trim().slice(0, 500);
  if (secret.length < 32) fail("public_job_board_signing_unavailable", 503);
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`mmd-job-board-telegram-v1:${nonce}`)));
  return "jbt_" + btoa(String.fromCharCode(...signature)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function matchesSession(value, scope) {
  return value?.schema === SESSION_SCHEMA && value.job_id === scope.jobId && value.application_ref === scope.applicationRef &&
    value.actor_hash === scope.actorHash && HASH.test(value.token_hash || "") && /^[a-f0-9]{32}$/.test(value.nonce || "") &&
    Number.isFinite(Date.parse(value.created_at)) && Number.isFinite(Date.parse(value.expires_at));
}
async function pendingLink(env, scope, pending) {
  if (!matchesSession(pending, scope)) fail("telegram_contact_record_invalid", 503);
  const token = await startToken(env, pending.nonce);
  if (await digest(token) !== pending.token_hash) fail("telegram_verification_unavailable", 503);
  const bot = String(env.TELEGRAM_BOT_USERNAME || "mmdprivebot").replace(/^@/, "");
  if (!/^[A-Za-z0-9_]{5,64}$/.test(bot)) fail("telegram_verification_unavailable", 503);
  return { ...status(null, "connect_required", pending.expires_at), connect_url: `https://t.me/${bot}?start=${token}` };
}
async function readCanonicalModelContact(env, scope) {
  if (!scope.modelRecordId || !env.MODEL_AUTH?.fetch) return null;
  const response = await env.MODEL_AUTH.fetch(new Request("https://admin-worker.internal/__internal/telegram-identity-bind", {
    method: "POST", headers: { "content-type": "application/json", "x-mmd-service-binding": "public-access-worker" },
    body: JSON.stringify({ operation: "job_board_model_contact", model_record_id: scope.modelRecordId }), signal: AbortSignal.timeout(8000),
  }));
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.ok !== true) fail("telegram_model_contact_unavailable", 503);
  if (data.telegram_verified !== true) return null;
  if (!TELEGRAM_ID.test(data.telegram_user_id || "") || !Number.isFinite(Date.parse(data.verified_at))) fail("telegram_model_contact_unavailable", 503);
  return { telegram_user_id: data.telegram_user_id, telegram_username: username(data.telegram_username), verified_at: data.verified_at,
    verification: "canonical_model_binding", canonical_model_record_id: scope.modelRecordId };
}
async function requireBotReady(env) {
  if (!env.MODEL_AUTH?.fetch) fail("telegram_verification_unavailable", 503);
  try {
    const response = await env.MODEL_AUTH.fetch(new Request("https://admin-worker.internal/__internal/telegram-identity-bind", {
      method: "POST", headers: { "content-type": "application/json", "x-mmd-service-binding": "public-access-worker" },
      body: JSON.stringify({ operation: "job_board_telegram_ready" }), signal: AbortSignal.timeout(7000),
    }));
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.ok !== true || result.ready !== true || result.schema !== CONTACT_SCHEMA) fail("telegram_verification_unavailable", 503);
  } catch { fail("telegram_verification_unavailable", 503); }
}
async function saveContact(env, scope, proof) {
  const record = { schema: CONTACT_SCHEMA, verified: true, notification_scope: "job_result", job_id: scope.jobId,
    application_ref: scope.applicationRef, actor_hash: scope.actorHash, ...proof };
  const created = await put(env, contactKey(scope.jobId, scope.applicationRef), record, null);
  if (created) return { record, created: true };
  const winner = await contact(env, scope);
  if (!winner || winner.telegram_user_id !== record.telegram_user_id) fail("telegram_contact_already_verified", 409);
  return { record: winner, created: false };
}

// Caller must first validate the signed anonymous cookie, job/viewer access and
// Private reveal; POST must also pass the existing origin guard. Context never
// comes from browser identity fields. Ownership is independently rechecked here.
export async function handleJobBoardTelegramContact(request, env, context) {
  const path = new URL(request.url).pathname;
  const start = request.method === "POST" && path.endsWith("/telegram/start");
  const check = request.method === "GET" && path.endsWith("/telegram/status");
  if (!start && !check) return json({ ok: false, error: "method_not_allowed" }, 405);
  const scope = await ownedApplication(env, context);
  const saved = await contact(env, scope);
  if (saved) return json({ ...status(saved), connect_url: null });
  const prior = await read(env, sessionKey(scope));
  if (prior && !matchesSession(prior.data, scope)) fail("telegram_contact_record_invalid", 503);
  if (check) return json(status(null, prior ? Date.parse(prior.data.expires_at) > Date.now() ? "pending" : "expired" : "not_connected", prior?.data.expires_at || null));
  const canonical = await readCanonicalModelContact(env, scope);
  if (canonical) return json({ ...status((await saveContact(env, scope, canonical)).record), connect_url: null });
  // Do not expose a bot start parameter until both downstream deployments know
  // this flow; an older Telegram router treats unknown starts as a HYPE entry.
  await requireBotReady(env);
  if (prior && Date.parse(prior.data.expires_at) > Date.now()) return json(await pendingLink(env, scope, prior.data));
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, "0")).join("");
  const token = await startToken(env, nonce), tokenHash = await digest(token), now = new Date();
  const data = { schema: SESSION_SCHEMA, job_id: scope.jobId, application_ref: scope.applicationRef, actor_hash: scope.actorHash,
    nonce, token_hash: tokenHash, created_at: now.toISOString(), expires_at: new Date(now.getTime() + TTL_MS).toISOString() };
  if (!await put(env, challengeKey(tokenHash), { ...data, schema: CHALLENGE_SCHEMA }, null)) fail("telegram_verification_conflict", 409);
  if (!await put(env, sessionKey(scope), data, prior)) {
    const winner = await read(env, sessionKey(scope));
    if (!winner || Date.parse(winner.data.expires_at) <= Date.now()) fail("telegram_verification_conflict", 409);
    return json(await pendingLink(env, scope, winner.data));
  }
  return json(await pendingLink(env, scope, data));
}

// This callback is reached only over the existing Telegram -> Admin -> Public
// service bindings. It never changes a Model record or application identity.
export async function handleJobBoardTelegramConsume(request, env) {
  const url = new URL(request.url);
  if (request.method !== "POST" || url.hostname !== "public-job-board.internal" || url.pathname !== "/__internal/job-board/telegram/consume" ||
      request.headers.get("x-mmd-service-caller") !== "admin-worker") return json({ ok: false, error: "service_auth_required" }, 403);
  const input = await request.json().catch(() => null);
  if (!input || !START.test(input.start_arg || "") || !TELEGRAM_ID.test(input.telegram_user_id || "") ||
      input.chat_type !== "private" || input.is_bot !== false || input.telegram_chat_id !== input.telegram_user_id) fail("telegram_contact_proof_invalid");
  const hash = await digest(input.start_arg), record = (await read(env, challengeKey(hash)))?.data;
  if (record?.schema !== CHALLENGE_SCHEMA || record.token_hash !== hash) fail("telegram_verification_not_found", 404);
  const scope = { jobId: record.job_id, applicationRef: record.application_ref, actorHash: record.actor_hash };
  if (!Number.isFinite(Date.parse(record.expires_at)) || Date.parse(record.expires_at) <= Date.now()) fail("telegram_verification_expired", 410);
  await ownedByHash(env, scope);
  const pending = (await read(env, sessionKey(scope)))?.data;
  if (!matchesSession(pending, scope) || pending.token_hash !== hash) fail("telegram_verification_superseded", 409);
  const result = await saveContact(env, scope, { telegram_user_id: input.telegram_user_id, telegram_username: username(input.telegram_username),
    verified_at: new Date().toISOString(), verification: "telegram_bot_private_start", challenge_hash: hash });
  return json({ ok: true, state: result.created ? "verified" : "already_verified", telegram_verified: true, newly_verified: result.created,
    ...(result.created ? { job_id: scope.jobId, application_ref: scope.applicationRef } : {}) });
}

export async function syncJobBoardTelegramContact(env, context) {
  if (!context?.applicationRef) return { ok: true, telegram_verified: false, application_refs: [] };
  const scope = await ownedApplication(env, context), saved = await contact(env, scope);
  return { ok: true, telegram_verified: Boolean(saved), application_refs: saved ? [scope.applicationRef] : [] };
}

// Owner/backend projection only; never include this object in public job data.
export async function withJobBoardTelegramContact(env, application) {
  if (!REF.test(application?.job_id || "") || !REF.test(application?.application_ref || "")) return application;
  // This optional display must not make legacy applicant reads depend on a
  // writable Telegram store. Missing or unreadable proof adds no verified label;
  // the start/status/consume paths above keep their strict ownership checks.
  const store = env?.PUBLIC_ACCESS_EVIDENCE;
  if (typeof store?.get !== "function") return application;
  let saved;
  try {
    const object = await store.get(contactKey(application.job_id, application.application_ref));
    saved = object ? JSON.parse(await object.text()) : null;
  } catch { return application; }
  if (!validContact(saved, application.job_id, application.application_ref)) {
    if (saved || application.form_version !== "job-interest-short-v1" || application.submission_status !== "submitted" ||
        typeof store.list !== "function") return application;
    // Older attempts are keyed by actor hash. Only expose a scoped status, never the private challenge.
    try {
      const prefix = ROOT + "/telegram-contact-sessions/" + application.job_id + "/" + application.application_ref + "/";
      const page = await store.list({prefix, limit: 2});
      if (page.truncated || page.objects?.length !== 1) return application;
      const key = page.objects[0].key;
      const actorHash = key.slice(prefix.length, -5);
      const scope = { jobId: application.job_id, applicationRef: application.application_ref, actorHash };
      if (!HASH.test(actorHash) || key !== sessionKey(scope)) return application;
      const session = JSON.parse(await (await store.get(key)).text());
      if (!matchesSession(session, scope)) return application;
      return { ...application, notification_contact: { ...application.notification_contact, telegram: {
        verified: false, state: Date.parse(session.expires_at) > Date.now() ? "pending" : "expired",
        started_at: session.created_at, expires_at: session.expires_at,
      } } };
    } catch { return application; }
  }
  return { ...application, notification_contact: { ...application.notification_contact, telegram: {
    verified: true, telegram_user_id: saved.telegram_user_id, telegram_username: username(saved.telegram_username) || null,
    verified_at: saved.verified_at, verification: saved.verification,
  } } };
}
