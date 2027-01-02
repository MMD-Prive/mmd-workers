// Shared by Worker HTML and the pinned Webflow loader. Only named Admin views opt in.
const views = new Set([
  'dashboard', 'console', 'calendar', 'control-room', 'kenji', 'kenji-knowledge',
  'my-mmd/recovery', 'compcards', 'applications', 'customer-data', 'jobs/all',
  'jobs/create-job', 'studio', 'studio/upload', 'studio/review', 'studio/model-preview',
  'studio/care-back', 'drive', 'telegram-brief', 'model-applications'
]);

export function adminSurfaceCss(pathname) {
  const view = pathname.replace(/\/+$/, '').slice('/internal/admin/'.length);
  if (!pathname.startsWith('/internal/admin/')) return '';
  const palette = lightViews.has(view) || warmViews.has(view);
  if (!views.has(view) && !palette && !Object.hasOwn(byView, view)) return '';
  const base = views.has(view) || palette ? surfaces : '';
  return '@layer adminNight {' + base + (view === 'model-applications' ? applications : '')
    + (palette ? dashboardPanels + dashboardControls : '') + (byView[view] || '') + '}';
}

const surfaces = `
  body :is(#adm27,#studioFlow,#sigil-telegram-brief,#mmdCareBackV2,.mmd-studio-drive,.c360,.internal-admin-theme)
    :is(a:not([class]),.tb-link,.sf-kicker,.tb-small,.tb-top,.adm27-link) {color:#ebcc91!important}
  body :is(.mmd-studio-drive__panel,.mmd-studio-drive__empty,.adm27-brief,.adm27-summary,.adm27-routecard,.adm27-focus,.tb-panel,.sf-panel,.mcb-note) {
    background:#1c1c1f!important;color:#f6f1e8!important;border-color:#514b40!important;
  }
  @media(max-width:600px) {
    #sigil-telegram-brief .tb-nav {display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:6px!important}
    #sigil-telegram-brief .tb-nav a {min-width:0!important;white-space:normal!important;overflow-wrap:anywhere!important;padding:8px!important;gap:6px!important}
  }
  #sigil-telegram-brief :is(.tb-avatar,.tb-hero-visual) {background:#242426!important}
  #sigil-telegram-brief .tb-app .tb-hero-copy {background:transparent!important}
  body :is(#studioFlow,#sigil-telegram-brief,#adm27,.c360,.internal-admin-theme,.mmd-studio-drive) :is(a,button,input,select,textarea,option,.sf-button) {
    -webkit-text-fill-color:currentColor!important;
  }
  #studioFlow :is(button,input,select,textarea):disabled {
    opacity:1!important;color:#d8d3c9!important;background:#242426!important;
  }
  #studioFlow {
    --sf-ink:#f6f1e8!important;--sf-muted:#d8d3c9!important;--sf-line:#514b40!important;
    --sf-paper:#1c1c1f!important;--sf-soft:#242426!important;--sf-orange:#352d22!important;
    --sf-orange-dark:#f4daa4!important;--sf-success:#a8e5be!important;--sf-error:#ffbab5!important;
    color-scheme:dark!important;
  }
  #sigil-telegram-brief :is(.tb-rail,.tb-hero,.tb-hero-copy,.tb-lead,.tb-top,.tb-rule-grid>*,.tb-metrics>*,.tb-lanes>*) {
    background:#242426!important;color:#f6f1e8!important;border-color:#514b40!important;
  }
  #sigil-telegram-brief :is(.tb-hero,.tb-rail)::before {background:none!important}
  #studioFlow .sf-status[data-state=error] {background:#382226!important;color:#ffbab5!important}
  #studioFlow .sf-status[data-state=success] {background:#193328!important;color:#a8e5be!important}
  #studioFlow .sf-step:is([aria-current=step],.is-current) {background:#352d22!important;color:#f4daa4!important;border-color:#e7c584!important}
  html:root, html body, body .internal-admin-theme {
    color-scheme:dark!important; background-color:#0e0e0f!important;color:#f6f1e8!important;
    --background:#0e0e0f!important;--foreground:#f6f1e8!important;--surface:#1c1c1f!important;
    --surface-2:#242426!important;--muted-foreground:#d8d3c9!important;--border:#514b40!important;
  }
  :is(#adm27,#studioFlow,#sigil-telegram-brief,#mmdCareBackV2,.mmd-studio-drive,.c360) {
    --ink:#f6f1e8!important;--muted:#c8c4bb!important;--line:#514b40!important;
    --paper:#1c1c1f!important;--canvas:#0e0e0f!important;
    background:#0e0e0f!important;color:#f6f1e8!important;
  }
  body :is(.internal-admin-theme,.wrap,#adm27,#studioFlow,#sigil-telegram-brief,#mmdCareBackV2,.mmd-studio-drive,.c360)
    :is(header,main,nav,section,article,aside,form,.bg-white,.bg-background,.bg-surface,.bg-card,
      .tb-app,.tb-answer,.tb-question,.tb-lane,.tb-metrics,.tb-control,.sf-preview,.sf-details-body,
      .mcb-note,.adm27-card,.adm27-row,.adm27-quick):not([role=alert],.error,.is-error) {
    background-color:#1c1c1f!important;color:#f6f1e8!important;border-color:#514b40!important;
  }
  body :is(.md-search,.sf-status,.sf-empty,.mmd-studio-drive__empty,.tb-note,.tb-status,.tb-handoff,.tb-feedback,.mcb-note) {
    background:#242426!important;color:#e5dfd4!important;border-color:#514b40!important;
  }
  body :is(.calv5__sys,.sf-lead,.sf-hint,.sf-empty,.tb-small,.tb-rail-subtitle,.tb-rail-note,
    .adm27-sub,.adm27-footnote,.adm27-truth,.adm27-empty,.ac-period-label,.ac-metric dt) {
    color:#d8d3c9!important;-webkit-text-fill-color:currentColor!important;
  }
  body :is(#adm27,#studioFlow,#sigil-telegram-brief,#mmdCareBackV2,.mmd-studio-drive,.c360)
    :is(h1,h2,h3,h4,p,label,small,span,b,strong,dt,dd):not([role=alert],.error,.is-error,.tb-tag,.tb-brand-mark,.sf-step-num,.sf-status,.sf-empty) {
    color:inherit!important;-webkit-text-fill-color:currentColor!important;
  }
  html body :is(input:not([type=checkbox],[type=radio],[type=range],[type=color],[type=submit],[type=button]),select,textarea,option) {
    background-color:#121214!important;color:#faf5eb!important;border-color:#857960!important;
  }
  body :is(input,textarea)::placeholder {color:#bcb6ab!important;opacity:1}
  body :is(.mqa__link,body:has(#results) button,.internal-admin-theme a:not([class]),.internal-admin-theme a.bg-white,.internal-admin-theme a.bg-surface,.rc-skip,.mah-skip,.sf-step,.sf-step-num,.sf-button,.tb-brand-mark,.tb-tag,.tb-link,.tb-btn,
    .adm27-link,.adm27-btn,.adm27-refresh,.mmd-studio-drive a,.internal-admin-theme a.block,.wrap>.top a,
    #sigil-telegram-brief a,#sigil-telegram-brief button,#adm27 button,#studioFlow button,.c360 button,
    .card.step button,.internal-admin-theme button):not([aria-current=page],[aria-selected=true],[aria-pressed=true],.active,.primary,[type=submit],.error,.danger) {
    background:#292620!important;color:#f4daa4!important;border-color:#8a7754!important;
  }
  body :is(#adm27,#studioFlow,#sigil-telegram-brief,.c360,.internal-admin-theme,.card.step)
    :is(button.primary,button[type=submit],button.active,.sf-button-primary,.sf-step.w--current,[aria-current=page],[aria-pressed=true],[aria-selected=true]):not(:disabled) {
    color:#17130d!important;background:#e7c584!important;border-color:#e7c584!important;
  }
  body :is(#adm27,#studioFlow,#sigil-telegram-brief,.c360,.internal-admin-theme,.card.step) button:disabled {
    opacity:1!important;background:#242426!important;color:#bbb7af!important;border-color:#65615b!important;
  }
  body :is(.internal-admin-theme,.card.step) :is(button,a.block) :is(span,small,strong,.text-muted-foreground) {color:inherit!important}
  body :is(.internal-admin-theme,.card.step,#adm27,#studioFlow,#sigil-telegram-brief) :is(.error,.is-error,[role=alert]) {
    background:#382226!important;color:#ffbab5!important;
  }
`;

