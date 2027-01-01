import { testJob, testPath, testEndpoint } from "./test-job.js";
import { tartReviewAssetResponse } from './tart-review-asset.js';
import { MODEL_HISTORY_JS, MODEL_HISTORY_CSS } from "./model-history-presentation.js";
import { modelOnboardingPhaseAHtml } from "./model-onboarding-phase-a-page.js";
import { MODEL_LINE_BRIEFS_JS, MODEL_LINE_BRIEFS_CSS } from "./model-line-briefs.js";
import { MODEL_MEDIA_UPLOAD_JS, MODEL_MEDIA_UPLOAD_CSS } from "./model-media-upload-presentation.js";
import { modelLiffDigitalBootstrapHtml } from "./model-liff-digital-shell.js";
import { modelDigitalDashboardHtml } from "./model-digital-dashboard.js";
import { modelDocsVerificationResponse } from "./model-docs-verification-entry.js";
import { attachModelAccountRecovery, modelAccountResetResponse } from "./model-account-recovery.js";
import { attachModelProfileReadiness } from "./model-profile-readiness.js";

const WORKER_NAME = "model-dashboard-presentation-worker";
const UI_PREFIX = "/sigil/model/dashboard";
const WISH_PATH = "/sigil/model/wish";
const ASSET_PREFIX = "/sigil/model/dashboard-assets/";
const ROOT_RUNTIME_PREFIXES = ["/_build/", "/_serverFn/", "/assets/"];
const PRESENTATION_ORIGIN = "https://mmdmodel.lovable.app";
const WISH_PRESENTATION_ORIGIN = "https://mmdprive.webflow.io";
const UI_SOURCE = "lovable-presentation-proxy";
const APP_MARKER = "lovable-model-dashboard";
const DIGITAL_UI_SOURCE = "worker-rendered-liff-digital";
const DIGITAL_APP_MARKER = "mmd-app-digital-v3";
const APP_ROUTE_SUFFIXES = ["profile", "availability", "photos", "support"];
const MODEL_SESSION_COOKIE = "mmd_model_session_v1";
const LIFF_PRIMARY_BOOTSTRAP_COOKIE = "mmd_liff_boot";
const MODEL_SELECTED_JOB_INTENT_COOKIE = "mmd_model_selected_job";
const MODEL_SELECTED_JOB_SESSION_COOKIE = "mmd_model_selected_job_session";
const MODEL_SELECTED_JOB_INTENT_TTL_SECONDS = 180;
const LIFF_SDK_URL = "https://static.line-scdn.net/liff/edge/2/sdk.js";
const MODEL_LIFF_IDS = Object.freeze({
  developing: "2010864852-MuzunIKU",
  review: "2010864853-7SqCQVxy",
  published: "2010864854-N34SgCqq",
});
const MODEL_LIFF_ID = MODEL_LIFF_IDS.published;
const MODEL_LIFF_URL = `https://miniapp.line.me/${MODEL_LIFF_ID}`;
const PARTNER_LINE_LOGIN_URL = "https://mmdbkk.com/sigil/model/dashboard/partner-login";

