import { R5_CONSOLE_ORIGINAL_HTML, R5_CONSOLE_SOURCE_RECEIPT } from "./artifacts/r5-console-original.js";
import { MODEL_HELP_EMBED } from "./model-help-client.js";
import { R5_FOLD_ROOT, R5_ASSET_PREFIX } from "./r5-routes.js";

// The archived, operational Console already has the approved r5 skin. Serve
// its complete document: the Fold preview intentionally strips controllers.
export const R5_CONSOLE_CSP = "default-src 'none'; script-src 'self' 'unsafe-inline' https://ajax.googleapis.com https://cdn.prod.website-files.com https://cdn.jsdelivr.net https://d3e54v103j8qbb.cloudfront.net https://smartarget.online; style-src 'self' 'unsafe-inline' https://cdn.prod.website-files.com https://fonts.googleapis.com; img-src 'self' data: blob: https:; font-src 'self' https://fonts.gstatic.com https://cdn.prod.website-files.com; connect-src 'self'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'";
const HOSTS = new Set(["mmdbkk.com", "www.mmdbkk.com"]);
const escape = value => String(value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const safePath = value => typeof value === "string" && /^\/[A-Za-z0-9/_-]+$/.test(value) && !value.includes("//");
let verified;

export function isR5ConsolePath(path, foldRoot = R5_FOLD_ROOT) {
  return typeof path === "string" && path.replace(/\/+$/, "") === foldRoot + "/job";
}

function fail(status, error, method) {
  return new Response(method === "HEAD" ? null : JSON.stringify({ ok: false, error }), {
    status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store",
      ...(status === 405 ? { allow: "GET, HEAD" } : {}) },
  });
}

function replaceOnce(html, before, after) {
  if (html.split(before).length !== 2) throw new Error("Console source seam changed");
  return html.replace(before, after);
}

export async function r5ConsoleResponse(request, {
  foldRoot = R5_FOLD_ROOT, assetPrefix = R5_ASSET_PREFIX,
  loginPath = "/sigil/model/login", accountRoot = "/sigil/model/dashboard",
} = {}) {
  const url = new URL(request.url);
  if (!isR5ConsolePath(url.pathname, foldRoot)) return null;
  if (!HOSTS.has(url.hostname) || url.protocol !== "https:") return fail(404, "not_found", request.method);
  if (!["GET", "HEAD"].includes(request.method)) return fail(405, "method_not_allowed", request.method);
  if (![foldRoot, assetPrefix, loginPath, accountRoot].every(safePath) || !assetPrefix.endsWith("/")) {
    return fail(503, "console_unavailable", request.method);
  }
  const params = url.searchParams;
  const sessionId = params.get("session_id");
  const lang = params.get("lang") || "th";
  if (params.getAll("session_id").length > 1 || params.getAll("lang").length > 1 ||
      (params.has("session_id") && !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(sessionId || "")) ||
      (params.has("lang") && !["th", "en", "zh"].includes(params.get("lang")))) {
    return fail(400, "invalid_console_context", request.method);
  }
  verified ??= crypto.subtle.digest("SHA-256", new TextEncoder().encode(R5_CONSOLE_ORIGINAL_HTML)).then(
    digest => Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("") === R5_CONSOLE_SOURCE_RECEIPT.sha256,
    () => false,
  );
  if (!await verified) return fail(503, "console_unavailable", request.method);

  let html;
  try {
    html = R5_CONSOLE_ORIGINAL_HTML;
    // Scope existing asset dependencies, without editing their locked bytes.
    html = html.replaceAll("/sigil/model/dashboard-assets/fold-ui.css", assetPrefix + "r5-console-fold.css")
      .replaceAll("/sigil/model/dashboard-assets/console-r4.css", assetPrefix + "r5-console.css")
      .replaceAll("/sigil/model/dashboard-assets/console-r4.js", assetPrefix + "r5-console-labels.js")
      .replaceAll("/sigil/model/dashboard-assets/", assetPrefix);
    // Keep the skin during loading/empty/error. Neutral is presentation only;
    // no lane, identity, permission or portrait is inferred for these states.
    html = replaceOnce(html, 'id="sigil-model-console-v3"', 'id="sigil-model-console-v3" data-r5-operational-console="1" data-fold-side="neutral"');
    html = replaceOnce(html, "delete root.dataset.foldSide;", 'root.dataset.foldSide = "neutral";');
    html = replaceOnce(html, 'delete card.closest("#sigil-model-console-v3").dataset.foldSide;', 'card.closest("#sigil-model-console-v3").dataset.foldSide = "neutral";');
    const current = "/v1/model/session/current" + (sessionId ? "?session_id=" + encodeURIComponent(sessionId) : "");
    html = replaceOnce(html, 'data-current-endpoint="/v1/model/session/current"', 'data-current-endpoint="' + escape(current) + '"');
    // Rewrite known UI literals only. Canonical API endpoints and the original
    // controller tail remain intact, including allowed_actions and POST gates.
    for (const [from, to] of [
      ["/sigil/model/dashboard/jobs", accountRoot + "/jobs"],
      ["/sigil/model/dashboard/more", accountRoot + "/more"],
      ["/sigil/model/dashboard", foldRoot],
    ]) {
      for (const quote of ['"', "'"]) {
        html = html.replaceAll(quote + from + quote, quote + to + "?lang=" + lang + quote);
      }
    }
    const recovery = new URL(loginPath, url.origin);
    recovery.searchParams.set("return_to", "console");
    if (sessionId) recovery.searchParams.set("session_id", sessionId);
    recovery.searchParams.set("lang", lang);
    html = replaceOnce(html, 'new URL("https://miniapp.line.me/2010864854-N34SgCqq/")',
      "new URL(" + JSON.stringify(recovery.href) + ")");
    // CSS in the original footer can arrive after inline scripts. Preload its
    // same URL in the head so the first rendered state uses the restored skin.
    html = replaceOnce(html, "</head>", '<link rel="stylesheet" href="' + escape(assetPrefix) + 'r5-console.css">' +
      '<style id="r5-console-state-visibility">#sigil-model-console-v3#sigil-model-console-v3[data-fold-side] [data-view]:is([hidden],.smcv3-hidden){display:none!important}</style></head>');
    // A late POST response in the archived controller can trigger another GET.
    // Detach its view when leaving and obtain fresh state on BFCache return;
    // never replay an action, keep a stale job visible or change its handler.
    // The help button is separate from the archived controller and survives its errors.
    html = html.replace("</body>", () => MODEL_HELP_EMBED + "</body>");
    html = replaceOnce(html, "</body>", '<script id="r5-console-lifecycle">(()=>{"use strict";const root=document.getElementById("sigil-model-console-v3");if(!root)return;let left=false;window.addEventListener("pagehide",()=>{left=true;(root.querySelector("[data-view=work]")||root)._mmdTravel?.destroy();root.replaceChildren();root.remove()});window.addEventListener("pageshow",event=>{if(event.persisted&&left)window.location.reload()})})();</script></body>');
  } catch {
    return fail(503, "console_unavailable", request.method);
  }
  return new Response(request.method === "HEAD" ? null : html, { headers: {
    "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store",
    "content-security-policy": R5_CONSOLE_CSP, "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff", "x-mmd-page": "my-model-r5-console",
    "x-mmd-r5-console-source-sha256": R5_CONSOLE_SOURCE_RECEIPT.sha256,
  }});
}
