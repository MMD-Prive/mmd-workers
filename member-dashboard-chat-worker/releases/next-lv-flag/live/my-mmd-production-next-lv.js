const HOSTS = new Set(["mmdbkk.com", "www.mmdbkk.com"]);
const NEXT_ROOT = "/my-mmd/";
const MEMBERSHIP = "/my-mmd/membership";
// V Final is one page; its runtime opens a view from ?view=.
const MEMBERSHIP_VIEW = NEXT_ROOT + "?view=membership";
const APP_PAGES = new Set(["/my-mmd", NEXT_ROOT, MEMBERSHIP, MEMBERSHIP + "/"]);
const SIGIL_ART = /^\/my-mmd\/my-mmd-next-lv\/sigil-membership\/assets\/(?:(?:standard|premium|vip|svip|black-card|sigil-hero)\.webp|sigil\.svg)$/;
const COOKIE = /(?:^|;\s*)__Host-mmd_liff_session=[^;\s]+/;

export function isProductionNextLvEnabled(request, env) {
  return env?.MY_MMD_PRODUCTION_NEXT_LV_ENABLED === "true" &&
    HOSTS.has(new URL(request.url).hostname);
}

function redirect(location) {
  return new Response(null, { status: 303, headers: { location, "cache-control": "private, no-store" } });
}

function verify(membership) {
  return redirect("/member/liff?intent=status" + (membership ? "&view=membership" : ""));
}

export function routeProductionNextLv(request, env, proxyPage, proxyAsset) {
  if (!isProductionNextLvEnabled(request, env)) return null;
  const url = new URL(request.url);
  const { pathname } = url;
  const specialAsset = SIGIL_ART.test(pathname);
  const bundledAsset = pathname.startsWith("/my-mmd/_next-assets/") || pathname === "/my-mmd/hype-l15.webp";
  const entry = pathname === "/my-mmd/entry" || pathname === "/my-mmd/home";
  if (!APP_PAGES.has(pathname) && !entry && !specialAsset && !bundledAsset) return null;
  if (!specialAsset && !bundledAsset && (url.searchParams.has("session_id") ||
      /(?:^|;\s*)mmd_care_back_wish_link=/.test(request.headers.get("cookie") || ""))) return null;
  if (!["GET", "HEAD"].includes(request.method)) {
    return new Response(null, { status: 405, headers: { allow: "GET, HEAD", "cache-control": "no-store" } });
  }
  if (bundledAsset) return proxyAsset(request);
  const presentationRequest = () => {
    url.search = "";
    return new Request(url, { method: request.method, headers: request.headers });
  };
  if (specialAsset) return proxyPage(presentationRequest());
  const membership = (pathname === MEMBERSHIP || pathname === MEMBERSHIP + "/") || (entry && url.searchParams.get("view") === "membership");
  if (!COOKIE.test(request.headers.get("cookie") || "")) return verify(membership);
  // Presence of the cookie keeps navigation on this host only. The app's
  // canonical BFF still verifies the session before displaying member data.
  if (entry || pathname === "/my-mmd") return redirect(membership ? MEMBERSHIP_VIEW : NEXT_ROOT);
  if (membership) return redirect(MEMBERSHIP_VIEW);
  return proxyPage(presentationRequest());
}

export function nextLvLiffTarget(request, env, state) {
  if (!isProductionNextLvEnabled(request, env)) return "";
  const url = new URL(request.url);
  if (!["/member/liff", "/member/liff/"].includes(url.pathname)) return "";
  const read = (key) => url.searchParams.get(key) ?? state.get(key) ?? "";
  const intent = read("intent") || read("liff_intent");
  if (intent !== "status" || read("campaign") || read("promo_code") || read("code")) return "";
  const view = read("view");
  const target = read("return_to");
  if (!["", "/", NEXT_ROOT, "/my-mmd/entry", "/my-mmd/home", MEMBERSHIP].includes(target)) return "";
  if (!["", "home", "overview", "my_mmd", "membership"].includes(view)) return "";
  return target === MEMBERSHIP || view === "membership" ? MEMBERSHIP : NEXT_ROOT;
}

const PROFILE = '      renderProfile(payload.data || {}, response.headers.get("x-mmd-member-display-authority") || "", response.headers.get("x-mmd-brand-authority") || "");';
const EXISTING = '        introContinue.setAttribute("aria-expanded", "true");\n        void hydrateMemberHome();';

export function attachProductionNextLvReturn(html, target) {
  if (target !== NEXT_ROOT && target !== MEMBERSHIP) return html;
  // The deployed LINE callback verifies the profile before navigating to entryPath.
  const deployedEntry = 'const config = {"liffId":"2010862595-yT4DCEMc","entryPath":"/my-mmd/entry"';
  if (html.indexOf(deployedEntry) >= 0 && html.indexOf(deployedEntry) === html.lastIndexOf(deployedEntry)) {
    const entry = target === MEMBERSHIP ? "/my-mmd/entry?view=membership" : "/my-mmd/entry";
    return html.replace(deployedEntry, deployedEntry.replace('"/my-mmd/entry"', JSON.stringify(entry)));
  }
  if (html.includes("mmd-production-next-lv-return") ||
      ![PROFILE, EXISTING].every((anchor) => html.indexOf(anchor) >= 0 && html.indexOf(anchor) === html.lastIndexOf(anchor))) return html;
  const navigate = `window.location.replace(${JSON.stringify(target)});`;
  // Existing sessions leave only after the original entrance flow accepts
  // the already verified profile. New sessions leave after readProfile passes.
  return html
    .replace(EXISTING, EXISTING.replace("void hydrateMemberHome();", `${navigate} return;`))
    .replace(PROFILE, `      // mmd-production-next-lv-return\n      if (appEntered) { ${navigate} return payload.data || {}; }\n${PROFILE}`);
}