// Shared LIFF endpoint: select Partner presentation only, never Partner authority.
export function isPartnerLinePrimaryRequest(request) {
  const url = new URL(request.url);
  if (!["GET", "HEAD"].includes(request.method) || url.origin !== "https://mmdbkk.com" || url.pathname !== UI_PREFIX) return false;
  const states = [...url.searchParams.getAll("liff.state"), ...url.searchParams.getAll("liff_state")];
  return states.length === 1 && states[0].split(/[?#]/, 1)[0] === "/partner-login";
}

export function partnerLinePrimaryResponse(request) {
  // Let the SDK consume the primary callback before changing the URL. No Model
  // exchange, identity inference, token logging or auth-cookie mutation here.
  const html = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow"><title>SĪGIL Partner · LINE</title></head><body><p id="state" role="status">กำลังรับกลับจาก LINE</p><a href="${PARTNER_LINE_LOGIN_URL}">กลับหน้าเข้าสู่ระบบ</a><script src="${LIFF_SDK_URL}"></script><script>
Promise.resolve().then(()=>liff.init({liffId:'${MODEL_LIFF_ID}'})).then(()=>location.replace('${PARTNER_LINE_LOGIN_URL}')).catch(()=>{document.getElementById('state').textContent='รับกลับจาก LINE ไม่สำเร็จ กรุณากลับหน้าเข้าสู่ระบบ';});
</script></body></html>`;
  return new Response(request.method === "HEAD" ? null : html, {headers:{"Content-Type":"text/html; charset=utf-8", "Cache-Control":"no-store", "Referrer-Policy":"no-referrer", "X-Content-Type-Options":"nosniff", "X-Frame-Options":"DENY", "x-mmd-worker":WORKER_NAME, "x-mmd-model-entry":"partner-liff-primary"}});
}
const WISH_STATUS_JS_PATH = `${ASSET_PREFIX}wish-status-v1.js`;
const WISH_STATUS_CSS_PATH = `${ASSET_PREFIX}wish-status-v1.css`;
const TELEGRAM_CONNECT_JS_PATH = `${ASSET_PREFIX}telegram-connect-v1.js`;
const TELEGRAM_CONNECT_CSS_PATH = `${ASSET_PREFIX}telegram-connect-v1.css`;
const MODEL_HISTORY_JS_PATH = `${ASSET_PREFIX}model-history-v1.js`;
const MODEL_HISTORY_CSS_PATH = `${ASSET_PREFIX}model-history-v1.css`;
const MODEL_LINE_BRIEFS_JS_PATH = `${ASSET_PREFIX}model-line-briefs-v1.js`;
const MODEL_LINE_BRIEFS_CSS_PATH = `${ASSET_PREFIX}model-line-briefs-v1.css`;
const MODEL_MEDIA_UPLOAD_JS_PATH = `${ASSET_PREFIX}model-media-upload-v1.js`;
const MODEL_MEDIA_UPLOAD_CSS_PATH = `${ASSET_PREFIX}model-media-upload-v1.css`;
const MODEL_PWA_MANIFEST_PATH = `${UI_PREFIX}/manifest.webmanifest`;
const MODEL_PWA_ICON_URL = "https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6aa586601bf3d46fb15c5699_05-tiny-mark-512px.webp";

export function modelPwaManifest() {
  return {
    id: UI_PREFIX,
    name: "MY MODEL",
    short_name: "MY MODEL",
    description: "MMD Privé onboarding, dashboard, Wish and model-side services",
    lang: "th",
    start_url: `${UI_PREFIX}?launch=pwa`,
    scope: UI_PREFIX,
    display: "standalone",
    background_color: "#090909",
    theme_color: "#090909",
    icons: [
      {
        src: MODEL_PWA_ICON_URL,
        sizes: "512x512",
        type: "image/webp",
        purpose: "any",
      },
    ],
  };
}

function miniAppPermanentLink(liffId, params = new URLSearchParams()) {
  const base = `https://miniapp.line.me/${liffId}`;
  const query = params.toString();
  return query ? `${base}/?${query}` : base;
}

const WISH_STATUS_JS = `(() => {
  "use strict";
  const ID = "mmd-wish-pending-v1";
  const ENDPOINT = "/v1/model/session/current?mode=year6_direct_wish";
  if (document.getElementById(ID)) return;

  function renderPending() {
    if (document.getElementById(ID)) return;
    const node = document.createElement("aside");
    node.id = ID;
    node.className = "mmd-wish-pending-v1";
    node.setAttribute("role", "status");
    node.setAttribute("aria-live", "polite");
    node.innerHTML = '<span class="mmd-wish-pending-v1__dot" aria-hidden="true"></span>' +
      '<div class="mmd-wish-pending-v1__copy"><small>MODEL WISH</small><strong>รอยืนยัน</strong>' +
      '<span>MMD ได้รับคำอวยพรแล้ว · พี่เปอร์กำลังตรวจให้ครับ สถานะนี้ไม่กระทบการเข้า Dashboard หรือการรับงาน</span></div>' +
      '<a class="mmd-wish-pending-v1__link" href="/sigil/model/wish">ดูคำอวยพร</a>';
    document.body.prepend(node);
  }

  fetch(ENDPOINT, {
    method: "GET",
    credentials: "include",
    cache: "no-store",
    headers: { accept: "application/json" },
  }).then((response) => response.ok ? response.json() : null)
    .then((payload) => {
      if (payload && payload.ok === true && payload.submitted === true && payload.state === "manual_review") {
        renderPending();
      }
    }).catch(() => {});
})();`;

const WISH_STATUS_CSS = `
#mmd-wish-pending-v1.mmd-wish-pending-v1{
  position:relative;z-index:2147480000;width:min(calc(100% - 24px),1180px);margin:12px auto 0;
  display:grid;grid-template-columns:auto minmax(0,1fr);gap:11px;align-items:center;
  padding:13px 14px;border:1px solid rgba(232,196,119,.44);border-radius:18px;
  background:linear-gradient(180deg,rgba(61,49,19,.96),rgba(35,29,14,.96));
  box-shadow:0 14px 42px rgba(0,0,0,.24);color:#fff8ec;
  font-family:"IBM Plex Sans Thai","Noto Sans Thai",system-ui,sans-serif;
}
#mmd-wish-pending-v1 .mmd-wish-pending-v1__dot{
  width:10px;height:10px;border-radius:50%;background:#f1c75b;
  box-shadow:0 0 0 5px rgba(241,199,91,.12);
}
#mmd-wish-pending-v1 .mmd-wish-pending-v1__copy{min-width:0;display:grid;gap:2px}
#mmd-wish-pending-v1 .mmd-wish-pending-v1__copy small{
  color:#f6d783;font-size:9px;line-height:1.2;font-weight:800;letter-spacing:.14em;
}
#mmd-wish-pending-v1 .mmd-wish-pending-v1__copy strong{
  color:#ffe29a;font-size:15px;line-height:1.35;font-weight:800;
}
#mmd-wish-pending-v1 .mmd-wish-pending-v1__copy span{
  color:rgba(255,248,236,.78);font-size:11.5px;line-height:1.5;
}
#mmd-wish-pending-v1 .mmd-wish-pending-v1__link{
  grid-column:2;justify-self:start;color:#ffe29a;text-decoration:none;font-size:11px;font-weight:700;
  border-bottom:1px solid rgba(255,226,154,.45);
}
@media(min-width:640px){
  #mmd-wish-pending-v1.mmd-wish-pending-v1{grid-template-columns:auto minmax(0,1fr) auto;padding:14px 16px}
  #mmd-wish-pending-v1 .mmd-wish-pending-v1__link{grid-column:3;grid-row:1;justify-self:end;align-self:center}
}
`;

const TELEGRAM_CONNECT_JS = `(() => {
  "use strict";
  const ID = "mmd-model-telegram-connect-v1";
  const PROFILE = "/v1/model/profile";
  const BIND = "/v1/model/telegram/bind";
  if (document.getElementById(ID)) return;

  let busy = false;

  function profileModel(payload) {
    return payload?.model || payload?.profile || payload || {};
  }

  function safeConnectUrl(value) {
    try {
      const url = new URL(String(value || ""));
      return url.protocol === "https:" && url.hostname === "t.me" ? url.toString() : "";
    } catch (_) {
      return "";
    }
  }

  function ensureCard() {
    let node = document.getElementById(ID);
    if (node) return node;
    node = document.createElement("aside");
    node.id = ID;
    node.className = "mmd-model-telegram-connect-v1 is-loading";
    node.setAttribute("role", "status");
    node.setAttribute("aria-live", "polite");
    node.innerHTML =
      '<span class="mmd-model-telegram-connect-v1__icon" aria-hidden="true">↗</span>' +
      '<div class="mmd-model-telegram-connect-v1__copy">' +
        '<small>JOB NOTIFICATIONS</small>' +
        '<strong data-mmd-tg-title>กำลังตรวจ Telegram…</strong>' +
        '<span data-mmd-tg-copy>LINE ยังเป็นบัญชีหลักของ MY MODEL</span>' +
      '</div>' +
      '<div class="mmd-model-telegram-connect-v1__actions">' +
        '<button type="button" data-mmd-tg-connect hidden>เชื่อม Telegram</button>' +
        '<button type="button" data-mmd-tg-refresh hidden>ตรวจสถานะ</button>' +
      '</div>';
    document.body.prepend(node);

    node.querySelector("[data-mmd-tg-connect]")?.addEventListener("click", connect);
    node.querySelector("[data-mmd-tg-refresh]")?.addEventListener("click", load);
    return node;
  }

  function render(model) {
    const node = ensureCard();
    const title = node.querySelector("[data-mmd-tg-title]");
    const copy = node.querySelector("[data-mmd-tg-copy]");
    const connectButton = node.querySelector("[data-mmd-tg-connect]");
    const refreshButton = node.querySelector("[data-mmd-tg-refresh]");
    const connected = model?.telegram_connected === true || String(model?.telegram_verification_status || "").toLowerCase() === "verified";
    const username = String(model?.telegram_username || "").replace(/^@/, "").trim();

    node.classList.remove("is-loading", "is-connected", "is-needed", "is-error");
    if (connected) {
      node.classList.add("is-connected");
      if (title) title.textContent = username ? "Telegram Connected · @" + username : "Telegram Connected";
      if (copy) copy.textContent = "พร้อมรับลิงก์ยืนยันงานและข้อความสำคัญจาก MMD โดยตรง";
      if (connectButton) connectButton.hidden = true;
      if (refreshButton) refreshButton.hidden = true;
      return;
    }

    node.classList.add("is-needed");
    if (title) title.textContent = "เชื่อม Telegram สำหรับแจ้งงาน";
    if (copy) copy.textContent = "ใช้รับลิงก์ยืนยันงานและข้อความสำคัญจาก MMD · LINE ยังเป็นบัญชีหลัก และการเข้า Dashboard ยังใช้ได้ตามปกติ";
    if (connectButton) connectButton.hidden = false;
    if (refreshButton) refreshButton.hidden = false;
  }

  function renderError(message) {
    const node = ensureCard();
    node.classList.remove("is-loading", "is-connected", "is-needed");
    node.classList.add("is-error");
    const title = node.querySelector("[data-mmd-tg-title]");
    const copy = node.querySelector("[data-mmd-tg-copy]");
    const connectButton = node.querySelector("[data-mmd-tg-connect]");
    const refreshButton = node.querySelector("[data-mmd-tg-refresh]");
    if (title) title.textContent = "ยังตรวจ Telegram ไม่สำเร็จ";
    if (copy) copy.textContent = message || "ลองตรวจสถานะอีกครั้งได้ครับ";
    if (connectButton) connectButton.hidden = true;
    if (refreshButton) refreshButton.hidden = false;
  }

  async function load() {
    if (busy) return;
    busy = true;
    try {
      const response = await fetch(PROFILE, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        headers: { accept: "application/json" },
      });
      if (response.status === 401 || response.status === 403) return;
      if (!response.ok) throw new Error("profile_unavailable");
      const payload = await response.json().catch(() => null);
      if (!payload || typeof payload !== "object") throw new Error("profile_invalid");
      render(profileModel(payload));
    } catch (_) {
      renderError("ยังตรวจสถานะ Telegram ไม่สำเร็จ · ลองอีกครั้งได้ครับ");
    } finally {
      busy = false;
    }
  }

  async function connect() {
    if (busy) return;
    busy = true;
    const node = ensureCard();
    const connectButton = node.querySelector("[data-mmd-tg-connect]");
    const refreshButton = node.querySelector("[data-mmd-tg-refresh]");
    if (connectButton) {
      connectButton.disabled = true;
      connectButton.textContent = "กำลังเปิด Telegram…";
    }
    if (refreshButton) refreshButton.disabled = true;
    try {
      const response = await fetch(BIND, {
        method: "POST",
        credentials: "include",
        headers: { accept: "application/json" },
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload || payload.ok !== true) throw new Error(payload?.error || "telegram_bind_failed");
      const connectUrl = safeConnectUrl(payload.connect_url);
      if (!connectUrl) throw new Error("telegram_connect_url_invalid");
      location.assign(connectUrl);
    } catch (_) {
      renderError("เปิด Telegram ยังไม่สำเร็จครับ · กดตรวจสถานะแล้วลองเชื่อมอีกครั้งได้");
    } finally {
      busy = false;
      if (connectButton) {
        connectButton.disabled = false;
        connectButton.textContent = "เชื่อม Telegram";
      }
      if (refreshButton) refreshButton.disabled = false;
    }
  }

  ensureCard();
  load();
  window.addEventListener("focus", () => setTimeout(load, 250));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") setTimeout(load, 250);
  });
})();`;

const TELEGRAM_CONNECT_CSS = `
#mmd-model-telegram-connect-v1.mmd-model-telegram-connect-v1{
  position:relative;z-index:2147480001;width:min(calc(100% - 24px),1180px);margin:12px auto 0;
  display:grid;grid-template-columns:auto minmax(0,1fr);gap:11px;align-items:center;
  padding:13px 14px;border:1px solid rgba(106,170,255,.28);border-radius:18px;
  background:linear-gradient(180deg,rgba(19,28,42,.97),rgba(13,18,27,.97));
  box-shadow:0 14px 42px rgba(0,0,0,.24);color:#eef5ff;
  font-family:"IBM Plex Sans Thai","Noto Sans Thai",system-ui,sans-serif;
}
#mmd-model-telegram-connect-v1 .mmd-model-telegram-connect-v1__icon{
  width:28px;height:28px;border-radius:999px;display:grid;place-items:center;
  border:1px solid rgba(121,184,255,.35);background:rgba(79,145,229,.12);color:#9dcbff;font-size:14px;
}
#mmd-model-telegram-connect-v1 .mmd-model-telegram-connect-v1__copy{min-width:0;display:grid;gap:2px}
#mmd-model-telegram-connect-v1 .mmd-model-telegram-connect-v1__copy small{
  color:#9dcbff;font-size:9px;line-height:1.2;font-weight:800;letter-spacing:.14em;
}
#mmd-model-telegram-connect-v1 .mmd-model-telegram-connect-v1__copy strong{
  color:#f4f8ff;font-size:14px;line-height:1.4;font-weight:800;
}
#mmd-model-telegram-connect-v1 .mmd-model-telegram-connect-v1__copy span{
  color:rgba(238,245,255,.7);font-size:11.5px;line-height:1.5;
}
#mmd-model-telegram-connect-v1 .mmd-model-telegram-connect-v1__actions{
  grid-column:2;display:flex;gap:7px;align-items:center;flex-wrap:wrap;
}
#mmd-model-telegram-connect-v1 button{
  appearance:none;border:1px solid rgba(157,203,255,.34);border-radius:999px;
  min-height:34px;padding:0 12px;background:rgba(157,203,255,.1);color:#dcebff;
  font:700 11px/1.2 inherit;cursor:pointer;
}
#mmd-model-telegram-connect-v1 button[data-mmd-tg-connect]{background:#dbeaff;color:#132238;border-color:#dbeaff}
#mmd-model-telegram-connect-v1 button:focus-visible{outline:2px solid #9dcbff;outline-offset:2px}
#mmd-model-telegram-connect-v1 button:disabled{opacity:.55;cursor:wait}
#mmd-model-telegram-connect-v1.is-connected{
  border-color:rgba(92,205,143,.28);background:linear-gradient(180deg,rgba(16,42,31,.97),rgba(12,27,22,.97));
}
#mmd-model-telegram-connect-v1.is-connected .mmd-model-telegram-connect-v1__icon{
  border-color:rgba(92,205,143,.34);background:rgba(92,205,143,.11);color:#80ddb0;
}
#mmd-model-telegram-connect-v1.is-connected .mmd-model-telegram-connect-v1__copy small{color:#80ddb0}
#mmd-model-telegram-connect-v1.is-error{border-color:rgba(245,186,90,.3);background:linear-gradient(180deg,rgba(52,39,18,.97),rgba(31,25,15,.97))}
@media(min-width:640px){
  #mmd-model-telegram-connect-v1.mmd-model-telegram-connect-v1{grid-template-columns:auto minmax(0,1fr) auto;padding:14px 16px}
  #mmd-model-telegram-connect-v1 .mmd-model-telegram-connect-v1__actions{grid-column:3;grid-row:1;justify-self:end}
}
@media(prefers-reduced-motion:reduce){
  #mmd-model-telegram-connect-v1 *{scroll-behavior:auto!important;transition:none!important}
}
`;

function normalizePath(pathname = "") {
  const value = String(pathname || "/").replace(/\/{2,}/g, "/");
  return value || "/";
}

export function isPresentationUiPath(pathname = "") {
  const path = normalizePath(pathname);
  return path === UI_PREFIX || path === `${UI_PREFIX}/` || path.startsWith(`${UI_PREFIX}/`);
}

export function isModelWishPath(pathname = "") {
  const path = normalizePath(pathname);
  return path === WISH_PATH || path === `${WISH_PATH}/`;
}

export function isPresentationAssetPath(pathname = "") {
  return normalizePath(pathname).startsWith(ASSET_PREFIX);
}

export function isPresentationRootRuntimePath(pathname = "") {
  const path = normalizePath(pathname);
  return ROOT_RUNTIME_PREFIXES.some((prefix) => path.startsWith(prefix));
}

export function isWishStatusAssetPath(pathname = "") {
  const path = normalizePath(pathname);
  return path === WISH_STATUS_JS_PATH || path === WISH_STATUS_CSS_PATH;
}

export function isTelegramConnectAssetPath(pathname = "") {
  const path = normalizePath(pathname);
  return path === TELEGRAM_CONNECT_JS_PATH || path === TELEGRAM_CONNECT_CSS_PATH;
}

export function isModelHistoryAssetPath(pathname = "") {
  const path = normalizePath(pathname);
  return path === MODEL_HISTORY_JS_PATH || path === MODEL_HISTORY_CSS_PATH;
}

export function isModelPwaManifestPath(pathname = "") {
  return normalizePath(pathname) === MODEL_PWA_MANIFEST_PATH;
}

export function isModelOnboardingPhaseARequest(request) {
  const url = new URL(request.url);
  return normalizePath(url.pathname) === UI_PREFIX && boundedParam(url, "flow") === "apply";
}

function hasCookie(request, name) {
  const raw = String(request.headers.get("cookie") || "");
  return raw.split(";").some((part) => {
    const index = part.indexOf("=");
    if (index < 0) return false;
    return part.slice(0, index).trim() === name && part.slice(index + 1).trim().length > 0;
  });
}

function cookieValue(request, name, max = 9000) {
  const raw = String(request.headers.get("cookie") || "");
  for (const part of raw.split(";")) {
    const index = part.indexOf("=");
    if (index < 0 || part.slice(0, index).trim() !== name) continue;
    const value = part.slice(index + 1).trim();
    if (!value) return "";
    try { return decodeURIComponent(value).slice(0, max); } catch { return ""; }
  }
  return "";
}

export function hasModelSessionCookie(request) {
  return hasCookie(request, MODEL_SESSION_COOKIE);
}

export function hasLineRedirectContext(request) {
  const url = new URL(request.url);
  const p = url.searchParams;
  return p.has("liff.state")
    || p.has("liff_state")
    || p.has("liffClientId")
    || p.has("liffRedirectUri")
    || p.has("access_token")
    || (p.has("code") && p.has("state"));
}

function nestedLiffStateParams(url) {
  const raw = String(url.searchParams.get("liff.state") || url.searchParams.get("liff_state") || "");
  if (!raw) return new URLSearchParams();
  const query = raw.includes("?") ? raw.slice(raw.indexOf("?") + 1) : raw.replace(/^[?#]/, "");
  return new URLSearchParams(query.split("#", 1)[0]);
}

function boundedParam(url, name) {
  const direct = String(url.searchParams.get(name) || "");
  if (direct) return direct;
  return String(nestedLiffStateParams(url).get(name) || "");
}

export function resolveLiffEnvironmentFromRequest(request) {
  const url = new URL(request.url);
  const value = boundedParam(url, "liff_env");
  return value === "developing" || value === "review" ? value : "published";
}

export function hasLiffPrimaryBootstrapCookie(request) {
  return hasCookie(request, LIFF_PRIMARY_BOOTSTRAP_COOKIE);
}

export function shouldServeLiffPrimaryBootstrap(request) {
  const method = String(request.method || "GET").toUpperCase();
  if (!new Set(["GET", "HEAD"]).has(method)) return false;
  const url = new URL(request.url);
  if (!isPresentationUiPath(url.pathname)) return false;
  // A bare Mini App link can carry LINE credentials only in the fragment,
  // which never reaches the Worker. UA selects presentation, never identity.
  const bareLineEntry = normalizePath(url.pathname) === UI_PREFIX
    && !url.search
    && isLineInAppBrowser(request)
    && !hasModelSessionCookie(request);
  if (!hasLineRedirectContext(request) && !bareLineEntry) return false;
  if (hasLiffPrimaryBootstrapCookie(request)) return false;
  return true;
}

export function isPwaLaunchRequest(request) {
  const url = new URL(request.url);
  return isPresentationUiPath(url.pathname) && url.searchParams.get("launch") === "pwa";
}

export function shouldServePwaLiffBootstrap(request) {
  const method = String(request.method || "GET").toUpperCase();
  if (!new Set(["GET", "HEAD"]).has(method)) return false;
  if (!isPwaLaunchRequest(request)) return false;
  if (hasModelSessionCookie(request)) return false;
  if (hasLineRedirectContext(request)) return false;
  if (hasLiffPrimaryBootstrapCookie(request)) return false;
  return true;
}

export function resolveJobBoardContextFromRequest(request) {
  let source;
  try { source = new URL(request.url); } catch { return null; }
  if (String(boundedParam(source, "intent") || "").trim() !== "job_board") return null;

  const rawJobId = String(boundedParam(source, "job_id") || "").trim();
  const jobId = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(rawJobId) ? rawJobId : "";
  const fallback = jobId
    ? `https://sigil.mmdbkk.com/public/api/jobs/${encodeURIComponent(jobId)}`
    : "https://sigil.mmdbkk.com/public/api/jobs";

  let next = fallback;
  const rawNext = String(boundedParam(source, "next") || "").trim();
  if (rawNext) {
    try {
      const candidate = new URL(rawNext);
      const path = normalizePath(candidate.pathname).replace(/\/+$/, "") || "/";
      const allowed = candidate.protocol === "https:"
        && candidate.origin === "https://sigil.mmdbkk.com"
        && (path === "/public/api/jobs" || /^\/public\/api\/jobs\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(path))
        && !candidate.username
        && !candidate.password
        && !candidate.hash;
      if (allowed) {
        candidate.search = "";
        next = candidate.toString();
      }
    } catch {
      next = fallback;
    }
  }

  const rawSource = String(boundedParam(source, "source") || "line_model_group").trim();
  const rawModelAlias = String(boundedParam(source, "model_alias") || "").trim().slice(0, 160);
  const rawModelRecordId = String(boundedParam(source, "model_record_id") || "").trim();
  return {
    intent: "job_board",
    return_to: "public_job_board",
    source: /^[A-Za-z0-9._:-]{1,80}$/.test(rawSource) ? rawSource : "line_model_group",
    job_id: jobId,
    next,
    model_alias: rawModelAlias,
    model_record_id: /^[A-Za-z0-9._:-]{1,120}$/.test(rawModelRecordId) ? rawModelRecordId : "",
  };
}

function normalizeModelConfirmationReturnTo(rawValue = "") {
  const raw = String(rawValue || "").trim();
  if (!raw || raw.length > 9000 || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "";
  let target;
  try { target = new URL(raw, "https://mmdbkk.com"); } catch { return ""; }
  if (target.origin !== "https://mmdbkk.com") return "";
  if (!new Set(["/sigil/confirm/job-model", "/confirm/job-model"]).has(target.pathname)) return "";
  const keys = [...target.searchParams.keys()];
  const tokenValue = String(target.searchParams.get("t") || "").trim();
  if (keys.length !== 1 || keys[0] !== "t" || !tokenValue || tokenValue.length > 8000 || !/^[A-Za-z0-9._~-]+$/.test(tokenValue)) return "";
  return `${target.pathname}?t=${encodeURIComponent(tokenValue)}`;
}

function safeModelConfirmationReturnTo(request) {
  let source;
  try { source = new URL(request.url); } catch { return ""; }
  return normalizeModelConfirmationReturnTo(boundedParam(source, "return_to"));
}

// Navigation only. Never use this marker as proof of identity or media access.
function photosCallback(request) {
  const u = new URL(request.url);
  if (normalizePath(u.pathname) !== UI_PREFIX || !["GET", "HEAD"].includes(request.method)) return false;
  if (boundedParam(u, "source") !== "model_dashboard_photos") return false;
  return !["session_id", "return_to", "handoff", "intent", "activation", "job_id", "brief_id", "briefs", "account"]
    .some(key => boundedParam(u, key));
}

function rememberedSelectedJobReturnTo(request) {
  return normalizeModelConfirmationReturnTo(cookieValue(request, MODEL_SELECTED_JOB_INTENT_COOKIE));
}

function selectedJobReturnTo(request) {
  return safeModelConfirmationReturnTo(request) || rememberedSelectedJobReturnTo(request);
}

function normalizeSelectedSessionId(value = "") {
  const raw = String(value || "").trim();
  return /^sess_[A-Za-z0-9._-]{8,180}$/.test(raw) ? raw : "";
}

function sessionIdFromModelConfirmationReturnTo(returnTo = "") {
  const normalized = normalizeModelConfirmationReturnTo(returnTo);
  if (!normalized) return "";
  try {
    const target = new URL(normalized, "https://mmdbkk.com");
    const token = String(target.searchParams.get("t") || "");
    const encoded = token.split(".", 1)[0] || "";
    if (!encoded) return "";
    const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(encoded.length / 4) * 4, "=");
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes));
    return normalizeSelectedSessionId(payload?.session_id);
  } catch {
    return "";
  }
}

function matchingJobReturn(request) {
  const current = safeModelConfirmationReturnTo(request);
  if (current) return current;
  const remembered = rememberedSelectedJobReturnTo(request);
  return remembered && sessionIdFromModelConfirmationReturnTo(remembered) === selectedJobSessionId(request) ? remembered : "";
}

function selectedJobSessionId(request) {
  let source;
  try { source = new URL(request.url); } catch { return ""; }
  const direct = normalizeSelectedSessionId(boundedParam(source, "session_id"));
  const current = safeModelConfirmationReturnTo(request);
  if (current) return sessionIdFromModelConfirmationReturnTo(current);
  if (direct) return direct;
  const remembered = normalizeSelectedSessionId(cookieValue(request, MODEL_SELECTED_JOB_SESSION_COOKIE, 220));
  if (remembered) return remembered;
  return sessionIdFromModelConfirmationReturnTo(selectedJobReturnTo(request));
}

function safeMiniAppUrlForBootstrap(request) {
  const source = new URL(request.url);
  const environment = resolveLiffEnvironmentFromRequest(request);
  const params = new URLSearchParams();
  if (environment !== "published") params.set("liff_env", environment);

  const lang = boundedParam(source, "lang");
  if (lang === "th" || lang === "en" || lang === "zh") params.set("lang", lang);
  if (["verify", "apply"].includes(boundedParam(source, "flow"))) params.set("flow", boundedParam(source, "flow"));
  if (modelConsoleReturnTo(request)) params.set("return_to", "console");
  if (boundedParam(source, "handoff") === "job-confirmed") params.set("handoff", "job-confirmed");
  const activation = boundedParam(source, "activation");
  if (activation && activation.length <= 4096) params.set("activation", activation);

  const jobBoard = resolveJobBoardContextFromRequest(request);
  if (jobBoard) {
    params.set("intent", jobBoard.intent);
    params.set("return_to", jobBoard.return_to);
    params.set("source", jobBoard.source);
    params.set("next", jobBoard.next);
    if (jobBoard.job_id) params.set("job_id", jobBoard.job_id);
    if (jobBoard.model_alias) params.set("model_alias", jobBoard.model_alias);
    if (jobBoard.model_record_id) params.set("model_record_id", jobBoard.model_record_id);
  } else {
    const selectedSession = selectedJobSessionId(request);
    const returnTo = selectedJobReturnTo(request);
    if (selectedSession) {
      params.set("handoff", "job-confirmed");
      params.set("session_id", selectedSession);
    } else if (returnTo) {
      params.set("handoff", "job-confirmed");
    }
  }
  return miniAppPermanentLink(MODEL_LIFF_IDS[environment], params);
}

// Enable only the generic Model entry. Explicit work/application destinations
// keep their existing contracts, including contexts remembered during LIFF init.
export function isModelR5FoldEntry(request, env = {}) {
  if (env.MODEL_R5_FOLD_ENABLED !== "true") return false;
  if (!["GET", "HEAD"].includes(request.method.toUpperCase())) return false;
  const url = new URL(request.url);
  if (normalizePath(url.pathname).replace(/\/$/, "") !== UI_PREFIX) return false;
  if (!["", "verify"].includes(boundedParam(url, "flow"))) return false;
  if (!["", "model_login", "model_verify", "model_dashboard_reverify"].includes(boundedParam(url, "source"))) return false;
  if (["activation", "intent", "handoff", "brief_id", "briefs", "return_to", "next", "job_id", "session_id", "launch"]
    .some((name) => Boolean(boundedParam(url, name)))) return false;
  const states = [...url.searchParams.getAll("liff.state"), ...url.searchParams.getAll("liff_state")];
  if (states.length > 1 || states.some((state) => !["", "/"].includes(state.split(/[?#]/, 1)[0]))) return false;
  return boundedParam(url, "account") === "change"
    || (!selectedJobReturnTo(request) && !selectedJobSessionId(request));
}

// Public account-page shell only. Canonical APIs still authenticate each data
// request; a UI response grants no Model identity, permissions or account data.
export function isModelR5AccountPage(request, env = {}) {
  if (env?.MODEL_R5_FOLD_ENABLED !== "true") return false;
  if (!["GET", "HEAD"].includes(request.method.toUpperCase())) return false;
  const url = new URL(request.url);
  if (!["https://mmdbkk.com", "https://www.mmdbkk.com"].includes(url.origin)) return false;
  if (!/^\/sigil\/model\/dashboard\/(?:jobs|profile|availability|photos|support|more)\/?$/.test(url.pathname)) return false;
  const params = [...url.searchParams];
  return params.length === 0 || (params.length === 1 && params[0][0] === "lang"
    && ["th", "en", "zh"].includes(params[0][1]));
}

export function liffPrimaryBootstrapHtml(request, env = {}) {
  const environment = resolveLiffEnvironmentFromRequest(request);
  const photos = photosCallback(request);
  const foldAfterVerify = !photos && isModelR5FoldEntry(request, env);
  const accountChoice = foldAfterVerify && boundedParam(new URL(request.url), "account") === "change";
  const jobBoard = foldAfterVerify ? null : resolveJobBoardContextFromRequest(request);
  const html = modelLiffDigitalBootstrapHtml({
    liffId: MODEL_LIFF_IDS[environment],
    photos,
    fallback: photos ? miniAppPermanentLink(MODEL_LIFF_IDS[environment], new URLSearchParams({ source: "model_dashboard_photos" }))
      : accountChoice
      ? miniAppPermanentLink(MODEL_LIFF_IDS[environment], new URLSearchParams({ flow: "verify", liff_env: environment }))
      : safeMiniAppUrlForBootstrap(request),
    sdk: LIFF_SDK_URL,
    returnTo: photos || foldAfterVerify || jobBoard ? "" : matchingJobReturn(request) || modelConsoleReturnTo(request),
    selectedSessionId: photos || foldAfterVerify || jobBoard ? "" : selectedJobSessionId(request),
    jobBoard,
    environment,
    mode: "primary",
    foldAfterVerify,
  });
  if (!foldAfterVerify) return html;
  const url = new URL(request.url);
  const verifyUrl = new URL(UI_PREFIX, url.origin);
  verifyUrl.searchParams.set("flow", "verify");
  verifyUrl.searchParams.set("source", "model_verify");
  if (environment !== "published") verifyUrl.searchParams.set("liff_env", environment);
  return attachModelAccountRecovery(html, {
    enabled: true,
    verifyUrl: verifyUrl.href,
    resetUrl: new URL(UI_PREFIX, url.origin).href,
    chooseAccount: accountChoice,
  });
}

// Navigation hint only; exchange/profile still decide Model access.
function modelConsoleReturnTo(request) {
  return boundedParam(new URL(request.url), "return_to") === "console"
    ? "/sigil/model/console" : "";
}

export function liffPwaBootstrapHtml(request) {
  const environment = resolveLiffEnvironmentFromRequest(request);
  const jobBoard = resolveJobBoardContextFromRequest(request);
  return modelLiffDigitalBootstrapHtml({
    liffId: MODEL_LIFF_IDS[environment],
    fallback: safeMiniAppUrlForBootstrap(request),
    sdk: LIFF_SDK_URL,
    returnTo: jobBoard ? "" : safeModelConfirmationReturnTo(request),
    selectedSessionId: jobBoard ? "" : selectedJobSessionId(request),
    jobBoard,
    environment,
    mode: "pwa",
  });
}

function liffPrimaryBootstrapResponse(request, env) {
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store, no-cache, must-revalidate, max-age=0",
    "set-cookie": `${LIFF_PRIMARY_BOOTSTRAP_COOKIE}=1; Path=/; Max-Age=120; Secure; SameSite=Lax`,
    "x-mmd-worker": WORKER_NAME,
    "x-mmd-route-owner": WORKER_NAME,
    "x-mmd-model-entry": "liff-primary-preboot-v1",
    "x-robots-tag": "noindex, nofollow",
  });
  const selectedJob = safeModelConfirmationReturnTo(request);
  if (selectedJob && selectedJob !== testPath) {
    headers.append("set-cookie", `${MODEL_SELECTED_JOB_INTENT_COOKIE}=${encodeURIComponent(selectedJob)}; Path=${UI_PREFIX}; Max-Age=${MODEL_SELECTED_JOB_INTENT_TTL_SECONDS}; HttpOnly; Secure; SameSite=Lax`);
  }
  const selectedSession = photosCallback(request) ? "" : selectedJobSessionId(request);
  if (selectedSession) {
    headers.append("set-cookie", `${MODEL_SELECTED_JOB_SESSION_COOKIE}=${encodeURIComponent(selectedSession)}; Path=${UI_PREFIX}; Max-Age=${MODEL_SELECTED_JOB_INTENT_TTL_SECONDS}; HttpOnly; Secure; SameSite=Lax`);
  }
  return new Response(request.method.toUpperCase() === "HEAD" ? null : liffPrimaryBootstrapHtml(request, env), {
    status: 200,
    headers,
  });
}

function liffPwaBootstrapResponse(request) {
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store, no-cache, must-revalidate, max-age=0",
    "x-mmd-worker": WORKER_NAME,
    "x-mmd-route-owner": WORKER_NAME,
    "x-mmd-model-entry": "pwa-liff-bootstrap-v1",
    "x-robots-tag": "noindex, nofollow",
  });
  return new Response(request.method.toUpperCase() === "HEAD" ? null : liffPwaBootstrapHtml(request), {
    status: 200,
    headers,
  });
}

function modelOnboardingPhaseAResponse(request, { primaryCallback = false } = {}) {
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store, no-cache, must-revalidate, max-age=0",
    "x-mmd-worker": WORKER_NAME,
    "x-mmd-route-owner": WORKER_NAME,
    "x-mmd-model-entry": "phase-a-no-media-v1",
    "x-robots-tag": "noindex, nofollow",
  });
  if (!["GET", "HEAD"].includes(request.method.toUpperCase())) {
    headers.set("allow", "GET, HEAD");
    return new Response(null, { status: 405, headers });
  }
  if (primaryCallback && request.method === "GET") {
    headers.set("set-cookie", `${LIFF_PRIMARY_BOOTSTRAP_COOKIE}=1; Path=${UI_PREFIX}; Max-Age=120; Secure; SameSite=Lax`);
  }
  const briefId = boundedParam(new URL(request.url), "brief_id");
  const jobBoard = resolveJobBoardContextFromRequest(request);
  return new Response(request.method.toUpperCase() === "HEAD" ? null : modelOnboardingPhaseAHtml(
    resolveLiffEnvironmentFromRequest(request), briefId, jobBoard?.job_id || "", { primaryCallback }
  ), { status: 200, headers });
}

function modelLineBriefsPageResponse(request) {
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8", "cache-control": "no-store, private",
    "x-mmd-worker": WORKER_NAME, "x-mmd-route-owner": WORKER_NAME,
    "x-mmd-model-entry": "line-briefs-v1", "x-robots-tag": "noindex, nofollow",
  });
  if (!["GET", "HEAD"].includes(request.method.toUpperCase())) return new Response(null, { status: 405, headers });
  const html = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><title>MY MODEL · Model briefs</title><link rel="stylesheet" href="${MODEL_LINE_BRIEFS_CSS_PATH}"></head><body style="background:#090909;margin:0"><script src="${MODEL_LINE_BRIEFS_JS_PATH}" defer></script></body></html>`;
  return new Response(method === "HEAD" ? null : html, { status: 200, headers });
}

export function shouldResumeSelectedJobAfterBootstrap(request) {
  const url = new URL(request.url);
  if (normalizePath(url.pathname) !== UI_PREFIX || isPwaLaunchRequest(request)) return false;

  // An explicit selected-job entry must not be swallowed by the dashboard
  // merely because the LINE WebView already has a model session. The selected
  // job bootstrap still verifies the current LINE identity and exact Session
  // with the existing backend; this is navigation only.
  const explicitJob = Boolean(safeModelConfirmationReturnTo(request)
    || normalizeSelectedSessionId(boundedParam(url, "session_id")));
  if (explicitJob && hasModelSessionCookie(request)) return true;

  // Keep ordinary authenticated Home navigation unchanged. Only the original
  // unauthenticated OAuth reload can resume a remembered (short-lived) intent.
  return hasLiffPrimaryBootstrapCookie(request)
    && !hasModelSessionCookie(request)
    && Boolean(selectedJobReturnTo(request) || selectedJobSessionId(request));
}

export function shouldServePhaseAAfterBootstrap(request) {
  const url = new URL(request.url);
  return normalizePath(url.pathname) === UI_PREFIX
    && hasLiffPrimaryBootstrapCookie(request)
    && !hasModelSessionCookie(request)
    && !isPwaLaunchRequest(request)
    && !boundedParam(url, "activation")
    && boundedParam(url, "intent") !== "job_board"
    && !boundedParam(url, "return_to")
    && !rememberedSelectedJobReturnTo(request)
    && !selectedJobSessionId(request)
    && !boundedParam(url, "handoff")
    && !boundedParam(url, "flow");
}

export function modelMiniAppHandoffUrl(request) {
  const source = new URL(request.url);
  const params = new URLSearchParams();

  const env = source.searchParams.get("liff_env");
  if (env === "developing" || env === "review") params.set("liff_env", env);

  const lang = source.searchParams.get("lang");
  if (lang === "th" || lang === "en" || lang === "zh") params.set("lang", lang);

  if (["verify", "apply"].includes(source.searchParams.get("flow"))) params.set("flow", source.searchParams.get("flow"));
  if (modelConsoleReturnTo(request)) params.set("return_to", "console");
  if (source.searchParams.get("handoff") === "job-confirmed") {
    params.set("handoff", "job-confirmed");
  }

  const briefId = source.searchParams.get("brief_id");
  if (briefId && briefId.length <= 128) params.set("brief_id", briefId);
  if (source.pathname === `${UI_PREFIX}/briefs` || source.searchParams.get("briefs") === "1") params.set("briefs", "1");

  const activation = String(source.searchParams.get("activation") || "");
  if (activation && activation.length <= 4096) params.set("activation", activation);

  const jobBoard = resolveJobBoardContextFromRequest(request);
  if (jobBoard) {
    params.set("intent", jobBoard.intent);
    params.set("return_to", jobBoard.return_to);
    params.set("source", jobBoard.source);
    params.set("next", jobBoard.next);
    if (jobBoard.job_id) params.set("job_id", jobBoard.job_id);
    if (jobBoard.model_alias) params.set("model_alias", jobBoard.model_alias);
    if (jobBoard.model_record_id) params.set("model_record_id", jobBoard.model_record_id);
  } else {
    const selectedSession = selectedJobSessionId(request);
    const returnTo = safeModelConfirmationReturnTo(request);
    if (selectedSession) {
      params.set("handoff", "job-confirmed");
      params.set("session_id", selectedSession);
    } else if (returnTo) {
      params.set("return_to", returnTo);
    }
  }

  const phaseAId = source.searchParams.get("flow") === "apply" && (env === "developing" || env === "review")
    ? MODEL_LIFF_IDS[env]
    : MODEL_LIFF_ID;
  return miniAppPermanentLink(phaseAId, params);
}

export function shouldHandoffToMiniApp(request) {
  const method = String(request.method || "GET").toUpperCase();
  if (!new Set(["GET", "HEAD"]).has(method)) return false;
  if (!isPresentationUiPath(new URL(request.url).pathname)) return false;
  if (isPwaLaunchRequest(request)) return false;
  if (hasModelSessionCookie(request)) return false;
  if (hasLiffPrimaryBootstrapCookie(request)) return false;
  if (hasLineRedirectContext(request)) return false;
  return true;
}

function shortSelectedJobMiniAppUrl(request) {
  const source = new URL(request.url);
  const environment = resolveLiffEnvironmentFromRequest(request);
  const params = new URLSearchParams();
  const lang = boundedParam(source, "lang");
  if (lang === "th" || lang === "en" || lang === "zh") params.set("lang", lang);
  params.set("handoff", "job-confirmed");
  const selectedSession = selectedJobSessionId(request);
  if (selectedSession) params.set("session_id", selectedSession);
  return miniAppPermanentLink(MODEL_LIFF_IDS[environment], params);
}

function isLineInAppBrowser(request) {
  const ua = String(request.headers.get("user-agent") || "");
  return /(?:\bLine\/|\bLIFF\b)/i.test(ua);
}

function shouldShowManualLineHandoff(request) {
  const ua = String(request.headers.get("user-agent") || "").trim();
  return Boolean(ua) && !isLineInAppBrowser(request);
}

function selectedJobExternalHandoffHtml(request) {
  const href = shortSelectedJobMiniAppUrl(request)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;");
  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#080907">
<title>MY MODEL · เปิดงานใน LINE</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:#080907}body{font-family:"LINE Seed Sans TH","Noto Sans Thai",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#f5efe5}.wrap{min-height:100dvh;display:grid;place-items:center;padding:24px}.card{width:min(100%,440px);border:1px solid rgba(223,185,102,.28);border-radius:24px;background:linear-gradient(180deg,#15140f,#0e0e0c);padding:24px;box-shadow:0 28px 80px #0008}.k{margin:0 0 10px;color:#d8bb7f;font-size:10px;font-weight:900;letter-spacing:.14em}.card h1{margin:0;font-size:30px;line-height:1.12;color:#fff4d6}.card p{margin:12px 0 0;color:#aaa69c;font-size:13px;line-height:1.7}.btn{display:flex;align-items:center;justify-content:center;min-height:52px;margin-top:22px;border-radius:14px;background:#d8bb7f;color:#17130c;text-decoration:none;font-size:13px;font-weight:900}.note{display:block;margin-top:11px;color:#77736b;font-size:10px;line-height:1.5;text-align:center}
</style>
</head>
<body><main class="wrap" data-mmd-selected-job-external-handoff="v1"><section class="card">
<p class="k">MY MODEL · SELECTED JOB</p>
<h1>เปิดงานนี้ใน LINE</h1>
<p>ลิงก์นี้เปิดมาจาก Telegram หรือเบราว์เซอร์ภายนอกครับ<br>กดปุ่มด้านล่างเพื่อเปิดงานนี้ใน LINE แล้วระบบจะพากลับมาที่งานนี้ให้เลย</p>
<a class="btn" href="${href}">เปิดงานนี้ใน LINE →</a>
<small class="note">ไม่ต้องสมัครใหม่ · ไม่ต้องเชื่อมโปรไฟล์ใหม่ · ไม่ต้องส่งข้อมูลซ้ำ</small>
</section></main></body></html>`;
}

