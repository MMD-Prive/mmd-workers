const memberFlushReturnTarget = () => "";
export const MY_MMD_ENTRY_PATH = "/my-mmd/entry";
export const LIFF_HOME_PRESENTATION = "home-return-v1";

const LIFF_SHELL_PATHS = new Set(["/member/liff", "/member/liff/"]);
const MEMBER_HOSTS = new Set(["https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev"]);
const HOME_VIEWS = new Set(["", "home", "overview", "my_mmd"]);
const HOME_INTENTS = new Set(["", "status", "unknown"]);
const SELECTORS = ["intent", "liff_intent", "view", "return_to", "next"];
const TRANSPORT = ["liff.state", "liff_state", "liff.referrer", "redirectedFromLIFF", "lineAppVersion"];
const OAUTH = ["code", "state", "liffClientId", "liffRedirectUri", "friendship_status_changed", "error", "error_description"];
const ANDROID_VERSION = /^\d+(?:\.\d+){1,3}$/;

function stateParams(direct, finalHome = false) {
  const raw = (direct.get("liff.state") || direct.get("liff_state") || "").trim();
  let nested;
  // URLSearchParams already removed the outer encoding. Preserve the inner
  // profile query so its encoded scope/lang separator is not split a second time.
  const rawQuery = raw.indexOf("?");
  const profileParams = new URLSearchParams(raw.slice(rawQuery + 1));
  if (finalHome && rawQuery >= 0 && memberFlushReturnTarget(profileParams.get("return_to"))) nested = raw;
  else try { nested = decodeURIComponent(raw); } catch { return null; }
  if (!nested || nested === "/") return new URLSearchParams();
  if (nested.includes("#")) return null;
  const index = nested.indexOf("?");
  if (index !== -1 && !["", "/", ...LIFF_SHELL_PATHS].includes(nested.slice(0, index))) return null;
  const params = new URLSearchParams(nested.slice(index + 1));
  return params.size ? params : null;
}

function selectorMatches(key, value, finalHome = false) {
  if (key === "next") return value === "/my-mmd/";
  if (key === "return_to") return value === MY_MMD_ENTRY_PATH || (finalHome && (value === "/member/kenji" || Boolean(memberFlushReturnTarget(value))));
  return (key === "view" ? HOME_VIEWS : HOME_INTENTS).has(value.trim().toLowerCase());
}

function validHomeSelector(key, value, direct, nested, finalHome = false) {
  if (!SELECTORS.includes(key) || !selectorMatches(key, value, finalHome)) return false;
  return ![direct, nested].some(params => params.has(key) && params.get(key) !== value);
}

function validCallbackRedirect(value, direct, nested, finalHome = false) {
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
      if (!validHomeSelector(key, value, direct, nested, finalHome)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isMyMmdHomeLiffRequest(request, finalHome = false) {
  if (!["GET", "HEAD"].includes(request.method)) return false;
  const url = new URL(request.url);
  if (!MEMBER_HOSTS.has(url.origin) || !LIFF_SHELL_PATHS.has(url.pathname)) return false;
  const hasWish = /(?:^|;\s*)mmd_care_back_wish_link=/.test(request.headers.get("cookie") || "");

  const direct = url.searchParams;
  if (direct.has("liff.state") && direct.has("liff_state")) return false;
  if (direct.has("switch_line")) {
    if (direct.getAll("switch_line").length !== 1 || direct.get("switch_line") !== "1" || direct.get("intent") !== "status") return false;
    if ([...direct.keys()].some(k => !["switch_line","intent","return_to","next"].includes(k))) return false;
    direct.delete("switch_line");
  }
  const nested = stateParams(direct, finalHome);
  if (!nested) return false;
  if (hasWish && (!finalHome || ![direct,nested].some(params =>
    params.get("intent") === "status" || params.get("liff_intent") === "status" ||
    params.get("return_to") === MY_MMD_ENTRY_PATH || params.get("next") === "/my-mmd/"))) return false;
  const isCallback = (direct.get("code")?.trim() || direct.get("error")?.trim()) && direct.get("state")?.trim();
  // Without an explicit Home destination the existing QA callback may be restoring a payment.
  if (isCallback && !SELECTORS.some(k => direct.has(k) || nested.has(k))) return false;
  const allowed = [...SELECTORS, ...TRANSPORT, ...(isCallback ? OAUTH : [])];
  if ([...direct.keys()].some(key => !allowed.includes(key) || direct.getAll(key).length !== 1)) return false;
  if ([...nested.keys()].some(key => ![...SELECTORS, "lineAppVersion"].includes(key) || nested.getAll(key).length !== 1)) return false;
  for (const params of [direct, nested]) {
    if (params.has("lineAppVersion") && !ANDROID_VERSION.test(params.get("lineAppVersion"))) return false;
    if (SELECTORS.some(key => params.has(key) && !validHomeSelector(key, params.get(key), direct, nested, finalHome))) return false;
  }
  return !direct.has("liffRedirectUri") || validCallbackRedirect(direct.get("liffRedirectUri"), direct, nested, finalHome);
}

// Navigation only. The unchanged shell must still verify LINE and read profile.
export function myMmdProfileReturnTarget(request, finalHome = false) {
  if (!finalHome || !isMyMmdHomeLiffRequest(request, true)) return "";
  const direct = new URL(request.url).searchParams;
  const nested = stateParams(direct, true);
  const target = direct.get("return_to") ?? nested?.get("return_to") ?? "";
  return target === "/member/kenji" ? "/member/kenji" : memberFlushReturnTarget(target);
}
