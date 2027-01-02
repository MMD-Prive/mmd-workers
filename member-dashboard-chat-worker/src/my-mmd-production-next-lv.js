import { memberFlushReturnTarget, routeMemberFlushProfiles } from './member-flush-profiles.js';
import { attachOwnedJobLink } from './my-mmd-owned-job-center.mjs';

const HOSTS = new Set(["mmdbkk.com", "www.mmdbkk.com"]);
const NEXT_ROOT = "/my-mmd/";
const MEMBERSHIP = "/my-mmd/membership";
const APP_PAGES = new Set(["/my-mmd", NEXT_ROOT, MEMBERSHIP, MEMBERSHIP + "/"]);
const SIGIL_ART = /^\/my-mmd\/my-mmd-next-lv\/sigil-membership\/assets\/(?:(?:standard|premium|vip|svip|black-card|sigil-hero)\.webp|sigil\.svg)$/;
const COOKIE = /(?:^|;\s*)__Host-mmd_liff_session=[^;\s]+/;

// Home and the old preview link use the same approved V Final artifact.
const PREVIEW = "/my-mmd/vfinal-preview";
const PREVIEW_MOUNT = "/my-mmd/_vfinal/";
const PREVIEW_UPSTREAM = "https://my-mmd-vfinal-preview.internal";
const VFINAL_RELEASE = "d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45";
const VFINAL_PREVIOUS_RELEASE = "6366b3ab5590d6771110de8abc7ac39c2467a07923e97d13f84f8e3608edafdb";
const PREVIEW_FILE = /^(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9_][A-Za-z0-9_.\/-]*$/;

function previewEmpty(status, extra = {}) {
  return new Response(null, { status, headers: { "cache-control": "no-store", ...extra } });
}

export function attachMemberFlushHomeEntry(html) {
  const end = '</body>';
  if (html.includes('id="mmd-member-flush-entry"') || html.indexOf(end) < 0 || html.indexOf(end) !== html.lastIndexOf(end)) return html;
  return html.replace(end, '<script id="mmd-member-flush-entry" src="/my-mmd/profiles/entry.js" defer></script>' + end);
}

async function previewProxy(request, env, upstreamPath, page, release, homeEntry = false) {
  const upstreamUrl = new URL(PREVIEW_UPSTREAM);
  upstreamUrl.pathname = upstreamPath;
  const headers = new Headers();
  const accept = request.headers.get("accept");
  if (accept) headers.set("accept", accept);
  let upstream;
  try {
    upstream = await env.MY_MMD_VFINAL_PREVIEW_ORIGIN.fetch(new Request(upstreamUrl, { method: request.method, headers, redirect: "manual" }));
  } catch {
    return previewEmpty(503);
  }
  if (upstream.headers.get("x-mmd-next-lv-release") !== release || (upstream.status >= 300 && upstream.status < 400)) return previewEmpty(503);
  if (!upstream.ok) return previewEmpty(upstream.status === 404 ? 404 : 503);
  const contentType = upstream.headers.get("content-type") || "application/octet-stream";
  if (page !== /text\/html/i.test(contentType)) return previewEmpty(503);
  let body = request.method === "HEAD" ? null : upstream.body;
  if (page && request.method === "GET") {
    const html = await upstream.text();
    // Approved V Final references sigil-lv15-hero.js. Only the exact
    // reviewed HTML may use that legacy marker, even with a valid header.
    if (/MY MMD LV15 \/ Worker presentation bridge/i.test(html)) return previewEmpty(503);
    if (/\blv15-hero\b/i.test(html)) {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(html));
      const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      if (hex !== '4298390bad29ed5ad621e632ce2d583429fdec960466132ee5622841c430ff41') return previewEmpty(503);
    }
    body = homeEntry ? attachOwnedJobLink(attachMemberFlushHomeEntry(html)) : html;
    if (/<div\b[^>]*\bid=["']app["']/.test(body) && body.split('</body>').length === 2 && !body.includes('/my-mmd/profiles/social.js')) {
      body = body.replace('</body>', '<script defer src="/my-mmd/profiles/social.js"></script></body>');
    }
  }
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": contentType,
      "cache-control": page ? "private, no-store" : "public, max-age=31536000, immutable",
      "x-mmd-next-lv-release": release,
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex, nofollow",
      "referrer-policy": "no-referrer",
    },
  });
}