function miniAppHandoff(request) {
  const selectedJob = safeModelConfirmationReturnTo(request);
  const selectedSession = selectedJobSessionId(request);
  if (selectedSession && shouldShowManualLineHandoff(request)) {
    return new Response(selectedJobExternalHandoffHtml(request), {
      status:200,
      headers:{
        "content-type":"text/html; charset=utf-8",
        "cache-control":"no-store, private",
        "x-mmd-worker":WORKER_NAME,
        "x-mmd-route-owner":WORKER_NAME,
        "x-mmd-model-entry":"external-selected-job-handoff-v1",
        "x-robots-tag":"noindex, nofollow",
      },
    });
  }
  const headers = new Headers({
    location: selectedJob || selectedSession ? shortSelectedJobMiniAppUrl(request) : modelMiniAppHandoffUrl(request),
    "cache-control": "no-store",
    "x-mmd-worker": WORKER_NAME,
    "x-mmd-route-owner": WORKER_NAME,
    "x-mmd-model-entry": "line-miniapp-handoff-v1",
    "x-robots-tag": "noindex, nofollow",
  });
  if (selectedJob && !selectedSession) {
    headers.append(
      "set-cookie",
      `${MODEL_SELECTED_JOB_INTENT_COOKIE}=${encodeURIComponent(selectedJob)}; Path=${UI_PREFIX}; Max-Age=${MODEL_SELECTED_JOB_INTENT_TTL_SECONDS}; HttpOnly; Secure; SameSite=Lax`,
    );
  }
  return new Response(null, { status:302, headers });
}

