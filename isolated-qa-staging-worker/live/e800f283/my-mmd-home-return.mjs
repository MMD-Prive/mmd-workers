import { bookingReturn, newsEntry } from "./booking-flow.mjs";
export const MY_MMD_ENTRY_PATH = "/my-mmd/entry";
export const LIFF_HOME_PRESENTATION = "home-return-v1";

const LIFF_SHELL_PATHS = new Set(["/member/liff", "/member/liff/"]);
const MEMBER_HOSTS = new Set(["https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev"]);
const HOME_VIEWS = new Set(["", "home", "overview", "my_mmd"]);
const HOME_INTENTS = new Set(["", "status", "unknown"]);
const SELECTORS = ["section", "intent", "liff_intent", "view", "return_to", "next", "vfinal_parity"];
const TRANSPORT = ["liff.state", "liff_state", "liff.referrer", "redirectedFromLIFF", "lineAppVersion"];
const OAUTH = ["code", "state", "liffClientId", "liffRedirectUri", "friendship_status_changed", "error", "error_description"];
const ANDROID_VERSION = /^\d+(?:\.\d+){1,3}$/;

function stateParams(direct) {
  const raw = (direct.get("liff.state") || direct.get("liff_state") || "").trim();
  let nested;
  try { nested = decodeURIComponent(raw); } catch { return null; }
  if (!nested || nested === "/") return new URLSearchParams();
  if (nested.includes("#")) return null;
  const index = nested.indexOf("?");
  if (index !== -1 && !["", "/", ...LIFF_SHELL_PATHS].includes(nested.slice(0, index))) return null;
  const params = new URLSearchParams(nested.slice(index + 1));
  return params.size ? params : null;
}

function selectorMatches(key, value) {
  if (key === "section") return value === "updates";
  if (key === "vfinal_parity") return value === "1";
  if (key === "next") return value === "/my-mmd/";
  if (key === "return_to") return value === MY_MMD_ENTRY_PATH;
  return (key === "view" ? HOME_VIEWS : HOME_INTENTS).has(value.trim().toLowerCase());
}

// The account chooser returns here even when the SDK has cleaned the OAuth query.
export function isHomeAccountSwitch(request) {
  const direct = new URL(request.url).searchParams;
  return [direct, stateParams(direct)].some(params => params?.get("return_to") === MY_MMD_ENTRY_PATH);
}

// Called only for a validated Home URL. This affects reauthentication, never entitlement.
export function needsFreshHomeIdentity(request) {
  const params = new URL(request.url).searchParams;
  const nested = stateParams(params);
  const explicitReturn = [params, nested].some(p =>
    p?.get("return_to") === MY_MMD_ENTRY_PATH || p?.get("next") === "/my-mmd/");
  return explicitReturn ||
    params.has("liffClientId") || params.has("liffRedirectUri");
}

export function wantsUpdates(request) {
  const url = new URL(request.url);
  if (url.pathname === MY_MMD_ENTRY_PATH) return url.search === "?section=updates";
  if (!isMyMmdHomeLiffRequest(request)) return false;
  return newsEntry(url);
}
function validHomeSelector(key, value, direct, nested) {
  if (!SELECTORS.includes(key) || !selectorMatches(key, value)) return false;
  return ![direct, nested].some(params => params.has(key) && params.get(key) !== value);
}