// The V Final presentation comes from one pinned origin Worker, never from the
// Lovable host. The origin stamps every response with its release; anything
// else (another release, a redirect, an unreachable origin) fails closed.
export const NEXT_LV_ORIGIN_RELEASE = "cfc4d4d3160f9ae804ef8c0d2b78dc1394e4901b0011a08d0bf3dc45a91d37b1";
const PRESENTATION_ORIGIN = "https://my-mmd-member-profile.lovable.app";

export function isProductionNextLvEnabled(request, env) {
  return env?.MY_MMD_PRODUCTION_NEXT_LV_ENABLED === "true" &&
    (typeof env?.MY_MMD_NEXT_LV_ORIGIN?.fetch === "function" || typeof env?.MY_MMD_VFINAL_PREVIEW_ORIGIN?.fetch === "function") &&
    HOSTS.has(new URL(request.url).hostname);
}

export function pinnedNextLvFetch(env) {
  return async (request) => {
    // Only presentation requests go to the pinned origin; the HYPE loading art
    // keeps its own public URL.
    if (new URL(request.url).origin !== PRESENTATION_ORIGIN) return globalThis.fetch(request);
    const response = await env.MY_MMD_NEXT_LV_ORIGIN.fetch(new Request(request, { redirect: "manual" }));
    if (response.status >= 300 && response.status < 400) throw new Error("next_lv_origin_redirect");
    if (response.headers.get("x-mmd-next-lv-release") !== NEXT_LV_ORIGIN_RELEASE) throw new Error("next_lv_release_mismatch");
    return response;
  };
}

function redirect(location) {
  return new Response(null, { status: 303, headers: { location, "cache-control": "private, no-store", "referrer-policy": "no-referrer" } });
}

function verify(membership) {
  return redirect("/member/liff?intent=status" + (membership ? "&view=membership" : ""));
}

function routeVFinal(request, env) {
  const url = new URL(request.url);
  if (!HOSTS.has(url.hostname)) return null;
  const path = url.pathname;
  const alias = path === PREVIEW || path === PREVIEW + "/";
  const entry = path === "/my-mmd/entry" || path === "/my-mmd/home";
  const asset = path.startsWith(PREVIEW_MOUNT);
  const oldAsset = SIGIL_ART.test(path) || path.startsWith("/my-mmd/_next-assets/") || path === "/my-mmd/hype-l15.webp";
  if (!APP_PAGES.has(path) && !alias && !entry && !asset && !oldAsset) return null;
  // These links belong to the booking-session and Care Back handlers.
  if (!asset && !alias && !oldAsset && (url.searchParams.has("session_id") ||
      /(?:^|;\s*)mmd_care_back_wish_link=/.test(request.headers.get("cookie") || ""))) return null;
  if (!["GET", "HEAD"].includes(request.method)) return previewEmpty(405, { allow: "GET, HEAD" });
  if (oldAsset) return previewEmpty(410);
  if (!isProductionNextLvEnabled(request, env) || env.MY_MMD_VFINAL_PREVIEW_RELEASE !== VFINAL_RELEASE ||
      typeof env.MY_MMD_VFINAL_PREVIEW_ORIGIN?.fetch !== "function") return previewEmpty(503);
  if (asset) {
    const previousPrefix = PREVIEW_MOUNT + VFINAL_PREVIOUS_RELEASE + "/";
    const previousFile = path.startsWith(previousPrefix) ? path.slice(previousPrefix.length) : "";
    if (previousFile === "_home" || previousFile === "_membership") {
      const member = previousFile === "_membership";
      if (!COOKIE.test(request.headers.get("cookie") || "")) return verify(member);
      return redirect(PREVIEW_MOUNT + VFINAL_RELEASE + "/" + previousFile + url.search);
    }
  }
  // A reference selects no account. Only the authenticated API can resolve it.
  const params = url.searchParams;
  if (params.getAll("view").includes("coupon") || params.getAll("ref").some(value => value.startsWith("cb90-"))) {
    const receipt = params.has("ref");
    if (params.getAll("view").length !== 1 || params.get("view") !== "coupon" ||
        (receipt && (params.getAll("ref").length !== 1 || !/^cb90-[a-f0-9]{64}$/.test(params.get("ref")))) ||
        [...params.keys()].some(key => !["view", "ref", "world"].includes(key)) ||
        (asset && path !== PREVIEW_MOUNT + VFINAL_RELEASE + "/_home") || path.startsWith(MEMBERSHIP))
      return previewEmpty(400);
    if (!COOKIE.test(request.headers.get("cookie") || "")) return verify(false);
    if (!asset) {
      const safe = new URLSearchParams({view: "coupon"});
      if (receipt) safe.set("ref", params.get("ref"));
      return redirect(PREVIEW_MOUNT + VFINAL_RELEASE + "/_home?" + safe);
    }
  }
  if (asset) {
    const prefix = PREVIEW_MOUNT + VFINAL_RELEASE + "/";
    const file = path.startsWith(prefix) ? path.slice(prefix.length) : "";
    if (file === "_home" || file === "_membership") {
      const member = file === "_membership";
      if (!COOKIE.test(request.headers.get("cookie") || "")) return verify(member);
      return previewProxy(request, env, member ? "/membership" : "/", true, VFINAL_RELEASE, !member);
    }
    const version = url.searchParams.get("v");
    if (url.search && ([...url.searchParams.keys()].length !== 1 || !/^[a-zA-Z0-9_.-]{1,80}$/.test(version || ""))) return previewEmpty(404);
    if (!PREVIEW_FILE.test(file)) return previewEmpty(404);
    return previewProxy(request, env, "/" + file, false, VFINAL_RELEASE);
  }
  const view = url.searchParams.get("view");
  const member = path === MEMBERSHIP || path === MEMBERSHIP + "/" || view === "membership";
  if (!COOKIE.test(request.headers.get("cookie") || "")) return verify(member);
  if (member && (path !== MEMBERSHIP || view !== "membership")) return redirect(MEMBERSHIP + "?view=membership");
  if (!member && path !== NEXT_ROOT) return redirect(NEXT_ROOT + (view ? "?" + new URLSearchParams({view}) : ""));
  return redirect(PREVIEW_MOUNT + VFINAL_RELEASE + (member ? "/_membership" : "/_home") + url.search);
}

