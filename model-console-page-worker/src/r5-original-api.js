// Network boundary for the retained r5 components. The canonical Model APIs
// still own identity, permissions, job actions and money; no data is invented.
const PROFILE = "/v1/model/profile";
const CURRENT = "/v1/model/session/current";
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
const MODEL_ID = /^rec[A-Za-z0-9]+$/;
const NO_JOB = new Set(["session_not_found", "active_session_not_found"]);
const PROFILE_FIELDS = ["height_cm", "weight_kg", "languages", "skills_summary", "experience_summary", "available_now", "availability_status"];
const AUTH_MESSAGE = "ยังยืนยันบัญชีนายแบบไม่ได้ กรุณาเปิด MY MODEL Dashboard จาก LINE อีกครั้ง";
const UNAVAILABLE_MESSAGE = "ยังไม่ได้เชื่อมต่อกับระบบ MMD กรุณาเปิดหน้านี้จากแอป LINE ของ MMD";
const PROFILE_MESSAGE = "ยังโหลดข้อมูลเดิมไม่ได้ กรุณาลองอีกครั้ง";
const CONNECTION_MESSAGE = "เชื่อมต่อไม่ได้ กรุณาลองใหม่อีกครั้ง";

function apiError(status, message, backendUnavailable = false, code) {
  const error = new Error(message);
  error.status = status;
  error.unauthorized = status === 401 || status === 403;
  error.backendUnavailable = backendUnavailable;
  if (code) error.code = code;
  return error;
}

function errorCode(body) {
  return typeof body?.code === "string" ? body.code : typeof body?.error === "string" ? body.error : undefined;
}

function validProfile(data) {
  const model = data?.model;
  const numberOrNull = value => value === null || typeof value === "number" && Number.isFinite(value);
  return data?.ok === true && model && typeof model === "object" && !Array.isArray(model) &&
    typeof model.id === "string" && MODEL_ID.test(model.id) &&
    PROFILE_FIELDS.every(field => Object.prototype.hasOwnProperty.call(model, field)) &&
    numberOrNull(model.height_cm) && numberOrNull(model.weight_kg) &&
    Array.isArray(model.languages) && model.languages.every(value => value === "thai" || value === "english") &&
    typeof model.skills_summary === "string" && typeof model.experience_summary === "string" &&
    typeof model.available_now === "boolean" && typeof model.availability_status === "string";
}

// Keep the existing Fold bridge contract. Browser presentation cannot choose a
// lane or replace missing payout, action or state fields with defaults.
function validSession(session) {
  if (!session || typeof session !== "object" || Array.isArray(session) ||
      typeof session.session_id !== "string" || !SESSION_ID.test(session.session_id)) return false;
  if (session.model_work_lane !== "public_model" && session.model_work_lane !== "private_model") return false;
  if (session.payout_terms != null && (typeof session.payout_terms !== "object" ||
      Array.isArray(session.payout_terms) || session.payout_terms.money_lane !== session.model_work_lane)) return false;
  if (!Array.isArray(session.allowed_actions) || session.allowed_actions.some(action => typeof action !== "string")) return false;
  if (session.pay_model_thb != null && (typeof session.pay_model_thb !== "number" ||
      !Number.isFinite(session.pay_model_thb) || session.pay_model_thb < 0)) return false;
  return typeof (session.normalized_state || session.state) === "string" &&
    Boolean((session.normalized_state || session.state).trim());
}