export function authenticatedJobBoardResumeHtml(request) {
  const context = resolveJobBoardContextFromRequest(request);
  if (!context) return "";
  const fallback = modelMiniAppHandoffUrl(request);
  const params = new URLSearchParams();
  if (context.job_id) params.set("job_id", context.job_id);
  if (context.next) params.set("next", context.next);
  if (context.model_alias) params.set("model_alias", context.model_alias);
  if (context.model_record_id) params.set("model_record_id", context.model_record_id);
  const endpoint = `/v1/model/job-board/handoff?${params.toString()}`;
  const endpointJson = JSON.stringify(endpoint);
  const fallbackJson = JSON.stringify(fallback);

  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#080907">
<title>MY MODEL · Opening job</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:#080907}body{font-family:"LINE Seed Sans TH","Noto Sans Thai",system-ui,sans-serif;color:#f6f0e7}.mjb-resume{min-height:100dvh;display:grid;place-items:center;padding:20px}.mjb-resume__card{width:min(100%,440px);padding:24px;border:1px solid rgba(223,185,102,.25);border-radius:22px;background:#11110e}.mjb-resume__k{margin:0 0 10px;color:#d8bb7f;font-size:9px;font-weight:900;letter-spacing:.14em}.mjb-resume h1{margin:0;font-size:28px;line-height:1.08}.mjb-resume p{margin:12px 0 0;color:#aaa69c;font-size:13px;line-height:1.65}.mjb-resume a{display:flex;align-items:center;justify-content:center;min-height:48px;margin-top:18px;border-radius:14px;background:#d8bb7f;color:#17130c;text-decoration:none;font-size:12px;font-weight:900}
</style>
</head>
<body>
<main class="mjb-resume" data-mmd-authenticated-job-board-resume="v1">
  <section class="mjb-resume__card" aria-live="polite">
    <p class="mjb-resume__k">MY MODEL · JOB BOARD</p>
    <h1>กำลังเปิดงานนี้</h1>
    <p id="mjb-resume-state">พบ Model session แล้ว · กำลังยืนยันลิงก์งานเดิม</p>
    <a id="mjb-resume-retry" href=${fallbackJson} hidden>ยืนยันผ่าน LINE อีกครั้ง</a>
  </section>
</main>
<script>
(async function(){
  var state=document.getElementById("mjb-resume-state");
  var retry=document.getElementById("mjb-resume-retry");
  try{
    var response=await fetch(${endpointJson},{method:"GET",credentials:"include",cache:"no-store",headers:{accept:"application/json"}});
    var body=await response.json().catch(function(){return null});
    if(response.status===401||response.status===403){
      window.location.replace(${fallbackJson});return;
    }
    if(!response.ok||!body||body.ok!==true||!body.redirect_url)throw new Error(body&&body.error||"job_board_handoff_failed");
    var destination=new URL(String(body.redirect_url));
    var path=destination.pathname.replace(/\\/+$/,"")||"/";
    var allowed=destination.origin==="https://sigil.mmdbkk.com"&&(path==="/public/api/jobs"||/^\\/public\\/api\\/jobs\\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(path));
    if(!allowed)throw new Error("job_board_redirect_invalid");
    state.textContent="ยืนยันแล้ว · กำลังเปิดรายละเอียดงาน…";
    window.location.replace(destination.toString());
  }catch(error){
    state.textContent="ยังเปิดงานนี้ไม่ได้ · กรุณายืนยันผ่าน LINE อีกครั้ง";
    retry.hidden=false;
  }
})();
</script>
</body>
</html>`;
}

function authenticatedJobBoardResumeResponse(request) {
  const method = String(request.method || "GET").toUpperCase();
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store, private",
    "x-mmd-worker": WORKER_NAME,
    "x-mmd-route-owner": WORKER_NAME,
    "x-mmd-model-entry": "authenticated-job-board-resume-v1",
    "x-robots-tag": "noindex, nofollow",
  });
  return new Response(method === "HEAD" ? null : authenticatedJobBoardResumeHtml(request), { status: 200, headers });
}

function presentationRequestHeaders(request, { runtime = false } = {}) {
  const headers = new Headers();
  const allowed = runtime
    ? ["accept", "accept-language", "content-type", "if-none-match", "if-modified-since", "range", "user-agent"]
    : ["accept", "accept-language", "if-none-match", "if-modified-since", "range", "user-agent"];
  for (const name of allowed) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

export function modelWishPresentationUrl(request) {
  const source = new URL(request.url);
  const upstream = new URL(WISH_PRESENTATION_ORIGIN);
  upstream.pathname = WISH_PATH;
  upstream.search = source.search;
  return upstream;
}

export function presentationUrlForPage(request) {
  const source = new URL(request.url);
  const path = normalizePath(source.pathname);
  const suffix = path.slice(UI_PREFIX.length);
  const upstream = new URL(PRESENTATION_ORIGIN);
  upstream.pathname = suffix || "/";
  upstream.search = source.search;
  return upstream;
}

export function presentationUrlForAsset(request) {
  const source = new URL(request.url);
  const path = normalizePath(source.pathname);
  const upstream = new URL(PRESENTATION_ORIGIN);

  if (isPresentationAssetPath(path)) {
    const suffix = path.slice(ASSET_PREFIX.length);
    upstream.pathname = suffix ? `/${suffix}` : "/";
  } else if (isPresentationRootRuntimePath(path)) {
    // Compatibility alias for TanStack/Lovable lazy runtime chunks that still
    // resolve to root-absolute paths after hydration. Keeping these requests
    // on the MMD host prevents apex -> www redirects from becoming CORS errors.
    upstream.pathname = path;
  } else {
    upstream.pathname = path;
  }

  upstream.search = source.search;
  return upstream;
}

function stripLovableChrome(html) {
  return String(html || "")
    .replace(/<aside\b[^>]*id=["']lovable-badge["'][\s\S]*?<\/aside>/gi, "")
    .replace(/<script\b[^>]*src=["']\/~flock\.js["'][\s\S]*?<\/script>/gi, "");
}

function rewriteRuntimePaths(source) {
  return String(source || "")
    .replaceAll("/_build/", `${ASSET_PREFIX}_build/`)
    .replaceAll("/_serverFn/", `${ASSET_PREFIX}_serverFn/`)
    .replaceAll("/assets/", `${ASSET_PREFIX}assets/`)
    .replaceAll("/favicon.ico", `${ASSET_PREFIX}favicon.ico`);
}

function injectModelPwaShell(html) {
  const output = String(html || "");
  if (output.includes('data-mmd-model-pwa="v1"')) return output;
  const pwa = `<link rel="manifest" href="${MODEL_PWA_MANIFEST_PATH}" data-mmd-model-pwa="v1">` +
    `<meta name="theme-color" content="#090909" data-mmd-model-pwa="v1">` +
    `<meta name="mobile-web-app-capable" content="yes" data-mmd-model-pwa="v1">` +
    `<meta name="apple-mobile-web-app-capable" content="yes" data-mmd-model-pwa="v1">` +
    `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" data-mmd-model-pwa="v1">` +
    `<meta name="apple-mobile-web-app-title" content="MY MODEL" data-mmd-model-pwa="v1">` +
    `<link rel="apple-touch-icon" href="${MODEL_PWA_ICON_URL}" data-mmd-model-pwa="v1">`;
  return output.replace(/<\/head\s*>/i, `${pwa}</head>`);
}