function validCallbackRedirect(value, direct, nested) {
  try {
    const callbackUrl = new URL(value);
    if (!MEMBER_HOSTS.has(callbackUrl.origin) || !LIFF_SHELL_PATHS.has(callbackUrl.pathname)) return false;
    for (const [key, value] of callbackUrl.searchParams) {
      if (callbackUrl.searchParams.getAll(key).length !== 1) return false;
      // LINE's primary redirect can repeat the original Home request inside liffRedirectUri.
      if (key === "liff.state" || key === "liff_state") {
        if (callbackUrl.username || callbackUrl.password || callbackUrl.hash || value !== direct.get(key)) return false;
        const query = value.indexOf("?");
        if (query < 0 || !["", "/", ...LIFF_SHELL_PATHS].includes(value.slice(0, query))) return false;
        const forwarded = new URLSearchParams(value.slice(query + 1));
        if (!SELECTORS.some(name => forwarded.get(name)?.trim())) return false;
        if (forwarded.size !== nested.size) return false;
        for (const [name, selection] of forwarded) {
          if (nested.get(name) !== selection) return false;
        }
        continue;
      }
      if (key === "lineAppVersion" && ANDROID_VERSION.test(value)) continue;
      if (!validHomeSelector(key, value, direct, nested)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isMyMmdHomeLiffRequest(request) {
  if (!["GET", "HEAD"].includes(request.method)) return false;
  const url = new URL(request.url);
  if (!MEMBER_HOSTS.has(url.origin) || !LIFF_SHELL_PATHS.has(url.pathname)) return false;

  const direct = url.searchParams;
  if (direct.has("liff.state") && direct.has("liff_state")) return false;
  const nested = stateParams(direct);
  if (!nested) return false;
  const isCallback = (direct.get("code")?.trim() || direct.get("error")?.trim()) && direct.get("state")?.trim();
  // Without an explicit Home destination the existing QA callback may be restoring a payment.
  if (isCallback && !SELECTORS.some(k => direct.has(k) || nested.has(k))) return false;
  const allowed = [...SELECTORS, ...TRANSPORT, ...(isCallback ? OAUTH : [])];
  if ([...direct.keys()].some(key => !allowed.includes(key) || direct.getAll(key).length !== 1)) return false;
  if ([...nested.keys()].some(key => ![...SELECTORS, "lineAppVersion"].includes(key) || nested.getAll(key).length !== 1)) return false;
  for (const params of [direct, nested]) {
    if (params.has("lineAppVersion") && !ANDROID_VERSION.test(params.get("lineAppVersion"))) return false;
    if (SELECTORS.some(key => params.has(key) && !validHomeSelector(key, params.get(key), direct, nested))) return false;
  }
  if (direct.has("liffRedirectUri") && !validCallbackRedirect(direct.get("liffRedirectUri"), direct, nested)) return false;
  if ([direct, nested].some(params => params.has("return_to") || params.has("next"))) return true;
  if (/(?:^|;\s*)mmd_care_back_wish_link=/.test(request.headers.get("cookie") || "")) return false;
  return true;
}

export function qaCommerceReturn(request) {
  const url = new URL(request.url);
  if (request.method !== "GET" || !MEMBER_HOSTS.has(url.origin) || !LIFF_SHELL_PATHS.has(url.pathname)) return null;
  const direct = url.searchParams;
  if (direct.has("liff.state") && direct.has("liff_state")) return null;
  const nested = stateParams(direct);
  if (!nested) return null;
  const selections = [direct, nested].flatMap(params => [...params.getAll("next"), ...params.getAll("return_to")]);
  const target = selections[0];
  if (!target || !selections.every(value => value === target)) return null;
  if ([direct, nested].some(params => params.getAll("next").length + params.getAll("return_to").length > 1)) return null;
  const commerce = /^\/qa\/kenji-cta\/(?:private-new(?:\/(?:checkout\/)?(?:standard|premium))?|payment-(?:new|return)(?:\/pay\/membership)?|resume(?:\/member\/payments)?|blackcard|renewal)$/;
  if (!commerce.test(target.split("?")[0])) return null;
  return bookingReturn(target) === target ? target : null;
}

export function isVFinalParityHome(request) {
  if (!isMyMmdHomeLiffRequest(request)) return false;
  const direct = new URL(request.url).searchParams;
  return direct.get("vfinal_parity") === "1" || stateParams(direct)?.get("vfinal_parity") === "1";
}