export function createR5OriginalApi({ fetcher = globalThis.fetch, origin, getSessionId = () => null, onIdentityChange = () => {} } = {}) {
  const base = new URL(origin);
  if (!["https:", "http:"].includes(base.protocol) || base.username || base.password) {
    throw apiError(400, UNAVAILABLE_MESSAGE, true, "invalid_api_origin");
  }
  let modelId = null, profileReady = false, generation = 0, profileRead = 0;
  const pending = new Set();

  function clear() {
    modelId = null;
    profileReady = false;
    generation++;
    profileRead++;
    for (const controller of pending) {
      controller.abort(apiError(401, AUTH_MESSAGE, false, "model_identity_cleared"));
    }
  }

  async function request(path, init = {}) {
    if (typeof path !== "string" || !path.startsWith("/v1/model/") || /[\\#\u0000-\u0020]/.test(path)) {
      throw apiError(400, UNAVAILABLE_MESSAGE, true, "invalid_api_path");
    }
    const url = new URL(path, base.origin);
    if (url.origin !== base.origin || url.pathname !== path.split("?", 1)[0] || !url.pathname.startsWith("/v1/model/")) {
      throw apiError(400, UNAVAILABLE_MESSAGE, true, "invalid_api_path");
    }
    const method = String(init.method || "GET").toUpperCase();
    const isProfile = url.pathname === PROFILE && (method === "GET" || method === "PATCH");
    const isProfileRead = isProfile && method === "GET";
    // The original Wish endpoint shares this path but returns a Wish contract,
    // not a current-job contract, and must keep its existing backend behavior.
    const isCurrent = url.pathname === CURRENT && method === "GET" && url.searchParams.get("mode") !== "year6_wish";
    let selected = null;
    if (isCurrent) {
      try { selected = getSessionId(); } catch {
        throw apiError(400, UNAVAILABLE_MESSAGE, true, "invalid_session_id");
      }
      const supplied = url.searchParams.getAll("session_id");
      if (selected != null && (typeof selected !== "string" || !SESSION_ID.test(selected)) ||
          supplied.length > 1 || supplied.some(id => !SESSION_ID.test(id)) ||
          selected != null && supplied.length && supplied[0] !== selected) {
        throw apiError(400, UNAVAILABLE_MESSAGE, true, "invalid_session_id");
      }
      selected ??= supplied[0] ?? null;
      if (selected !== null) url.searchParams.set("session_id", selected);
    }
    if (isProfile && method === "PATCH" && !profileReady) {
      throw apiError(409, PROFILE_MESSAGE, true, "model_profile_read_required");
    }
    if (isProfileRead) {
      profileReady = false;
      profileRead++;
    }
    const requestGeneration = generation, readVersion = profileRead;
    const controller = new AbortController();
    pending.add(controller);
    let deadline, abortListener;
    const callerAbort = () => controller.abort(apiError(0, CONNECTION_MESSAGE, true, "request_aborted"));
    try {
      const stopped = new Promise((_, reject) => {
        abortListener = () => reject(controller.signal.reason);
        controller.signal.addEventListener("abort", abortListener, { once: true });
        if (init.signal?.aborted) callerAbort();
        else init.signal?.addEventListener("abort", callerAbort, { once: true });
        deadline = setTimeout(() => controller.abort(apiError(503, CONNECTION_MESSAGE, true, "model_api_timeout")), 15000);
      });
      const headers = new Headers(init.headers);
      if (!headers.has("Accept")) headers.set("Accept", "application/json");
      if (init.body && typeof init.body === "string" && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
      const received = (async () => {
        if (controller.signal.aborted) throw controller.signal.reason;
        const response = await fetcher(url.pathname + url.search, {
          ...init, method, headers, credentials: "include", cache: "no-store", redirect: "error", signal: controller.signal,
        });
        const text = await response.text();
        let body = null;
        if (text) {
          try { body = JSON.parse(text); } catch { /* Handled before a normalizer can see missing data. */ }
        }
        return { response, body, text };
      })();
      const { response, body, text } = await Promise.race([received, stopped]);
      if (requestGeneration !== generation || isProfile && readVersion !== profileRead) {
        throw apiError(401, AUTH_MESSAGE, false, "model_identity_cleared");
      }
      const data = (body && typeof body === "object" && "data" in body ? body.data : body) ?? null;
      const code = errorCode(body) || errorCode(data);
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          profileReady = false;
          throw apiError(response.status, AUTH_MESSAGE, false, code);
        }
        const html = (response.headers.get("content-type") || "").includes("text/html") || text.trimStart().startsWith("<");
        const unavailable = html || body === null && Boolean(text) ||
          String(body?.error || "").includes("Only HTML requests are supported here") ||
          isCurrent && response.status === 404 && !NO_JOB.has(code);
        // Original pc also recognizes session_not_found by code alone. A broken
        // HTML response must not accidentally satisfy that second empty branch.
        const status = isCurrent && response.status === 404 && unavailable && NO_JOB.has(code) ? 503 : response.status;
        throw apiError(status, unavailable ? UNAVAILABLE_MESSAGE : String(body?.message || body?.error || "ระบบขัดข้องชั่วคราว กรุณาลองใหม่"), unavailable, code);
      }
      if (body === null && text) throw apiError(response.status, UNAVAILABLE_MESSAGE, true, code);
      // The retained read normalizers default absent data to empty lists/zero.
      // A failed or pending read must remain an error, including for earnings.
      // Accepted write responses (notably LINE identity review) stay unchanged.
      if (method === "GET" && !isProfile && !isCurrent && (response.status === 202 ||
          body?.ok === false || data?.ok === false || !data || typeof data !== "object" || Array.isArray(data))) {
        throw apiError(response.status === 202 ? 202 : 503, UNAVAILABLE_MESSAGE, true, code || "model_api_unavailable");
      }
      if (isProfile) {
        const nextId = data?.model?.id;
        if (response.status === 200 && data?.ok === true && typeof nextId === "string" && MODEL_ID.test(nextId) && modelId && nextId !== modelId) {
          clear();
          onIdentityChange();
          throw apiError(401, AUTH_MESSAGE, false, "model_identity_changed");
        }
        if (response.status !== 200 || body?.ok === false || !validProfile(data)) {
          throw apiError(response.status === 200 ? 503 : response.status, PROFILE_MESSAGE, true, code || "model_profile_unavailable");
        }
        modelId = nextId;
        if (isProfileRead) profileReady = true;
      }
      if (isCurrent) {
        if (response.status !== 200 || body?.ok === false || data?.ok !== true || !validSession(data.session)) {
          throw apiError(response.status === 200 ? 409 : response.status, "กำลังตรวจสอบข้อมูลงาน", false, code || "current_session_review_required");
        }
        if (selected !== null && data.session.session_id !== selected) {
          throw apiError(409, "กำลังตรวจสอบข้อมูลงาน", false, "current_session_mismatch");
        }
      }
      return data;
    } catch (error) {
      if (isProfile && requestGeneration === generation && readVersion === profileRead) profileReady = false;
      if (typeof error?.status === "number") throw error;
      throw apiError(0, CONNECTION_MESSAGE, true, "model_api_unavailable");
    } finally {
      clearTimeout(deadline);
      init.signal?.removeEventListener("abort", callerAbort);
      if (abortListener) controller.signal.removeEventListener("abort", abortListener);
      pending.delete(controller);
    }
  }

  return { request, clear };
}
