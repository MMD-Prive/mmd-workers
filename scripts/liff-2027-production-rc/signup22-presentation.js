// LIFF 2027 · 22 Scenes — signup, renewal and MY STATUS presentation port
// (Production RC). Uses existing recovery submission and Production reads: LINE
// verification (start), the public and private catalogs, the renewal offer and
// the membership snapshot. It never calls package selection, payment or
// purchase endpoints, creates no checkout and grants nothing. Payment stays OFF. Composed into the live member-pages-worker entry
// by compose-signup22.mjs; LIFF_SIGNUP22_ASSETS, LIFF_SIGNUP22_SCENES,
// LIFF_SIGNUP22_HEROES and LIFF_SIGNUP22_CLIENT are generated above this block.
// intent -> dedicated 22 Scenes view. Existing entries (view=signup, intent=renew, intent=status) are untouched.
var LIFF_SIGNUP22_ENTRIES = { signup: "signup22", renew: "renew22", status: "status22" };
var LIFF_SIGNUP22_ASSET_PARAM = "signup22_asset";
var LIFF_SIGNUP22_DECODED = /* @__PURE__ */ new Map();
function liffSignup22Params(url) {
  const stateValue = url.searchParams.get("liff.state") || url.searchParams.get("liff_state") || "";
  const state = new URLSearchParams(stateValue.includes("?") ? stateValue.slice(stateValue.indexOf("?") + 1) : stateValue);
  const read = (key) => url.searchParams.has(key) ? url.searchParams.get(key) : state.get(key) || "";
  return {
    intent: String(read("intent") || read("liff_intent")).trim().toLowerCase(),
    view: String(read("view")).trim().toLowerCase()
  };
}
function liffSignup22AssetUrl(name) {
  const entry = LIFF_SIGNUP22_ASSETS[name];
  return entry ? "/member/liff?" + LIFF_SIGNUP22_ASSET_PARAM + "=" + encodeURIComponent(name) + "&v=" + entry.version : "";
}
function liffSignup22AssetResponse(name, method) {
  const entry = Object.hasOwn(LIFF_SIGNUP22_ASSETS, name) ? LIFF_SIGNUP22_ASSETS[name] : null;
  if (!entry) return new Response(null, { status: 404, headers: shellHeaders() });
  if (!LIFF_SIGNUP22_DECODED.has(name)) LIFF_SIGNUP22_DECODED.set(name, Uint8Array.from(atob(entry.data), (c) => c.charCodeAt(0)));
  return new Response(method === "HEAD" ? null : LIFF_SIGNUP22_DECODED.get(name), {
    status: 200,
    headers: {
      "content-type": entry.type,
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer"
    }
  });
}
function renderLiffSignup22(config, nonce) {
  const asset = (name) => liffSignup22AssetUrl(name).replace(/&/g, "&amp;");
  const clientConfig = JSON.stringify(config).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>MY MMD \xB7 ${config.mode === "status" ? "MY STATUS" : "Membership"}</title><link rel="stylesheet" href="${asset("style.css")}"><link rel="stylesheet" href="${asset("mobile.css")}"></head><body><main class="phone-screen" data-mmd-app="2027" data-mode="${config.mode}" data-world="public" data-step="0"><div id="art"></div><section class="screen-body"><h3 id="heading">Membership</h3><p id="signup-status" role="status">\u0E01\u0E33\u0E25\u0E31\u0E07\u0E40\u0E1B\u0E34\u0E14\u0E2B\u0E19\u0E49\u0E32\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u2026</p><div id="signup-plans"></div><div id="signup-result" hidden></div></section></main><script defer src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script><script nonce="${nonce}">window.__SIGNUP22__=${clientConfig};</script><script nonce="${nonce}">${LIFF_SIGNUP22_CLIENT}</script></body></html>`;
}
function liffSignup22Dispatch(request, env = {}) {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") return null;
  const url2 = new URL(request.url);
  if (url2.searchParams.has(LIFF_SIGNUP22_ASSET_PARAM)) return liffSignup22AssetResponse(url2.searchParams.get(LIFF_SIGNUP22_ASSET_PARAM), method);
  const params = liffSignup22Params(url2);
  if (params.intent === "status" && params.view === "account_recovery") params.view = LIFF_SIGNUP22_ENTRIES.status;
  if (!Object.hasOwn(LIFF_SIGNUP22_ENTRIES, params.intent) || LIFF_SIGNUP22_ENTRIES[params.intent] !== params.view) return null;
  const assets = {};
  for (const name of Object.keys(LIFF_SIGNUP22_ASSETS)) assets[name] = liffSignup22AssetUrl(name);
  const config = {
    liffId: publicLiffId(env),
    mode: params.intent,
    entryView: params.view,
    entries: LIFF_SIGNUP22_ENTRIES,
    startEndpoint: "/member/api/liff/start",
    catalogEndpoint: "/member/api/liff/public-membership/catalog",
    privateCatalogEndpoint: "/member/api/liff/private-membership/catalog",
    renewalOfferEndpoint: "/member/api/liff/renewal/offer",
    membershipEndpoint: "/api/member/app/membership",
    statusUrl: "/member/liff?intent=status&view=overview",
    homeUrl: "/member/liff?intent=status",
    scenes: LIFF_SIGNUP22_SCENES,
    heroes: LIFF_SIGNUP22_HEROES,
    assets
  };
  const nonce = crypto.randomUUID().replace(/-/g, "");
  const html = renderLiffSignup22(config, nonce);
  return new Response(method === "HEAD" ? null : html, {
    status: 200,
    headers: shellHeaders({
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": `default-src 'self'; script-src 'self' https://static.line-scdn.net 'nonce-${nonce}'; connect-src 'self' https://api.line.me https://access.line.me; img-src 'self' data: https:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'; object-src 'none'`
    })
  });
}
