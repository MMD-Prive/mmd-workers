export const ORIGINAL_R5_ROOT = "/sigil/model/console/fold";
export const ORIGINAL_R5_PAGES = Object.freeze(["", "availability", "jobs", "more", "my-card", "photos", "profile", "support"]);
export const ORIGINAL_R5_CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'";
const escape = value => String(value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

export function isOriginalR5Path(path, root = ORIGINAL_R5_ROOT) {
  const normalized = path.replace(/\/+$/, "");
  return ORIGINAL_R5_PAGES.some(page => normalized === root + (page ? "/" + page : ""));
}

export function renderOriginalR5Shell({ root = ORIGINAL_R5_ROOT, assets = "/sigil/model/console/r5-assets/" } = {}) {
  return '<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>MY MODEL</title>' +
    '<link rel="stylesheet" href="' + escape(assets) + 'r5-original.css"></head><body>' +
    '<div id="root" data-r5-original-root="' + escape(root) + '" data-r5-original-assets="' + escape(assets) + '"></div>' +
    '<noscript>เปิด JavaScript เพื่อเข้าสู่ MY MODEL</noscript>' +
    '<script type="module" src="' + escape(assets) + 'r5-original-app.js"></script></body></html>';
}

export function originalR5Response(method, options) {
  return new Response(method === "HEAD" ? null : renderOriginalR5Shell(options), { headers: {
    "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store",
    "content-security-policy": ORIGINAL_R5_CSP, "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff", "x-mmd-page": "my-model-r5-original",
  }});
}
