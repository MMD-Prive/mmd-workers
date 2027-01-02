import { R5_ASSET_MANIFEST } from "./r5-assets-manifest.js";

export const R5_FOLD_ROOT = "/sigil/model/console/fold";
export const R5_ASSET_PREFIX = "/sigil/model/console/r5-assets/";
export const R5_FOLD_CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'";

export function isR5FoldPath(path, foldRoot = R5_FOLD_ROOT) {
  return [foldRoot, foldRoot + "/job", foldRoot + "/tart"].includes(path.replace(/\/+$/, ""));
}

const escape = value => String(value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
export function renderR5Shell({ foldRoot = R5_FOLD_ROOT, assetPrefix = R5_ASSET_PREFIX, loginPath = "/sigil/model/login", accountRoot = "/sigil/model/dashboard", jobBoardPath = "" } = {}) {
  return '<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>MY MODEL</title>' +
    '<link rel="stylesheet" href="' + escape(assetPrefix) + 'r5-home.css"><link rel="stylesheet" href="' + escape(assetPrefix) + 'r5-worker.css"></head>' +
    '<body data-fold-world="neutral"><main class="model-v1-app qa-r5" data-r5-fold-shell data-r5-fold-root="' + escape(foldRoot) + '" data-r5-assets-prefix="' + escape(assetPrefix) + '" data-r5-login-path="' + escape(loginPath) + '" data-r5-account-root="' + escape(accountRoot) + '"' + (jobBoardPath ? ' data-r5-job-board-path="' + escape(jobBoardPath) + '"' : '') + '>' +
    '<div class="neutral"><h1>MY MODEL</h1><p role="status">กำลังตรวจสอบข้อมูลของคุณ…</p><noscript>เปิด JavaScript เพื่อเข้าสู่ MY MODEL</noscript></div></main>' +
    '<nav hidden data-model-guide style="text-align:center;padding:10px;background:#151b23;font:14px system-ui"><a style="color:#eee1c9" rel="noreferrer" href="/v1/model/profile/job-day-guide/model">MY MODEL GUIDE ↗</a></nav><script defer src="/v1/model/profile/job-day-guide/link.js"></script>' +
    '<script type="module" src="' + escape(assetPrefix) + 'r5-fold-runtime.js"></script></body></html>';
}

export function r5ShellResponse(method, options) {
  return new Response(method === "HEAD" ? null : renderR5Shell(options), { headers: {
    "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store",
    "content-security-policy": R5_FOLD_CSP, "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff", "x-mmd-page": "my-model-r5-fold",
  }});
}

// Immutable original r5 assets. The binding contains no identity or session data.
export async function serveR5Asset(request, env, { assetPrefix = R5_ASSET_PREFIX } = {}) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(assetPrefix)) return null;
  const name = url.pathname.slice(assetPrefix.length);
  const asset = Object.hasOwn(R5_ASSET_MANIFEST, name) ? R5_ASSET_MANIFEST[name] : null;
  const fail = status => new Response(null, { status, headers: { "cache-control": "no-store" } });
  if (!asset) return fail(404);
  if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  if (!env?.MODEL_R5_ASSETS?.get) return fail(503);
  let bytes;
  try { bytes = await env.MODEL_R5_ASSETS.get(asset.key, { type: "arrayBuffer" }); }
  catch { return fail(503); }
  if (!bytes) return fail(503);
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");
  if (hash !== asset.sha256) return fail(503);
  const etag = '"' + asset.sha256 + (name.endsWith(".css") ? "-" + encodeURIComponent(assetPrefix) : "") + '"';
  const headers = {
    "content-type": asset.contentType,
    "cache-control": "public, max-age=300, must-revalidate",
    "x-content-type-options": "nosniff", "etag": etag,
    "x-mmd-r5-source-sha256": asset.sha256,
  };
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  // Preserve source CSS and resolve its existing absolute resource references
  // at the deployed route, including the isolated staging route.
  const body = name.endsWith(".css") ? new TextDecoder().decode(bytes)
    .replaceAll("/assets/", assetPrefix)
    .replaceAll("/sigil/model/dashboard-assets/", assetPrefix) : bytes;
  return new Response(request.method === "HEAD" ? null : body, { headers });
}
