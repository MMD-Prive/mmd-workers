import { adminSurfaceCss } from "../../webflow/global/admin-night-surfaces.mjs";
import { usesMmsWorkspace } from "../../webflow/global/mms-workspace-theme-v1.mjs";

const night = `
@layer adminNight {
  :root {
    color-scheme:dark!important;
    --bg:#0e0e0f!important; --surface:#1c1c1f!important; --line:#514b40!important;
    --muted:#c8c4bb!important; --text:#f6f1e8!important; --gold:#e7c584!important;
    --orange:var(--gold)!important; --accent:var(--gold)!important;
  }
  body {font-family:system-ui,sans-serif}
  body,main,.shell,.ac-workspace,.ac-main { background:#0e0e0f!important; color:#f6f1e8!important }
  :is(article,section,aside,nav,header,footer,dialog,details,table,thead,tbody,tr,td,th,
    [class*="card"],[class*="panel"],[class*="sidebar"],[class*="rail"],[class*="hero"],
    [class*="sheet"],[class*="summary"],[class*="toolbar"],[class*="metric"],[class*="box"]) {
    background-color:#1c1c1f!important; background-image:none!important;
    color:#f6f1e8!important; border-color:#514b40!important; box-shadow:none!important;
  }
  :is(h1,h2,h3,h4,h5,h6,strong,label,p,small,span,summary,td,th) {
    color:inherit!important; -webkit-text-fill-color:currentColor!important;
  }
  :is(small,.muted,.hint,.note,[class*="subtitle"]) {color:#c8c4bb!important}
  :is(a, .eyebrow, .kicker, [class*="brand"]) {color:#ebcc91!important}
  :is(button,.btn,[role="button"],[role="tab"],.pill,.badge,[class*="chip"]) {
    color:#f4daa4!important; background:#292620!important; border-color:#8a7754!important;
  }
  :is(button.primary,.btn.primary,button[type="submit"],button:hover,[aria-current="page"],[aria-selected="true"],button.active) {
    color:#17130d!important; background:#e7c584!important;
  }
  :is(input,select,textarea,option) {color:#faf5eb!important; background:#121214!important; border-color:#857960!important}
  ::placeholder {color:#bcb6ab!important; opacity:1}
  :focus-visible {outline:2px solid #ffdb92!important;outline-offset:3px}
  :is([role="alert"],.error,.is-error) {color:#ffbab5!important;background:#382226!important}
  :is(.mast,.runtime,.stat,.stats,.lv7-loading,.mms-command,.mms-command-input,.action-grid,
    .ops-home,.empty,.desktop-nav,.mobile-nav,.section-head,.hero-copy,.global-notice,
    [class^="ac-"]:not(svg,path,a,button,span),[class^="mms-ops"],[class^="ops-"]) {
    background:#1c1c1f!important; color:#f6f1e8!important; border-color:#534d43!important;
  }
  :is(.stat,.runtime,.hero,.mast,.panel,.desktop-nav,.ac-main,.ac-header,.ac-sidebar) :is(div,p,span,b,strong,small,h1,h2,h3,h4) {
    color:inherit!important;-webkit-text-fill-color:currentColor!important;
  }
  :is(.ac-button,.ac-nav-link,.ac-room-link,.desktop-tab,.tab,.btn) {
    color:#ecd09a!important; background:#252322!important;border-color:#695b46!important;
  }
  :is(.ac-button-primary,.ac-nav-link[aria-current="page"],.desktop-tab.active,.tab.active) {
    background:#e7c584!important;color:#16130e!important;
  }
  .stat strong,.stat b,.eyebrow,.section-kicker{color:#eac887!important}
  #admin-console {
    --ac-ink:#f6f1e8;--ac-muted:#cbc7be;--ac-line:#59544b;--ac-soft:#242426;
    --ac-orange:#362f24;--ac-rust:#e7c584;--ac-focus:#ffdb92;
  }
  .ac-brand svg [fill="#20252B"],.ac-mobile-brand svg [fill="#20252B"] {fill:#f7e6c5}
  .ac-brand svg [fill="#60666E"],.ac-mobile-brand svg [fill="#60666E"] {fill:#ded5c3}
  #admin-console :is(.ac-staging-release__state,.ac-period-label,.ac-empty-icon,.ac-status-pill) {
    background:#352d22!important;color:#f3d6a2!important;
  }
  #admin-console .ac-metric dt {color:#d8d3c9!important}
  #admin-console :is(.ac-tool-icon,.ac-system-link,.ac-tool-link:hover,.ac-mobile-tools[open]>summary) {
    background:#292620!important;color:#f4daa4!important;border-color:#695b46!important;
  }
  #admin-console .ac-icon {color:inherit!important}
  #admin-console .ac-choice[aria-pressed=true] {border-color:#ebcc91!important;box-shadow:inset 0 0 0 1px #ebcc91!important}
  #admin-console .ac-breadcrumb [aria-current] {background:transparent!important;color:#f6f1e8!important}
  /* Keep standalone admin views on the same palette as the Console. */
  body .internal-admin-theme :is(div,li,dl,form,fieldset):is(.bg-white,.bg-card,.bg-surface,.bg-background):not([role=alert],.error,.is-error) {
    background-color:#1c1c1f!important;color:#f6f1e8!important;border-color:#514b40!important;
  }
  body .internal-admin-theme :is(div,li,dl,form,fieldset):is(.bg-surface-2,.bg-muted):not([role=alert],.error,.is-error) {background-color:#242426!important;color:#f6f1e8!important}
  body .internal-admin-theme :is(dt,.text-muted-foreground) {color:#d8d3c9!important}
  body .internal-admin-theme :is(button,[aria-current=page]) .text-muted-foreground {color:inherit!important}
  /* Standalone job boards use their own component tokens. */
  body .internal-admin-theme.control-room-theme {
    --background:#0e0e0f!important;--foreground:#f6f1e8!important;
    --surface:#1c1c1f!important;--surface-2:#242426!important;
    --muted-foreground:#d8d3c9!important;--border:#514b40!important;
    background-color:var(--background)!important;color:var(--foreground)!important;
  }
  #admin-model-schedule-panel .ams-card img {background-color:#242426!important}
  /* The native review page ships a light palette and explicit text fills.
     Keep these overrides inside the review root, including in Console frames. */
  #mmd-payment-review {
    --ink:#f6f1e8!important;--muted:#c8c4bb!important;--line:#514b40!important;
    --paper:#1c1c1f!important;--canvas:#0e0e0f!important;--gold:#e7c584!important;
    --dark:#292620!important;--green:#a8e5be!important;--amber:#f4daa4!important;--red:#ffbab5!important;
    background:var(--canvas)!important;color:var(--ink)!important;
  }
  #mmd-payment-review :where(*) {
    -webkit-text-fill-color:currentColor!important;
  }
  #mmd-payment-review :is(.pf-steps,.pf-picker,.pf-work,.pf-smart>div,.pf-amount,.pf-prechecks>div,
    .pf-change,.pf-change-review,.pf-ownkinds label,.pf-row,.pf-prejob) {
    background:var(--paper)!important;color:var(--ink)!important;border-color:var(--line)!important;
  }
  #mmd-payment-review :is(.pf-cap,.pf-avatar,.pf-welcomeicon,.pf-jobfacts,.pf-evidence,
    .pf-note,.pf-next,.pf-current,.pf-back,.pf-amount.pf-due,.pf-step b) {
    background:#242426!important;color:var(--ink)!important;border-color:var(--line)!important;
  }
  #mmd-payment-review .pf-searchwrap {background:#121214!important;color:var(--muted)!important;border-color:#857960!important}
  #mmd-payment-review :is(.pf-step,.pf-loading,.pf-empty,.pf-guide>div,.pf-smart span,.pf-icon,.pf-welcome>p,
    .pf-help,.pf-ref,.pf-fact small,.pf-changevalues small,.pf-row small,.pf-cap,.pf-summary) {color:var(--muted)!important}
  #mmd-payment-review :is(.pf-fact,.pf-amount strong,.pf-row strong,.pf-change-review label) {color:var(--ink)!important}
  #mmd-payment-review :is(.pf-kicker,.pf-rowamount,.pf-nextstep,.pf-pending,[data-pf-change-result]) {color:var(--gold)!important}
  #mmd-payment-review :is(.pf-step.is-current,.pf-row:hover,.pf-row[aria-pressed=true],.pf-ownkinds label:has(input:checked)) {
    background:#352d22!important;color:var(--amber)!important;border-color:var(--gold)!important;
  }
  #mmd-payment-review :is(.pf-step.is-current b,.pf-primary,.pf-filter[aria-pressed=true],.pf-btn[aria-pressed=true]) {
    background:var(--gold)!important;color:#17130d!important;border-color:var(--gold)!important;
  }
  #mmd-payment-review button:disabled {opacity:1!important;background:#242426!important;color:#bbb7af!important;border-color:#65615b!important}
  #mmd-payment-review :is(.pf-pickerhead,.pf-footer,.pf-guide>div,.pf-jobhead,.pf-step b,.pf-fact,.pf-check) {border-color:var(--line)!important}
  #mmd-payment-review :is(.pf-tag,.pf-notice) {background:#352d22!important;color:var(--amber)!important}
  #mmd-payment-review .pf-tag.waiting_proof {background:#242426!important;color:var(--muted)!important}
  #mmd-payment-review :is(.pf-tag.paid,.pf-receipt,.pf-step.is-done b) {background:#193328!important;color:var(--green)!important}
  #mmd-payment-review .pf-prechecks strong {color:var(--green)!important}
  #mmd-payment-review :is(.pf-tag.needs_review,.pf-tag.cancelled,[role=alert],.is-error) {background:#382226!important;color:var(--red)!important}
  /* Webflow uses anchors as well as buttons. Keep dark ink on selected gold controls. */
  #mmd-payment-review :is(.pf-btn:not(.pf-primary):not([aria-pressed=true]):not(:disabled),.pf-filter:not([aria-pressed=true]):not(:disabled)) {
    background:#292620!important;color:var(--amber)!important;border-color:#8a7754!important;
  }
  #mmd-payment-review .pf-nav {background:var(--paper)!important;border-color:var(--line)!important}
  #mmd-payment-review :is(.pf-step,.pf-current,.pf-delivery>div,.pf-amount.pf-due,.pf-prejob,.pf-change-review) {border-color:var(--line)!important}
  #mmd-payment-review :is(.pf-current>small,.pf-changevalues small,.pf-step small) {color:var(--muted)!important}
  #mmd-payment-review .pf-delivery>div {color:var(--ink)!important}
  #mmd-payment-review .pf-delivery .pf-pending {color:var(--amber)!important}
  #mmd-payment-review :is(.pf-primary,.pf-filter[aria-pressed=true],.pf-btn[aria-pressed=true]) :is(span,strong,small,.pf-icon) {color:inherit!important}
  #mmd-payment-review .pf-check input[type=checkbox] {accent-color:var(--gold)}
  #admin-console .ac-metric dd {color:#f3d6a2!important}
}`;
// The payment app renders its review sheet in a portal outside the workspace.
const paymentNight = `
@layer adminNight {
  html, body .internal-admin-theme, body [role="dialog"] {
    background:#0e0e0f!important; color:#f6f1e8!important;
  }
  body :is(.internal-admin-theme,[role="dialog"]) {
    --background:#0e0e0f!important;--foreground:#f6f1e8!important;--surface:#1c1c1f!important;
    --surface-2:#242426!important;--muted-foreground:#d8d3c9!important;--border:#514b40!important;
  }
  body .fixed.inset-0:has(> [role="dialog"]) {background:rgba(0,0,0,.38)!important}
  body :is(.internal-admin-theme,[role="dialog"]) :where(div,ul,ol,dl,li,form,fieldset):is(.bg-background,.bg-surface,.bg-surface-2,.bg-muted,.bg-card,.bg-white) {
    background:#1c1c1f!important;color:#f6f1e8!important;
  }
  body :is(.internal-admin-theme,[role="dialog"]) :is(dt,.text-muted-foreground) {
    color:#d8d3c9!important;-webkit-text-fill-color:currentColor!important;
  }
  body :is(.internal-admin-theme,[role="dialog"]) dd {
    color:#fff1d5!important;-webkit-text-fill-color:currentColor!important;
  }
  body :is(.internal-admin-theme,[role="dialog"]) :is(button,[aria-current="page"]) .text-muted-foreground {
    color:inherit!important;
  }
  body [role="dialog"] button[aria-pressed="true"] {
    background:#e7c584!important;color:#17130d!important;outline:2px solid #ffdb92;outline-offset:2px;
  }
  body [role="dialog"] button:disabled {
    opacity:1!important;background:#242426!important;color:#bbb7af!important;border-color:#65615b!important;
  }
  body :is(.internal-admin-theme,[role="dialog"]) [role="alert"] {
    background:#382226!important;color:#ffe2de!important;border-color:#de948d!important;
  }
  body :is(.internal-admin-theme,[role="dialog"]) [role="alert"] :is(ol,ul,li,li span,h4,p,summary) {
    color:#ffe2de!important;-webkit-text-fill-color:currentColor!important;
  }
  body [role="alert"] li::marker {color:#ffbab5!important}
}
`;