export function rewritePresentationHtml(html) {
  let output = injectModelPwaShell(rewriteRuntimePaths(stripLovableChrome(html)));

  // Lovable SSR renders root-based app links. Keep the first paint and
  // no-JS fallback on the canonical MMD path before the client router hydrates.
  output = output.replace(/href=["']\/["']/g, `href="${UI_PREFIX}"`);
  for (const suffix of APP_ROUTE_SUFFIXES) {
    output = output.replace(
      new RegExp(`href=["']\\/${suffix}(?:\\/)?["']`, "g"),
      `href="${UI_PREFIX}/${suffix}"`,
    );
  }
  if (!output.includes('data-mmd-wish-status-assets="v1"')) {
    output = output.replace(
      /<\/head\s*>/i,
      `<link rel="stylesheet" href="${WISH_STATUS_CSS_PATH}" data-mmd-wish-status-assets="v1"></head>`,
    );
    output = output.replace(
      /<\/body\s*>/i,
      `<script src="${WISH_STATUS_JS_PATH}" defer data-mmd-wish-status-runtime="v1"></script></body>`,
    );
  }
  if (!output.includes('data-mmd-telegram-connect-assets="v1"')) {
    output = output.replace(
      /<\/head\s*>/i,
      `<link rel="stylesheet" href="${TELEGRAM_CONNECT_CSS_PATH}" data-mmd-telegram-connect-assets="v1"></head>`,
    );
    output = output.replace(
      /<\/body\s*>/i,
      `<script src="${TELEGRAM_CONNECT_JS_PATH}" defer data-mmd-telegram-connect-runtime="v1"></script></body>`,
    );
  }
  if (!output.includes('data-mmd-model-history-assets="v1"')) {
    output = output.replace(
      /<\/head\s*>/i,
      `<link rel="stylesheet" href="${MODEL_HISTORY_CSS_PATH}" data-mmd-model-history-assets="v1"></head>`,
    );
    output = output.replace(
      /<\/body\s*>/i,
      `<script src="${MODEL_HISTORY_JS_PATH}" defer data-mmd-model-history-runtime="v1"></script></body>`,
    );
  }
  if (!output.includes('data-mmd-model-line-briefs-assets="v1"')) {
    output = output.replace(
      /<\/head\s*>/i,
      `<link rel="stylesheet" href="${MODEL_LINE_BRIEFS_CSS_PATH}" data-mmd-model-line-briefs-assets="v1"></head>`,
    );
    output = output.replace(
      /<\/body\s*>/i,
      `<script src="${MODEL_LINE_BRIEFS_JS_PATH}" defer data-mmd-model-line-briefs-runtime="v1"></script></body>`,
    );
  }
  if (!output.includes('data-mmd-model-media-upload-assets="v1"')) {
    output = output.replace(/<\/head\s*>/i, `<link rel="stylesheet" href="${MODEL_MEDIA_UPLOAD_CSS_PATH}" data-mmd-model-media-upload-assets="v1"></head>`);
    output = output.replace(/<\/body\s*>/i, `<script src="${MODEL_MEDIA_UPLOAD_JS_PATH}" defer data-mmd-model-media-upload-runtime="v1"></script></body>`);
  }
  return output;
}

export function rewritePresentationText(source) {
  return rewriteRuntimePaths(source);
}

function responseHeaders(upstreamHeaders, { html = false, rewritten = false } = {}) {
  const headers = new Headers(upstreamHeaders);
  for (const name of ["content-length", "set-cookie", "reporting-endpoints", "report-to", "nel"]) {
    headers.delete(name);
  }
  if (rewritten) {
    for (const name of ["content-encoding", "etag", "last-modified", "content-md5"]) headers.delete(name);
  }
  headers.set("x-mmd-worker", WORKER_NAME);
  headers.set("x-mmd-route-owner", WORKER_NAME);
  headers.set("x-mmd-ui-source", UI_SOURCE);
  headers.set("x-mmd-ui-app", APP_MARKER);
  headers.set("x-robots-tag", "noindex, nofollow");
  if (html) headers.set("cache-control", "no-store, no-cache, must-revalidate, max-age=0");
  return headers;
}

function modelWishResponseHeaders(upstreamHeaders) {
  const headers = new Headers(upstreamHeaders);
  for (const name of [
    "content-length",
    "set-cookie",
    "reporting-endpoints",
    "report-to",
    "nel",
  ]) {
    headers.delete(name);
  }
  headers.set("cache-control", "no-store, no-cache, must-revalidate, max-age=0");
  headers.set("x-mmd-worker", WORKER_NAME);
  headers.set("x-mmd-route-owner", WORKER_NAME);
  headers.set("x-mmd-ui-source", "webflow-apex-proxy");
  headers.set("x-mmd-page", "model-wish");
  headers.set("x-mmd-page-source", `${WISH_PRESENTATION_ORIGIN}${WISH_PATH}`);
  headers.set("x-robots-tag", "noindex, nofollow");
  return headers;
}

async function fetchUpstream(request, upstreamUrl, { runtime = false } = {}) {
  const method = request.method.toUpperCase();
  const init = {
    method,
    headers: presentationRequestHeaders(request, { runtime }),
    redirect: "follow",
  };
  if (runtime && !new Set(["GET", "HEAD"]).has(method)) init.body = request.body;
  return globalThis.fetch(new Request(upstreamUrl, init));
}

function guideLink(confirmation) {
  return confirmation ? '<nav hidden data-model-guide style="text-align:center;padding:10px;background:#151b23;font:14px system-ui"><a style="color:#eee1c9" rel="noreferrer" href="/v1/model/profile/job-day-guide/confirmation">คู่มือ Job Confirmation ↗</a></nav><script defer src="/v1/model/profile/job-day-guide/link.js"></script>' : '<nav hidden data-model-guide style="text-align:center;padding:10px;background:#151b23;font:14px system-ui"><a style="color:#eee1c9" rel="noreferrer" href="/v1/model/profile/job-day-guide/model">MY MODEL GUIDE ↗</a></nav><script defer src="/v1/model/profile/job-day-guide/link.js"></script>';
}

function digitalDashboardResponse(request, protectProfile = false) {
  const method = request.method.toUpperCase();
  if (!new Set(["GET", "HEAD"]).has(method)) {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { allow: "GET, HEAD", "cache-control": "no-store", "x-mmd-worker": WORKER_NAME },
    });
  }
  const html = modelDigitalDashboardHtml(request, {
    mediaCssPath: MODEL_MEDIA_UPLOAD_CSS_PATH,
    mediaJsPath: MODEL_MEDIA_UPLOAD_JS_PATH,
    miniAppUrl: MODEL_LIFF_URL,
  });
  return new Response(request.method.toUpperCase() === "HEAD" ? null : (protectProfile ? attachModelProfileReadiness(html) : html).replace(/<body\b[^>]*>/i, tag => tag + guideLink(false)), {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store, no-cache, must-revalidate, max-age=0",
      "x-mmd-worker": WORKER_NAME,
      "x-mmd-route-owner": WORKER_NAME,
      "x-mmd-ui-source": DIGITAL_UI_SOURCE,
      "x-mmd-ui-app": DIGITAL_APP_MARKER,
      "x-mmd-model-entry": "line-liff-digital-v2",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

async function proxyPage(request) {
  if (!new Set(["GET", "HEAD"]).has(request.method.toUpperCase())) {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { allow: "GET, HEAD", "cache-control": "no-store", "x-mmd-worker": WORKER_NAME },
    });
  }

  let upstream;
  try {
    upstream = await fetchUpstream(request, presentationUrlForPage(request));
  } catch (_) {
    return unavailable();
  }

  const contentType = String(upstream.headers.get("content-type") || "").toLowerCase();
  const isHtml = contentType.includes("text/html");
  const headers = responseHeaders(upstream.headers, { html: isHtml, rewritten: isHtml });
  if (request.method.toUpperCase() === "HEAD") {
    return new Response(null, { status: upstream.status, statusText: upstream.statusText, headers });
  }
  if (!isHtml) return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });

  const html = rewritePresentationHtml(await upstream.text());
  return new Response(html, { status: upstream.status, statusText: upstream.statusText, headers });
}

