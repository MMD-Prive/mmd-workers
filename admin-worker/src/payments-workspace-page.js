import { PAYMENTS_WORKSPACE_HTML } from "./payments-workspace-page.generated.js";

// The payments page designed in Webflow, served from this repository behind the admin login.
// Reading the live Webflow page instead would run its site-wide third-party scripts with an
// admin session. Pages that only the earlier home has stay reachable through these links.
export function wantsPaymentsWorkspace(url) {
  const { pathname, searchParams: query } = new URL(url);
  return pathname.replace(/\/+$/, "") === "/internal/admin/payments" && !query.has("mmd_worker_view") && !query.has("view") && !query.has("proof_id");
}

const FONT = "https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/";
const face = (file, weight) => `@font-face{font-family:"LINE Seed Sans TH";src:url("${FONT}${file}") format("woff2");font-weight:${weight};font-display:swap}`;
const PAGE = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><title>รับเงิน · ยืนยันงาน</title><style>${face("6a619dd598baf067153fd1cc_LINESeedSansTH_W_Rg.woff2", 400)}${face("6a619dd4dc8d84b48cc84959_LINESeedSansTH_W_Bd.woff2", 700)}body{margin:0}</style></head><body>${PAYMENTS_WORKSPACE_HTML}</body></html>`;

export function handlePaymentsWorkspacePage(request) {
  return new Response(request.method === "HEAD" ? null : PAGE, { headers: {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store, private",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data: blob: https:; font-src https://cdn.prod.website-files.com; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
    "x-robots-tag": "noindex, nofollow",
    "x-mmd-route-owner": "admin-worker-payments-workspace",
  } });
}