const applications = `
  main.wrap :is(.chips,.queue-nav) {background:transparent!important}
  main.wrap .queue-card {box-sizing:border-box}
  main.wrap .queue-card .muted {color:#d8d3c9!important}
  main.wrap {--panel:#1c1c1f;--panel2:#242426;--muted:#d8d3c9;--accent:#e7c584}
  main.wrap .queue-card .q {color:#f6f1e8!important}
  main.wrap .queue-card .eyebrow {color:#ebcc91!important}
  main.wrap .queue-card .btn.reject, #actions .btn.reject {background:#382226!important;color:#ffbab5!important}
  #actions .btn.approve {background:#e7c584!important;color:#17130d!important}
  /* A long application ID must not set the minimum width of the grid track. */
  main.wrap :is(.queue-card,.q,.top>div,.queue-controls,.chips,.chip,.travel-card,.doc) {
    min-width:0!important;max-width:100%!important;overflow-wrap:anywhere!important;
  }
  @media(max-width:760px) {
    main.wrap :is(.queue,.hero) {grid-template-columns:minmax(0,1fr)!important}
    main.wrap :is(.top,.queue-controls,.doc,.travel-save) {flex-wrap:wrap!important}
    main.wrap :is(.queue-controls .btn,.chip), #actions .btn {
      min-width:0;white-space:normal;overflow-wrap:anywhere;line-height:1.45;
    }
    #actions .btn {flex:1 1 9rem}
  }
`;

const warmViews = new Set(['sitemap','membership-access','my-mmd/your-request']);
const lightViews = new Set(['control-room','jobs/create-job','jobs/create-session','jobs/job-board','customer-data','member-intelligence']);