export function shouldServeWebflowDashboard(request) {
  const url = new URL(request.url);
  if (normalizePath(url.pathname).replace(/\/$/, "") !== UI_PREFIX) return false;
  // The Webflow page owns the normal home and its embedded LIFF lifecycle.
  // Keep explicit application, selected-job and job-board entry contracts.
  if (isPwaLaunchRequest(request)) return false;
  const flow = boundedParam(url, "flow");
  if (flow && flow !== "verify") return false;
  // Consume the first verify callback before displaying the Webflow home.
  if (flow === "verify" && shouldServeLiffPrimaryBootstrap(request)) return false;
  if (["activation", "intent", "handoff", "brief_id", "briefs", "return_to"]
    .some((name) => Boolean(boundedParam(url, name)))) return false;
  return !selectedJobReturnTo(request) && !selectedJobSessionId(request);
}

async function proxyWebflowDashboard(request) {
  return proxyWebflowModelDocument(request, UI_PREFIX, "model-dashboard");
}

async function proxyWebflowModelDocument(request, pagePath, pageName) {
  const method = request.method.toUpperCase();
  if (!["GET", "HEAD"].includes(method)) {
    return new Response("Method Not Allowed", { status: 405, headers: { allow: "GET, HEAD", "cache-control": "no-store" } });
  }
  // Fetch only public presentation: never send the browser's callback query,
  // cookies or Authorization to Webflow. The embedded LIFF sees the original
  // same-origin browser URL and exchanges identity with /v1/model/* itself.
  let upstream;
  try {
    upstream = await fetchUpstream(request, new URL(pagePath, WISH_PRESENTATION_ORIGIN));
  } catch (_) {
    return unavailable();
  }
  const headers = modelWishResponseHeaders(upstream.headers);
  headers.set("x-mmd-ui-source", pageName === "model-dashboard" ? "webflow-dashboard-proxy" : "webflow-model-entry-proxy");
  headers.set("x-mmd-page", pageName);
  headers.set("x-mmd-page-source", `${WISH_PRESENTATION_ORIGIN}${pagePath}`);
  const response = new Response(method === "HEAD" ? null : upstream.body, {
    status: upstream.status, statusText: upstream.statusText, headers,
  });
  if (pageName === "model-login" || method !== "GET" || upstream.status !== 200 ||
      !headers.get("content-type")?.includes("text/html") || typeof HTMLRewriter === "undefined") return response;
  response.headers.delete("content-length");
  response.headers.delete("etag");
  return new HTMLRewriter().on("body", {
    element(el) { el.prepend(guideLink(pageName === "model-confirmation"), { html: true }); },
  }).transform(response);
}

