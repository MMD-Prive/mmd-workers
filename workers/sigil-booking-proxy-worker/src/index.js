/**
 * SIGIL Booking Canonical Proxy Worker
 *
 * Purpose:
 * - Keep /sigil/booking canonical on https://sigil.mmdbkk.com/sigil/booking
 * - Route the canonical page to the current Webflow page source
 * - Prevent the old/default SIGIL booking page from being served on the canonical host
 * - Redirect mmdbkk.com and www.mmdbkk.com front-gate requests to the canonical host
 * - Preserve only safe access/query params during front-gate redirects
 *
 * This worker owns page HTML only. It does not handle /api/sigil/*.
 */

export const WORKER_NAME = "sigil-booking-proxy-worker";
export const RUNTIME_VERSION = "20261023-sigil-booking-release-assets";
export const CANONICAL_HOST = "sigil.mmdbkk.com";
export const CANONICAL_PROTOCOL = "https:";
export const SIGIL_BOOKING_PATH = "/sigil/booking";
export const WEBFLOW_ORIGIN = "https://mmdprive.webflow.io";
export const WEBFLOW_BOOKING_PATH = "/sigil-booking-release";
export const WEBFLOW_LEGACY_BOOKING_PATH = "/sigil/booking";

export function isCloudReleaseEnabled(env = {}) {
  return String(env.SIGIL_BOOKING_CLOUD_RELEASE_ENABLED || "").trim().toLowerCase() === "true";
}

function selectedWebflowSource(env = {}) {
  const enabled = isCloudReleaseEnabled(env);
  return {
    path: enabled ? WEBFLOW_BOOKING_PATH : WEBFLOW_LEGACY_BOOKING_PATH,
    label: enabled ? "webflow-cloud-release" : "webflow-live",
    marker: enabled ? "sigil-booking-cloud-release" : "sigil-booking-legacy",
  };
}

export const FRONT_GATE_HOSTS = new Set(["mmdbkk.com", "www.mmdbkk.com"]);
export const CANONICAL_HOSTS = new Set([CANONICAL_HOST]);
export const SAFE_FRONT_GATE_PARAMS = new Set(["t", "code", "promo", "model_id", "request_id", "mode", "scope", "model", "service", "telegram", "booking_ref", "session_id"]);

export function normalizePath(pathname) {
  let path = pathname || "/";
  path = path.replace(/\/{2,}/g, "/");
  if (path.length > 1) path = path.replace(/\/+$/g, "");
  return path || "/";
}

export function isSigilBookingPath(url) {
  return normalizePath(url.pathname).toLowerCase() === SIGIL_BOOKING_PATH;
}

export function isCloudReleaseAssetPath(url) {
  // Only canonical-host assets are proxied; arbitrary Webflow paths are forbidden.
  return url.hostname.toLowerCase() === CANONICAL_HOST
    && url.pathname.startsWith(WEBFLOW_BOOKING_PATH + "/")
    && /^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:js|css|png|jpg|jpeg|webp|gif|svg|ico|woff|woff2|ttf|mp4|webm)$/i.test(url.pathname)
    && !url.pathname.includes("/../");
}

export function isFrontGateHost(url) {
  return FRONT_GATE_HOSTS.has(url.hostname.toLowerCase());
}

export function isCanonicalHost(url) {
  return CANONICAL_HOSTS.has(url.hostname.toLowerCase());
}

export function isSafePageMethod(request) {
  const method = request.method.toUpperCase();
  return method === "GET" || method === "HEAD";
}

export function canonicalBookingUrl(url) {
  const target = new URL(`${CANONICAL_PROTOCOL}//${CANONICAL_HOST}${SIGIL_BOOKING_PATH}`);

  for (const [key, value] of url.searchParams.entries()) {
    if (SAFE_FRONT_GATE_PARAMS.has(key)) target.searchParams.set(key, value);
  }

  return target;
}

function pageHeaders(extra = {}) {
  const headers = new Headers({
    "cache-control": "no-store, no-cache, must-revalidate, max-age=0",
    "x-mmd-worker": WORKER_NAME,
    "x-mmd-route-owner": WORKER_NAME,
    "x-mmd-page": "sigil-booking",
    "x-mmd-runtime-version": RUNTIME_VERSION,
    ...extra,
  });
  return headers;
}

function redirectToCanonical(url) {
  const target = canonicalBookingUrl(url);
  const response = Response.redirect(target.toString(), 302);
  const headers = pageHeaders({
    location: response.headers.get("location") || target.toString(),
    "x-mmd-redirect-reason": "canonical_sigil_host",
  });

  return new Response(null, {
    status: 302,
    statusText: "Found",
    headers,
  });
}

function withProxyHeaders(response, source, extra = {}) {
  const headers = new Headers(response.headers);

  for (const [key, value] of pageHeaders(extra).entries()) {
    headers.set(key, value);
  }

  headers.set("x-mmd-origin", WEBFLOW_ORIGIN);
  headers.set("x-mmd-booking-source", source.label);
  headers.set("x-mmd-page-source", `${WEBFLOW_ORIGIN}${source.path}`);
  headers.delete("content-length");

  return headers;
}