const loginCss = `
  .field .toggle{white-space:nowrap;min-width:68px;flex:none}
  .lane[data-lane="partner"].is-active {background:#ecf6ef;color:#143e2c;border-color:#6db58c}
  .lane[data-lane="partner"].is-active :is(strong,small,span){color:#143e2c}
  .partner-panel .go {background:#1b6142;color:#fff;border:1px solid #70bc92}
`;

// Apply after the shared workspace decorator so its navigation and branding survive.
export async function applyAdminNight(request, response) {
  const path = new URL(request.url).pathname;
  if (!/^\/internal\/(admin|ceo)(\/|$)/.test(path) || usesMmsWorkspace(path) ||
      !response.body || !/^text\/html\b/i.test(response.headers.get("content-type") || "")) {
    return response;
  }

  const login = /^\/internal\/admin\/login(?:\/session)?\/?$/.test(path);
  const payments = /^\/internal\/admin\/payments\/?$/.test(path) &&
    new URL(request.url).searchParams.get("mmd_worker_view") === "existing";
  let html = await response.text();
  const nonce = html.match(/<(?:script|style)\b[^>]*\bnonce=["']([a-zA-Z0-9+/_=-]+)["']/i)?.[1];
  if (login) {
    // Login owns its logo and palette.
    html = html.replace(/<script data-sigil-brand="v1"[^>]*>[\s\S]*?<\/script>/i, "");
  }
  // The Console keeps its structural layout in this style block.
  if (!html.includes('class="ac-page"')) {
    html = html.replace(/<style id="sigil-internal-silver-v1"[^>]*>[\s\S]*?<\/style>/gi, "");
  }
  html = html.replace(/<html\b[^>]*>/i, tag => tag
    .replace(/ data-(?:sigil-internal|sigil-ceo)-theme="[^"]*"/gi, "")
    .replace(/>$/, ' data-sigil-internal-theme="night-2027">'))
    .replace(/<\/head>/i, () => `<style id="night-2027"${nonce ? ` nonce="${nonce}"` : ""}>${login ? loginCss : night + adminSurfaceCss(path)}${payments ? paymentNight : ""}</style></head>`);

  const headers = new Headers(response.headers);
  for (const key of ["content-length", "content-encoding", "etag"]) headers.delete(key);
  headers.set("X-Sigil-Internal-Theme", "night-2027");
  return new Response(html, { status: response.status, statusText: response.statusText, headers });
}