async function proxyModelWishPage(request) {
  const method = request.method.toUpperCase();
  if (!new Set(["GET", "HEAD"]).has(method)) {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: {
        allow: "GET, HEAD",
        "cache-control": "no-store",
        "x-mmd-worker": WORKER_NAME,
        "x-mmd-route-owner": WORKER_NAME,
        "x-mmd-page": "model-wish",
      },
    });
  }

  let upstream;
  try {
    upstream = await fetchUpstream(request, modelWishPresentationUrl(request));
  } catch (_) {
    return new Response("MY MODEL Wish is temporarily unavailable.", {
      status: 502,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
        "x-mmd-worker": WORKER_NAME,
        "x-mmd-route-owner": WORKER_NAME,
        "x-mmd-page": "model-wish",
      },
    });
  }

  const headers = modelWishResponseHeaders(upstream.headers);
  return new Response(method === "HEAD" ? null : upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}

async function proxyRuntime(request) {
  let upstream;
  try {
    upstream = await fetchUpstream(request, presentationUrlForAsset(request), { runtime: true });
  } catch (_) {
    return unavailable();
  }

  const upstreamUrl = presentationUrlForAsset(request);
  const contentType = String(upstream.headers.get("content-type") || "").toLowerCase();
  const isTextRuntime =
    contentType.includes("javascript") ||
    contentType.includes("text/css") ||
    contentType.includes("application/json") ||
    upstreamUrl.pathname.endsWith(".js") ||
    upstreamUrl.pathname.endsWith(".mjs") ||
    upstreamUrl.pathname.endsWith(".css");
  const headers = responseHeaders(upstream.headers, { rewritten: isTextRuntime });

  if (request.method.toUpperCase() === "HEAD") {
    return new Response(null, { status: upstream.status, statusText: upstream.statusText, headers });
  }
  if (!isTextRuntime) {
    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
  }

  return new Response(rewritePresentationText(await upstream.text()), {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}

function wishStatusAssetResponse(pathname, method = "GET") {
  const path = normalizePath(pathname);
  const isHead = String(method || "GET").toUpperCase() === "HEAD";
  if (!["GET", "HEAD"].includes(String(method || "GET").toUpperCase())) {
    return new Response("Method Not Allowed", { status: 405, headers: { allow: "GET, HEAD", "cache-control": "public, max-age=300" } });
  }
  if (path === WISH_STATUS_JS_PATH) {
    return new Response(isHead ? null : WISH_STATUS_JS, {
      status: 200,
      headers: {
        "content-type": "application/javascript; charset=utf-8",
        "cache-control": "public, max-age=300",
        "x-mmd-dashboard-addon": "wish-status-v1",
      },
    });
  }
  if (path === WISH_STATUS_CSS_PATH) {
    return new Response(isHead ? null : WISH_STATUS_CSS, {
      status: 200,
      headers: {
        "content-type": "text/css; charset=utf-8",
        "cache-control": "public, max-age=300",
        "x-mmd-dashboard-addon": "wish-status-v1",
      },
    });
  }
  return new Response("Not Found", { status: 404, headers: { "cache-control": "no-store" } });
}

function telegramConnectAssetResponse(pathname, method = "GET") {
  const path = normalizePath(pathname);
  const isHead = String(method || "GET").toUpperCase() === "HEAD";
  if (!["GET", "HEAD"].includes(String(method || "GET").toUpperCase())) {
    return new Response("Method Not Allowed", { status: 405, headers: { allow: "GET, HEAD", "cache-control": "public, max-age=300" } });
  }
  if (path === TELEGRAM_CONNECT_JS_PATH) {
    return new Response(isHead ? null : TELEGRAM_CONNECT_JS, {
      status: 200,
      headers: {
        "content-type": "application/javascript; charset=utf-8",
        "cache-control": "public, max-age=300",
        "x-mmd-dashboard-addon": "telegram-connect-v1",
      },
    });
  }
  if (path === TELEGRAM_CONNECT_CSS_PATH) {
    return new Response(isHead ? null : TELEGRAM_CONNECT_CSS, {
      status: 200,
      headers: {
        "content-type": "text/css; charset=utf-8",
        "cache-control": "public, max-age=300",
        "x-mmd-dashboard-addon": "telegram-connect-v1",
      },
    });
  }
  return new Response("Not Found", { status: 404, headers: { "cache-control": "no-store" } });
}

function modelHistoryAssetResponse(pathname, method = "GET") {
  const path = normalizePath(pathname);
  const isHead = String(method || "GET").toUpperCase() === "HEAD";
  if (!["GET", "HEAD"].includes(String(method || "GET").toUpperCase())) {
    return new Response("Method Not Allowed", { status: 405, headers: { allow: "GET, HEAD", "cache-control": "public, max-age=300" } });
  }
  if (path === MODEL_HISTORY_JS_PATH) return new Response(isHead ? null : MODEL_HISTORY_JS, { status: 200, headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=300", "x-mmd-dashboard-addon": "model-history-v1" } });
  if (path === MODEL_HISTORY_CSS_PATH) return new Response(isHead ? null : MODEL_HISTORY_CSS, { status: 200, headers: { "content-type": "text/css; charset=utf-8", "cache-control": "public, max-age=300", "x-mmd-dashboard-addon": "model-history-v1" } });
  return new Response("Not Found", { status: 404, headers: { "cache-control": "no-store" } });
}

function modelLineBriefsAssetResponse(pathname, method = "GET") {
  const path = normalizePath(pathname);
  const isHead = String(method || "GET").toUpperCase() === "HEAD";
  if (!["GET", "HEAD"].includes(String(method || "GET").toUpperCase())) {
    return new Response("Method Not Allowed", { status: 405, headers: { allow: "GET, HEAD", "cache-control": "public, max-age=300" } });
  }
  if (path === MODEL_LINE_BRIEFS_JS_PATH) return new Response(isHead ? null : MODEL_LINE_BRIEFS_JS, { status: 200, headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=300", "x-mmd-dashboard-addon": "model-line-briefs-v1" } });
  if (path === MODEL_LINE_BRIEFS_CSS_PATH) return new Response(isHead ? null : MODEL_LINE_BRIEFS_CSS, { status: 200, headers: { "content-type": "text/css; charset=utf-8", "cache-control": "public, max-age=300", "x-mmd-dashboard-addon": "model-line-briefs-v1" } });
  return new Response("Not Found", { status: 404, headers: { "cache-control": "no-store" } });
}

export function isModelMediaUploadAssetPath(pathname) {
  const path = normalizePath(pathname);
  return path === MODEL_MEDIA_UPLOAD_JS_PATH || path === MODEL_MEDIA_UPLOAD_CSS_PATH;
}

function modelMediaUploadAssetResponse(pathname, method = "GET") {
  const path = normalizePath(pathname);
  const normalizedMethod = String(method || "GET").toUpperCase();
  if (!["GET", "HEAD"].includes(normalizedMethod)) return new Response("Method Not Allowed", { status: 405, headers: { allow: "GET, HEAD", "cache-control": "public, max-age=300" } });
  const head = normalizedMethod === "HEAD";
  if (path === MODEL_MEDIA_UPLOAD_JS_PATH) return new Response(head ? null : MODEL_MEDIA_UPLOAD_JS, { status: 200, headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=300", "x-mmd-dashboard-addon": "model-media-upload-v1" } });
  if (path === MODEL_MEDIA_UPLOAD_CSS_PATH) return new Response(head ? null : MODEL_MEDIA_UPLOAD_CSS, { status: 200, headers: { "content-type": "text/css; charset=utf-8", "cache-control": "public, max-age=300", "x-mmd-dashboard-addon": "model-media-upload-v1" } });
  return new Response("Not Found", { status: 404, headers: { "cache-control": "no-store" } });
}

function modelPwaManifestResponse(method = "GET") {
  const normalizedMethod = String(method || "GET").toUpperCase();
  if (!["GET", "HEAD"].includes(normalizedMethod)) {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { allow: "GET, HEAD", "cache-control": "no-store" },
    });
  }

  return new Response(normalizedMethod === "HEAD" ? null : JSON.stringify(modelPwaManifest()), {
    status: 200,
    headers: {
      "content-type": "application/manifest+json; charset=utf-8",
      "cache-control": "public, max-age=300",
      "x-mmd-dashboard-addon": "pwa-manifest-v1",
      "x-content-type-options": "nosniff",
    },
  });
}

function unavailable() {
  return new Response("MY MODEL Dashboard is temporarily unavailable.", {
    status: 502,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-mmd-worker": WORKER_NAME,
      "x-mmd-route-owner": WORKER_NAME,
      "x-mmd-ui-source": UI_SOURCE,
    },
  });
}

export default {
  async fetch(request, env) {
    const target = new URL(request.url);
    if (target.pathname === testEndpoint) {
      return testJob(request, MODEL_LIFF_IDS.published);
    }
    const tart = await tartReviewAssetResponse(request, env);
    if (tart) return tart;
    const docsVerification = modelDocsVerificationResponse(request);
    if (docsVerification) return docsVerification;
    const path = normalizePath(new URL(request.url).pathname);
    if (env?.MODEL_R5_FOLD_ENABLED === "true" && request.method.toUpperCase() === "POST"
      && [UI_PREFIX, `${UI_PREFIX}/`].includes(new URL(request.url).pathname)) {
      const url = new URL(request.url);
      return modelAccountResetResponse(request, { enabled: true, origin: url.origin, path: url.pathname });
    }
    if (isPartnerLinePrimaryRequest(request)) return partnerLinePrimaryResponse(request);
    // Exact public documents only. Preserve browser host/query; strip credentials
    // from the presentation fetch just as for the canonical dashboard.
    if (path === "/sigil/model/login" || path === "/sigil/confirm/job-model") {
      return proxyWebflowModelDocument(request, path, path.endsWith("login") ? "model-login" : "model-confirmation");
    }
    if (isModelWishPath(path)) return proxyModelWishPage(request);
    if (isModelPwaManifestPath(path)) return modelPwaManifestResponse(request.method);
    if (isWishStatusAssetPath(path)) return wishStatusAssetResponse(path, request.method);
    if (isTelegramConnectAssetPath(path)) return telegramConnectAssetResponse(path, request.method);
    if (isModelHistoryAssetPath(path)) return modelHistoryAssetResponse(path, request.method);
    if (path === MODEL_LINE_BRIEFS_JS_PATH || path === MODEL_LINE_BRIEFS_CSS_PATH) return modelLineBriefsAssetResponse(path, request.method);
    if (isModelMediaUploadAssetPath(path)) return modelMediaUploadAssetResponse(path, request.method);
    if (isPresentationAssetPath(path) || isPresentationRootRuntimePath(path)) return proxyRuntime(request);
    if (isPresentationUiPath(path)) {
      if (photosCallback(request)) return liffPrimaryBootstrapResponse(request, env);
      if (isModelR5FoldEntry(request, env)) {
        // Let the SDK consume the primary callback before exchanging identity.
        // Cookie presence and LINE user-agent are navigation hints, never proof.
        if (boundedParam(new URL(request.url), "account") === "change"
          || hasLineRedirectContext(request) || isLineInAppBrowser(request) || hasLiffPrimaryBootstrapCookie(request)) {
          return liffPrimaryBootstrapResponse(request, env);
        }
        const handoff = miniAppHandoff(request);
        handoff.headers.set("location", safeMiniAppUrlForBootstrap(request));
        return handoff;
      }
      if (shouldServeWebflowDashboard(request)) return proxyWebflowDashboard(request);
      if (isModelOnboardingPhaseARequest(request)) {
        if (!["GET", "HEAD"].includes(request.method)) return modelOnboardingPhaseAResponse(request);
        const hasBootstrap = hasLiffPrimaryBootstrapCookie(request);
        const isCallback = hasLineRedirectContext(request);
        if (!isCallback && !hasBootstrap && !hasModelSessionCookie(request)) return miniAppHandoff(request);
        const params = new URL(request.url).searchParams;
        const primaryCallback = params.has("liff.state") || params.has("liff_state");
        return modelOnboardingPhaseAResponse(request, { primaryCallback });
      }
      if (shouldServeLiffPrimaryBootstrap(request)) return liffPrimaryBootstrapResponse(request, env);
      if (shouldServePwaLiffBootstrap(request)) return liffPwaBootstrapResponse(request);
      if (modelConsoleReturnTo(request) && hasLiffPrimaryBootstrapCookie(request)) return liffPrimaryBootstrapResponse(request, env);
      if (resolveJobBoardContextFromRequest(request)?.source === "job_application_line") return liffPrimaryBootstrapResponse(request, env);
      if (resolveJobBoardContextFromRequest(request) && hasModelSessionCookie(request)) return authenticatedJobBoardResumeResponse(request);
      if (shouldResumeSelectedJobAfterBootstrap(request)) return liffPrimaryBootstrapResponse(request, env);
      if (isModelR5AccountPage(request, env)) return digitalDashboardResponse(request, true);
      if (shouldHandoffToMiniApp(request)) return miniAppHandoff(request);
      const briefId = boundedParam(new URL(request.url), "brief_id");
      if ((path === `${UI_PREFIX}/briefs` || boundedParam(new URL(request.url), "briefs") === "1" || /^brf_[a-zA-Z0-9-]{10,70}$/.test(briefId)) && !isPwaLaunchRequest(request)) return modelLineBriefsPageResponse(request);
      if (shouldServePhaseAAfterBootstrap(request)) return modelOnboardingPhaseAResponse(request);
      return digitalDashboardResponse(request);
    }
    return new Response("Not Found", {
      status: 404,
      headers: { "cache-control": "no-store", "x-mmd-worker": WORKER_NAME },
    });
  },
};