function injectPageMarkers(html, source) {
  const marker = `<meta name="mmd-page-owner" content="${WORKER_NAME}">
<meta name="mmd-page-source" content="mmdprive.webflow.io${source.path}">
<meta name="mmd-page-version" content="${source.marker}">`;

  if (html.includes("mmd-page-owner")) return html;
  if (html.includes("</head>")) return html.replace("</head>", `${marker}\n</head>`);
  return `${marker}\n${html}`;
}

async function fetchBookingFromWebflow(request, url, env) {
  const source = selectedWebflowSource(env);
  const upstream = new URL(`${WEBFLOW_ORIGIN}${source.path}`);
  upstream.search = url.search;

  const upstreamRequest = new Request(upstream.toString(), {
    method: "GET",
    headers: {
      accept: request.headers.get("accept") || "text/html,application/xhtml+xml",
      "accept-language": request.headers.get("accept-language") || "th,en;q=0.9",
      "user-agent": request.headers.get("user-agent") || WORKER_NAME,
    },
  });

  const upstreamResponse = await fetch(upstreamRequest);

  if (!upstreamResponse.ok) {
    return new Response("SIGIL Booking is temporarily unavailable.", {
      status: 502,
      headers: pageHeaders({
        "content-type": "text/plain; charset=utf-8",
        "x-mmd-origin": WEBFLOW_ORIGIN,
        "x-mmd-booking-error": "webflow_upstream_failed",
      }),
    });
  }

  const contentType = upstreamResponse.headers.get("content-type") || "";
  const headers = withProxyHeaders(upstreamResponse, source);

  if (!contentType.toLowerCase().includes("text/html")) {
    return new Response(request.method.toUpperCase() === "HEAD" ? null : upstreamResponse.body, {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers,
    });
  }

  // Keep navigation outside the booking app root so it survives step changes.
  const homeNav = '<nav aria-label="MY MMD"><a href="https://www.mmdbkk.com/my-mmd/home" style="display:inline-block;padding:12px 16px">← กลับหน้าหลัก MY MMD</a></nav>';
  const html = injectPageMarkers(await upstreamResponse.text(), source)
    .replace(/<body\b[^>]*>/i, opening => opening + homeNav);

  return new Response(request.method.toUpperCase() === "HEAD" ? null : html, {
    status: 200,
    headers,
  });
}

async function fetchCloudReleaseAsset(request, url) {
  const upstream = new URL(url.pathname + url.search, WEBFLOW_ORIGIN);
  const headers = new Headers({
    accept: request.headers.get("accept") || "*/*",
  });
  // Support normal browser asset revalidation and byte ranges.
  for (const key of ["range", "if-none-match", "if-modified-since"]) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }
  const response = await fetch(new Request(upstream.toString(), {
    method: request.method.toUpperCase(),
    headers,
    redirect: "manual",
  }));
  // A missing static file must not become the SPA HTML fallback or redirect
  // the browser to a different origin. Preserve 304 revalidation responses.
  if ((response.status >= 300 && response.status < 400 && response.status !== 304)
      || /text\/html/i.test(response.headers.get("content-type") || "")) {
    return new Response(null, {
      status: 502,
      headers: pageHeaders({ "x-mmd-booking-error": "invalid_release_asset" }),
    });
  }
  const out = new Headers(response.headers);
  out.delete("set-cookie");
  out.set("x-mmd-route-owner", WORKER_NAME);
  out.set("x-mmd-booking-source", "webflow-cloud-release");
  out.set("x-mmd-runtime-version", RUNTIME_VERSION);
  out.set("x-content-type-options", "nosniff");
  out.delete("content-length");
  return new Response(request.method.toUpperCase() === "HEAD" ? null : response.body, {
    status: response.status,
    headers: out,
  });
}

function methodNotAllowed() {
  return new Response(JSON.stringify({ ok: false, error: "METHOD_NOT_ALLOWED" }), {
    status: 405,
    headers: pageHeaders({
      "content-type": "application/json; charset=utf-8",
      allow: "GET, HEAD, OPTIONS",
    }),
  });
}

function notFound(url) {
  return new Response(JSON.stringify({ ok: false, error: "NOT_FOUND", path: url.pathname }), {
    status: 404,
    headers: pageHeaders({ "content-type": "application/json; charset=utf-8" }),
  });
}

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);

    if (request.method.toUpperCase() === "OPTIONS") {
      return new Response(null, { status: 204, headers: pageHeaders({ allow: "GET, HEAD, OPTIONS" }) });
    }

    if (isCloudReleaseAssetPath(url)) {
      if (!isCloudReleaseEnabled(env)) return notFound(url);
      if (!isSafePageMethod(request)) return methodNotAllowed();
      return fetchCloudReleaseAsset(request, url);
    }
    if (!isSigilBookingPath(url)) return notFound(url);
    if (!isSafePageMethod(request)) return methodNotAllowed();

    if (isFrontGateHost(url)) return redirectToCanonical(url);
    if (isCanonicalHost(url)) return fetchBookingFromWebflow(request, url, env);

    return notFound(url);
  },
};