const dashboardPanels = `
  html:root, html body, html body :is(main,.internal-admin-theme,.mmd-cs-v14,.c360,#mmd-cj-split-v1) {
    background:#0e0e0f!important;color:#f6f1e8!important;color-scheme:dark!important;
    --bg:#0e0e0f!important;--paper:#1c1c1f!important;--card:#1c1c1f!important;--panel:#1c1c1f!important;
    --ink:#f6f1e8!important;--text:#f6f1e8!important;--muted:#d8d3c9!important;--line:#514b40!important;
  }
  html body :is(header,nav,section,article,aside,fieldset,.card,.panel,.mi-panel,.mi-hero,.internal-sitemap__panel,.internal-sitemap__controls,.sigil-floating,details>summary,.bg-white,.bg-card,.bg-surface,.bg-background,
    [class$="__topbar"],[class$="__hero"],[class$="__shell"],[class$="__section"],[class$="__panel"],[class$="__card"],[class$="__summaryCard"],[class$="__pickedCard"],[class$="__dock"],[class$="__toolbar"],[class$="__kenji"],.mmd-cs-v14__pickedBody,.mmd-cs-v14__flowPills>*,[class*="__kenji"]:not(a,button,span),.mi-hero,.mi-search,.mi-result,.mi-card,.mi-empty,.mi-status,.cr4__panel,.box,.step,table,th,td,.internal-sitemap__panel pre):not([role=alert],.error,.danger,[aria-selected=true],[aria-current=page]) {
    background:#1c1c1f!important;color:#f6f1e8!important;border-color:#514b40!important;
  }
`;

const dashboardControls = `
  html body :is(p,li,span,b,strong,td,th,dd,dt,.text-foreground):not(.error,.danger,.success,.badge,[role=alert],[role=status]) {color:inherit!important;-webkit-text-fill-color:currentColor!important}
  html body :is(h1,h2,h3,h4,legend,label,dt,dd,.mi-title,.mmd-cs-v14__kenjiEyebrow,.text-foreground) {
    color:#f6f1e8!important;-webkit-text-fill-color:currentColor!important;
  }
  html body :is(small,.muted,.hint,.text-muted-foreground,.subtitle,.mi-sub,.meta) {
    color:#d8d3c9!important;-webkit-text-fill-color:currentColor!important;
  }
  html body :is(a,summary) {color:#ebcc91!important;-webkit-text-fill-color:currentColor!important}
  html body :is(button,.btn,.mmd-cs-v14__kenjiBtn,[role=button],a.bg-white,a.bg-surface,.internal-sitemap__btn):not(.danger,.error,[role=alert],[aria-pressed=true],[aria-current=page],[aria-selected=true],.active,.primary,[type=submit],:disabled) {
    background:#292620!important;color:#f4daa4!important;border-color:#8a7754!important;
  }
  html body :is(button,a,[role=button],.mmd-cs-v14__flowPills>*):is(.primary,[type=submit],.active,[aria-current=page],[aria-pressed=true],[aria-selected=true]):not(.danger,.error,:disabled) {
    background:#e7c584!important;color:#17130d!important;border-color:#e7c584!important;
  }
  html body :is(button,a,[role=button]) :is(span,strong,small,b,.text-muted-foreground) {color:inherit!important;-webkit-text-fill-color:currentColor!important}
  html body :is(button,input,textarea,select):disabled {color:#bbb7af!important;background-color:#242426!important;opacity:1!important}
  html body :is(.error,.danger,[role=alert]) {background:#382226!important;color:#ffbab5!important}
  html body :is(button,a,input,textarea,select,summary):focus-visible {outline:2px solid #e7c584!important;outline-offset:2px}
`;

const byView = {
  partners: `
    html body main article :is(ul,li) {min-width:0;overflow-wrap:anywhere!important;white-space:normal!important}
  `,
  console: `
    html body .ac-page dt,html body dl dt {color:#d8d3c9!important;-webkit-text-fill-color:currentColor!important}
  `,
  compcards: `
    html body .md-range legend {color:#d8d3c9!important;-webkit-text-fill-color:currentColor!important}
    body main>.row {display:flex;flex-wrap:wrap!important;min-width:0}
    body main>.row>* {min-width:0;overflow-wrap:anywhere}
    body main>.row a {max-width:100%;box-sizing:border-box;white-space:normal!important;overflow-wrap:anywhere}
  `,
  'studio/review': `
    html body #studioFlow fieldset legend, html body fieldset legend {color:#d8d3c9!important;-webkit-text-fill-color:currentColor!important}
  `,
  'telegram-brief': `
    html body #sigil-telegram-brief details summary {color:#f4daa4!important;-webkit-text-fill-color:currentColor!important}
  `,
  'jobs/create-session': `
    html body .mmd-cs-v14__pickedBody {min-width:0;overflow-wrap:anywhere}
    @media(max-width:600px){
      html body .mmd-cs-v14__flowPills {display:flex!important;flex-wrap:wrap!important;gap:6px!important}
      html body .mmd-cs-v14__flowPills>* {min-width:0;max-width:100%;white-space:normal!important}
    }
  `
};