export function routeProductionNextLv(request, env, proxyPage, proxyAsset) {
  const profiles = routeMemberFlushProfiles(request, env, {
    enabled: isProductionNextLvEnabled(request, env) && env.MY_MMD_VFINAL_PREVIEW_RELEASE === VFINAL_RELEASE
      && typeof env.MY_MMD_VFINAL_PREVIEW_ORIGIN?.fetch === 'function',
    assetBase: PREVIEW_MOUNT + VFINAL_RELEASE,
  });
  if (profiles) return profiles;
  if (env?.MY_MMD_VFINAL_PREVIEW_ORIGIN !== undefined || env?.MY_MMD_VFINAL_PREVIEW_RELEASE !== undefined)
    return routeVFinal(request, env);
  if (!isProductionNextLvEnabled(request, env)) return null;
  const url = new URL(request.url);
  const { pathname } = url;
  const specialAsset = SIGIL_ART.test(pathname);
  const bundledAsset = pathname.startsWith("/my-mmd-assets/");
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
  if (entry || pathname === "/my-mmd") return redirect(membership ? MEMBERSHIP : NEXT_ROOT);
  if (pathname === MEMBERSHIP + "/") return redirect(MEMBERSHIP);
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
  const profileTarget = memberFlushReturnTarget(target);
  if (profileTarget && ['', 'home', 'discovery', 'profile'].includes(view)) return profileTarget;
  if (target === PREVIEW || target === PREVIEW + "/") return NEXT_ROOT;
  if (!["", "/", NEXT_ROOT, "/my-mmd/entry", "/my-mmd/home", MEMBERSHIP].includes(target)) return "";
  if (!["", "home", "overview", "my_mmd", "membership"].includes(view)) return "";
  return target === MEMBERSHIP || view === "membership" ? MEMBERSHIP : NEXT_ROOT;
}

const PROFILE = '      renderProfile(payload.data || {}, response.headers.get("x-mmd-member-display-authority") || "", response.headers.get("x-mmd-brand-authority") || "");';
const EXISTING = '        introContinue.setAttribute("aria-expanded", "true");\n        void hydrateMemberHome();';

export function attachProductionNextLvReturn(html, target) {
  const profileTarget = memberFlushReturnTarget(target);
  if (target !== NEXT_ROOT && target !== MEMBERSHIP && target !== PREVIEW && !profileTarget) return html;
  // The deployed LINE callback verifies the profile before navigating to entryPath.
  const deployedEntry = 'const config = {"liffId":"2010862595-yT4DCEMc","entryPath":"/my-mmd/entry"';
  if (html.indexOf(deployedEntry) >= 0 && html.indexOf(deployedEntry) === html.lastIndexOf(deployedEntry)) {
    const entry = profileTarget || (target === PREVIEW ? PREVIEW : target === MEMBERSHIP ? "/my-mmd/entry?view=membership" : "/my-mmd/entry");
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

