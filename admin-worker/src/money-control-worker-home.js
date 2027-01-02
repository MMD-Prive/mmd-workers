import { handlePaymentsWorkspacePage, wantsPaymentsWorkspace } from "./payments-workspace-page.js";
import { slipLabels } from "../../shared/payment-proof-ops-summary.mjs";
import { PAYMENT_JOB_SUGGESTIONS_SCRIPT } from "./payment-job-suggestions.mjs";
import { heldDocumentNavigation, renderHeldDocumentPage } from './held-document-review-ui.js';
// Payment authority remains payments-worker; this view only displays evidence and submits existing review actions.
const PAGE = `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="robots" content="noindex,nofollow">
  <title>Money Control · MMD</title>
  <style>
    button,input,select,textarea{font:inherit}h1,h2,h3{font-weight:700}body{font-synthesis:none}
    @font-face{font-family:"LINE Seed Sans TH";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd598baf067153fd1cc_LINESeedSansTH_W_Rg.woff2") format("woff2");font-style:normal;font-weight:400;font-display:swap}
    @font-face{font-family:"LINE Seed Sans TH";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd4dc8d84b48cc84959_LINESeedSansTH_W_Bd.woff2") format("woff2");font-style:normal;font-weight:700;font-display:swap}
    @font-face{font-family:"LINE Seed Sans TH";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd5cdf166a1e9e45b98_LINESeedSansTH_W_XBd.woff2") format("woff2");font-style:normal;font-weight:800;font-display:swap}
    :root{color-scheme:light;--ink:#26332c;--muted:#68756b;--line:#dce4da;--paper:#f7f9f5;--white:#fff;--green:#31563c;--gold:#b89550;--warn:#805c1f;--bad:#8c3e37}
    *{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.5 "LINE Seed Sans TH","Noto Sans Thai",system-ui,sans-serif}
    button,input,select,textarea{font:inherit}body{font-synthesis:none;-webkit-font-smoothing:antialiased}
    main{width:min(1120px,calc(100% - 32px));margin:0 auto;padding:18px 0 56px}.brand{display:flex;justify-content:space-between;align-items:center;gap:16px;border-bottom:1px solid var(--line);padding:6px 0 13px;color:var(--muted);font-size:13px}.brand strong{color:var(--green);letter-spacing:.08em}
    h1{margin:20px 0 4px;font-size:clamp(27px,4vw,38px);line-height:1.15;letter-spacing:-.03em}.lead{max-width:780px;margin:0;color:var(--muted);font-size:14px}
    .notice{margin-top:14px;padding:12px 14px;border:1px solid #e7d4a4;border-radius:12px;background:#fffaf0;color:#594619;font-size:14px}.notice strong{display:block;margin-bottom:2px}
    .steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:14px 0}.step{padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--white)}.step b{display:inline-grid;place-items:center;width:24px;height:24px;margin-right:7px;border-radius:50%;background:#edf3e9;color:var(--green);font-size:13px}.step strong{font-size:14px}.step p{margin:5px 0 0;color:var(--muted);font-size:12px}
    .queue{margin-top:16px;border:1px solid var(--line);border-radius:16px;background:var(--white);overflow:hidden}.q-head{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 16px;border-bottom:1px solid var(--line)}.q-head h2{margin:0;font-size:18px}.q-head p{margin:3px 0 0;color:var(--muted);font-size:12px}.controls{display:flex;gap:8px;flex-wrap:wrap;padding:12px 14px;border-bottom:1px solid var(--line)}.controls input,.controls select{min-height:42px;border:1px solid #cbd7ca;border-radius:9px;background:#fff;padding:0 11px;color:var(--ink);font:inherit}.controls input{min-width:220px;flex:1}.controls select{max-width:190px}.q-status{padding:13px 16px;color:var(--muted);font-size:14px}.q-status[data-kind=error]{color:var(--bad)}.q-list{display:grid}.q-row{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(140px,.7fr) minmax(180px,.9fr) auto;align-items:center;gap:10px;padding:12px 16px;border:0;border-bottom:1px solid #edf0eb;background:#fff;color:inherit;text-align:left;text-decoration:none}.q-row:hover,.q-row:focus-visible{background:#f6f8f3;outline:2px solid #8ca28b;outline-offset:-2px}.q-person{min-width:0}.q-person strong,.q-person small{display:block;overflow-wrap:anywhere}.q-person small,.q-meta{color:var(--muted);font-size:12px}.q-amount{font-weight:750;font-variant-numeric:tabular-nums}.badge{display:inline-flex;max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:3px 8px;border:1px solid var(--line);border-radius:99px;color:var(--muted);font-size:11px}.badge.review{color:var(--warn);border-color:#e7d4a4}.badge.duplicate{color:var(--bad);border-color:#e7b5af}.open{color:var(--green);font-size:13px;font-weight:750;white-space:nowrap}.foot{padding:12px 16px;color:var(--muted);font-size:12px}
    #upload-form{display:grid;gap:12px}#upload-form label{display:grid;gap:6px}#upload-form input,#upload-form select{max-width:100%;min-height:44px}#upload-status a{display:block;color:#78350f;text-decoration:underline}#upload-job{overflow-wrap:anywhere}
    [hidden]{display:none!important}.detail{margin-top:14px;padding:16px;border:1px solid var(--line);border-radius:14px;background:#fff}.detail-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.detail-head h2{margin:0;font-size:20px;overflow-wrap:anywhere}.detail-head p{margin:4px 0 0;color:var(--muted);font-size:12px}.detail-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px}.detail-cell{min-width:0;padding:10px;border:1px solid #e7ebe4;border-radius:9px}.detail-cell dt{color:var(--muted);font-size:11px}.detail-cell dd{margin:3px 0 0;overflow-wrap:anywhere;font-weight:650}.evidence{display:grid;place-items:center;min-height:180px;margin-top:12px;padding:12px;border:1px solid var(--line);border-radius:10px;background:#f7f9f5;color:var(--muted);text-align:center}.evidence img{max-width:100%;max-height:58vh;object-fit:contain}.detail-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.detail-actions a,.detail-actions button,.q-head button{display:inline-flex;align-items:center;justify-content:center;min-height:42px;padding:0 13px;border:1px solid var(--green);border-radius:9px;background:var(--green);color:#fff;text-decoration:none;font:inherit;font-size:13px;font-weight:700;cursor:pointer}.detail-actions .secondary{background:#fff;color:var(--green)}
    @media(max-width:700px){main{width:calc(100% - 20px);padding-top:10px}.brand{align-items:flex-start;flex-direction:column;gap:2px}.steps{grid-template-columns:1fr;gap:6px}.step{padding:9px 11px}.step p{margin-left:32px}.q-head{align-items:flex-start;flex-direction:column}.controls{display:grid;grid-template-columns:1fr 1fr}.controls input{min-width:0;grid-column:1/-1}.controls select{max-width:none;width:100%}.q-row{grid-template-columns:minmax(0,1fr) auto;gap:4px 8px;padding:11px}.q-person{grid-column:1}.q-amount{grid-column:2;grid-row:1;text-align:right}.q-meta{grid-column:1}.open{grid-column:2;grid-row:2}.badge{max-width:130px}.foot{padding:10px 11px}}

    :root{color-scheme:dark;--ink:#faf6ef;--muted:#c9c2bb;--line:#45403e;--paper:#1c1c1f;--white:#1c1c1f;--green:#f0b594;--bad:#ffb9b2;--warn:#f0b594}
    html,body{background:#0e0e10;color:#faf6ef}
    html main .detail{background:#1c1c1f;border-color:#45403e}
    a{color:#f0b594}button:focus-visible,a:focus-visible{outline:3px solid #b45309;outline-offset:3px}
    .brand strong{color:#f0b594}.notice{padding:9px 12px;margin-top:10px}.steps{margin:10px 0}.step p{display:none}
    body.proof-focused .steps,body.proof-focused .notice{display:none}
    body.proof-focused h1{font-size:26px;margin-top:14px}
    .detail-actions button,.q-head button{background:#ffdfc5;color:#572b13;border-color:#d4a27c;min-height:44px}
    .review-layout{display:grid;gap:16px;margin-top:12px;align-items:start}
    .evidence{margin:0;padding:10px;background:#eef0f3;min-width:0;min-height:0}
    .evidence img{display:block;width:auto;max-width:100%;max-height:min(52vh,480px);max-height:min(52svh,480px);height:auto;object-fit:contain}
    .evidence a{display:block;padding:10px;font-weight:700}
    .detail-grid{margin:0}.detail-cell dt{font-size:13px}.detail-cell dd{font-size:17px}
    .suggestion-list{display:grid;gap:8px}.suggestion{display:grid;gap:4px;padding:12px;border:1px solid var(--line);border-radius:10px;background:#fff9f2;text-align:left;color:var(--ink);cursor:pointer}.suggestion small{color:var(--muted)}.suggestion:disabled{opacity:.6;cursor:wait}
    #decision-status{white-space:pre-line}#extract-status{flex-basis:100%;margin:0}
    @media(min-width:900px){.review-layout{grid-template-columns:minmax(0,1.15fr) minmax(300px,1fr)}.detail-grid{grid-template-columns:1fr 1fr}}
    @media(max-width:700px){.brand span{display:none}.lead{font-size:13px}.detail{padding:12px}.detail-head{flex-wrap:wrap}.detail-actions button{flex:1}.detail-actions label{flex-basis:100%!important}.detail-grid{gap:6px}}
  .q-person b,.q-person em{display:block;font-style:normal;overflow-wrap:anywhere;font-size:14px;color:var(--green)}.q-person em{color:var(--warn)}.q-meta,.q-amount{overflow-wrap:anywhere}.q-row .open{white-space:normal}.q-person small{margin-top:4px}
    @media(max-width:640px){.q-row{grid-template-columns:minmax(0,1fr) auto}.q-row .q-person,.q-row .q-meta{grid-column:1/-1}.q-row .q-amount{grid-row:2;grid-column:1}.q-row .open{grid-row:2;grid-column:2}.controls input{width:100%;min-width:0;flex-basis:100%}.controls select{flex:1 1 42%;min-width:0}}
    #triage{border-bottom:1px solid var(--line);background:#fff9f2;padding:14px;display:flex;flex-wrap:wrap;gap:10px;align-items:center}
    #triage p{margin:0;font-size:14px;color:var(--muted)}#triage div{flex:1 1 340px}
    #triage button{min-height:44px;border:1px solid var(--green);border-radius:10px;padding:8px 14px;color:var(--green);background:white;cursor:pointer}
    #triage #focus-issues{background:var(--green);color:white}#triage button:disabled{opacity:.6;cursor:default}
    .scan-note{display:block;font-size:14px;font-weight:700;overflow-wrap:anywhere;margin-top:6px;color:var(--muted)}
    .scan-note.issue{color:var(--bad)}.scan-note.matched{color:var(--green)}
    @media(max-width:640px){#triage button{flex:auto}.q-head{flex-wrap:wrap}.controls select{min-width:0;max-width:100%}.controls>*{flex:1 1 42%}.q-person,.q-amount,.q-meta{min-width:0}}
    .held-nav{display:flex;gap:16px;flex-wrap:wrap;font-size:14px}.held-nav a,summary{cursor:pointer;line-height:44px}
    .held-nav [aria-current]{font-weight:700;text-decoration:none;color:var(--ink)}
    .queue-filters summary{padding:0 14px;color:var(--green);border-bottom:1px solid var(--line)}
    /* Payment controls share the Console night layer, including the held-image view. */
    @layer adminNight {
      html[data-sigil-internal-theme="night-2027"] main {
        --ink:#faf6ef;--green:#f0b594;--bad:#ffb9b2;--warn:#f0b594;--white:#1c1c1f;
        overflow-wrap:anywhere;
      }
      html main :is(.q-list,.q-row,.detail-cell,.evidence,.held-row,.held-info,.controls,#suggestion-list,.q-status,#held-list){
        background:#1c1c1f!important;color:#faf6ef!important;border-color:#55514b!important;
      }
      html main #triage{background:#2a2321!important;color:#f7ebe3!important;border-color:#7d5a48!important}
      html main #scan-label{font-size:17px;line-height:1.5}
      html main :is(#triage p,.q-meta,.q-person small,.detail-cell dt,.foot,.q-status,.scan-note){
        color:#ded9d0!important;font-size:14px;line-height:1.55;
      }
      html main .q-row:is(:hover,:focus-visible,:active){background:#2b2726!important;outline:2px solid #d98a5b!important;outline-offset:-3px}
      html main .q-person strong{font-size:18px;color:#fff!important}
      html main .q-person b,html main .q-amount{color:#f6cdb3!important;font-size:16px}
      html main :is(.q-person em,.scan-note.issue,.badge.duplicate,#q-status[data-kind=error]){color:#ffb9b2!important}
      html main .scan-note.matched{color:#9feac5!important}
      html main :is(button,.held-nav a,.open,#back-queue,#continue-review,summary,.evidence a){
        box-sizing:border-box;min-height:46px;max-width:100%;padding:11px 14px;border:1px solid #7d5a48!important;
        border-radius:10px;background:#262324!important;color:#f6cdb3!important;font:inherit;font-weight:700;
        line-height:1.45;white-space:normal;text-decoration:none;cursor:pointer;touch-action:manipulation;
      }
      html main :is(.held-nav a,.open,#back-queue,#continue-review,.evidence a){display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap}
      html main :is(.open,#focus-issues,#continue-review,#binding-preview,#binding-save,#upload-submit,.held-nav [aria-current]){
        background:#d98a5b!important;color:#1b160e!important;border-color:#d98a5b!important;
      }
      html main :is(#reject-proof,.badge.duplicate){background:#492328!important;color:#ffd2cc!important;border-color:#eb958b!important}
      html main .open .badge{background:#262324!important;color:#f7ebe3!important;font-size:12px;white-space:normal}
      html main :is(button:not(:disabled),summary,a:not(.q-row)):is(:hover,:active){outline:2px solid #f6cdb3!important;outline-offset:-3px}
      html main button:disabled,html main :is(#binding-save,#upload-submit,#scan-next,#binding-preview,#focus-issues,#reject-proof):disabled{
        background:#323236!important;color:#c5c4c9!important;border-color:#78777c!important;opacity:1!important;cursor:not-allowed;
      }
      html main :is(button,a,summary,input,select,textarea):focus-visible{outline:3px solid #f0b594!important;outline-offset:-3px}
      html main :is(input:not([type=checkbox]),textarea,select){box-sizing:border-box;min-height:46px;min-width:0;max-width:100%;padding:9px;border:1px solid #7d6a60!important;border-radius:9px;font-size:16px}
      html main #binding-checked{width:22px;height:22px;vertical-align:middle;accent-color:#d98a5b}
      html main label:has(#binding-checked){display:block;padding:12px 0}
      html main :is(.suggestion,.suggestion small,.suggestion span,.suggestion strong){overflow-wrap:anywhere;color:#f7ebe3!important}
      html main .suggestion span:last-child{color:#f6cdb3!important;text-decoration:underline}
    }
    @media all {
      html main :is(.q-row>*,.detail-actions>*,.detail-head>*,.detail-grid>*,.review-layout>*,#triage>*,.suggestion-list>* ){min-width:0}
      html main :is(button,.held-nav a,.open,#back-queue,#continue-review,summary,.evidence a){min-height:46px;padding:11px 14px;font-size:16px;box-sizing:border-box;white-space:normal}
      html main :is(.open,#back-queue,#continue-review,.held-nav a){display:flex;justify-content:center;align-items:center;flex-wrap:wrap;gap:8px}
      html main .q-row{grid-template-columns:minmax(0,1fr);gap:8px;padding:16px;line-height:1.5}
      html main .q-row > :is(.q-person,.q-meta,.q-amount,.open){grid-column:1;grid-row:auto;text-align:left}
      html main .q-row .open{margin-top:4px}
      html main :is(.detail-grid,.review-layout,.controls,.suggestion-list){grid-template-columns:minmax(0,1fr)}
      html main .controls{display:grid}
      html main :is(.q-meta,.q-person small,.scan-note){font-size:14px}
      html main .q-amount{font-size:17px}
      html main :is(input:not([type=checkbox]),textarea,select){min-height:46px;font-size:16px;max-width:100%;box-sizing:border-box}
      html main .q-row .open .badge{white-space:normal;overflow-wrap:anywhere}
      html main .detail-head{flex-wrap:wrap}
      html main #triage button{min-height:46px}
      html main .held-nav a{flex:auto}
      html main #upload-file::file-selector-button{background:#d98a5b;color:#1b160e;border:0;border-radius:6px;min-height:44px;padding:8px 12px}
      html main .controls>*{grid-column:1;min-width:0;width:100%;max-width:100%}
      html main #proof-detail :is(button,select,textarea,input:not([type=checkbox]),#continue-review,#back-queue){width:100%;margin-block:5px}
      html main .detail-actions>*{flex-basis:100%!important}
      html main #triage button{flex:1 1 100%}
      @media(min-width:760px){
        html main .q-row{grid-template-columns:minmax(0,1.4fr) minmax(0,1fr) minmax(0,1fr) minmax(140px,.8fr);gap:14px}
        html main .q-row > :is(.q-person,.q-meta,.q-amount,.open),html main .controls>*{grid-column:auto}
        html main .controls{grid-template-columns:repeat(auto-fit,minmax(165px,1fr))}
        html main .detail-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
        html main #triage button,html main .detail-actions>*{flex:1 1 165px!important}
      }
      @media(min-width:900px){html main .review-layout{grid-template-columns:minmax(0,1.15fr) minmax(300px,1fr)}}
    }
    .q-status{margin:0;padding:8px 14px}.q-head #refresh{flex-shrink:0}
    @media(max-width:700px){.q-head{flex-direction:row;align-items:center;padding:10px;gap:6px}.q-head h2{font-size:16px}.q-head p{font-size:12px}.q-head #refresh{padding:8px;font-size:14px}.q-head div{flex:1 1 130px}#triage{padding:10px}.brand{display:none}h1{margin-top:4px}.q-row .q-amount{text-align:left}}
    #slip-totals{padding:12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,148px),1fr));gap:8px}
    #slip-totals button{display:grid;gap:4px;text-align:left;min-width:0;overflow-wrap:anywhere}
    #slip-totals small{font-size:13px}
    html main #proof-detail section.detail-cell:not(:has(>:not([hidden],:empty))){display:none}
    #web-twin{padding:16px}#web-twin h3{margin:0 0 8px}#web-twin p{margin:0 0 12px}#web-twin p:last-child{margin:12px 0 0}#web-twin p:empty{display:none}
    #web-twin-open{display:grid;place-items:center;min-height:48px;border-radius:10px;background:#d98a5b;color:#141212;font-weight:700;text-decoration:none}
    html main #proof-detail.has-web-twin section.detail-cell:has(#owner-note){display:none}
    html main #proof-detail.has-web-twin :is(#slip-type,#member-context,#job-bind,#job-suggest,#continue-review,#owner-approve,#owner-note,#extract-slip,#extract-status){display:none!important}
    .slip-type{padding:16px}.slip-type h3{margin:0 0 10px}.slip-type p{margin:10px 0 0}
    .slip-type-choices{display:grid;grid-template-columns:1fr 1fr;gap:10px}
    .slip-type-choices button{min-height:48px}.slip-type-choices button[aria-pressed=true]{outline:3px solid #f6cdb3;outline-offset:-4px}
    #slip-totals button[data-key=unresolved],#slip-totals p{grid-column:1/-1}
    #slip-totals p{margin:0;font-size:13px}
    @layer adminNight{
      #web-twin-open{color:#141212!important}
      #slip-totals button[data-key=unresolved]{background:#492328!important;color:#ffd2cc!important;border-color:#eb958b!important}
      #slip-totals button[aria-pressed=true]{outline:3px solid #f6cdb3!important;outline-offset:-4px}
      #slip-totals button small{color:inherit!important}
    }
  @layer adminNight{html main #proof-detail .detail-head{display:grid!important;grid-template-columns:minmax(0,1fr) auto!important;gap:8px!important}html main #proof-detail .detail-head>div{min-width:0}html main #proof-detail details summary{line-height:1.5!important}html main #proof-detail #back-queue{width:auto!important;align-self:start;font-size:14px!important}html main #detail-title{font-size:clamp(20px,5vw,26px)!important;overflow-wrap:anywhere}html main #detail-note{line-height:1.6!important}html main #proof-detail summary{cursor:pointer}html main #proof-detail .review-layout{align-items:start!important}html main #proof-detail .evidence{min-height:0!important}html main #proof-detail [hidden]{display:none!important}}
      html main #owner-approve{min-height:48px;width:100%;background:#d98a5b;color:#20190e;font-weight:700}
    html main #owner-approve[hidden]{display:none}
    #owner-note{overflow-wrap:anywhere}
    #owner-dialog{width:min(396px,calc(100% - 32px));max-height:90dvh;overflow:auto;padding:20px;border:1px solid #55514b;border-radius:14px;background:#1c1c1f;color:#faf6ef;overflow-wrap:anywhere}
    #owner-dialog::backdrop{background:rgba(0,0,0,.65)}
    #owner-dialog:not([open]){display:none}
    #owner-dialog h2{margin:4px 0;font-size:21px}
    #owner-dialog button{width:100%;min-height:46px;margin-top:9px;border-radius:10px;padding:10px 12px;font:inherit;font-weight:700;cursor:pointer;border:1px solid #7d5a48;background:#262324;color:#f6cdb3}
    #owner-dialog #owner-confirm{background:#d98a5b;color:#1b160e}
    #owner-dialog button:disabled{opacity:.6;cursor:wait}
    .owner-total{font-size:27px;font-weight:750;font-variant-numeric:tabular-nums}
    .owner-table{margin:12px 0;display:grid;gap:0}.owner-table div{padding:7px 0;border-top:1px solid #55514b;display:flex;justify-content:space-between;gap:12px}
    .owner-table dt{font-size:13px;color:#ded9d0}.owner-table dd{margin:0;max-width:65%;text-align:right;font-weight:600}
    .owner-line{margin:8px 0;line-height:1.6;font-size:14px}.owner-line.alert{color:#ffb9b2}.owner-line.ok{color:#9feac5}
  </style>
</head>
<body><!-- Payment authority: payments-worker --><main>
  <header class="brand"><strong>MMD PRIVÉ · MONEY CONTROL</strong><span>งานตรวจหลักฐานการชำระเงิน</span></header>
  <h1>รับเงิน / ตรวจสลิป</h1>
  <section id="proof-detail" class="detail" aria-label="รายละเอียดหลักฐาน" hidden>
    <header class="detail-head"><div><h2 id="detail-title">รายละเอียดหลักฐาน</h2><p id="detail-note">ข้อมูลอ่านจากระบบหลังบ้าน · ไม่ใช่การยืนยันเงิน</p></div><a class="secondary" id="back-queue" href="/internal/admin/payments">กลับคิว</a></header>
    <nav class="detail-actions"><a id="continue-review" href="/internal/admin/payments?mmd_worker_view=existing">เปิดตรวจยอดและหลักฐาน</a></nav>
    <section id="web-twin" class="detail-cell" aria-label="สลิปซ้ำกับใบเว็บ" hidden><h3>ใบเดียวกับที่ลูกค้าส่งบนเว็บ</h3><p id="web-twin-text"></p><div class="slip-type-choices"><a id="web-twin-open" class="secondary" href="/internal/admin/payments">เปิดใบเว็บ</a><button id="web-twin-close" type="button">ปิดใบนี้ว่าซ้ำ</button></div><p id="web-twin-status" class="q-status" role="status" aria-live="polite"></p></section>
    <section id="slip-type" class="slip-type" aria-label="ประเภทของสลิป" hidden><h3>สลิปนี้เป็นค่าอะไร</h3><div class="slip-type-choices"><button id="type-member" type="button" aria-pressed="false">ค่าสมาชิก</button><button id="type-job" type="button" aria-pressed="false">ค่า Job</button></div><p id="type-help" hidden>ค่าสมาชิกไม่ต้องผูกกับงาน หากยังไม่ได้เชื่อม Member และ Client ให้แก้ทะเบียนก่อน</p></section>
    <section id="member-context" class="detail-cell" aria-label="รับยอดค่าสมาชิกจาก LINE" hidden><h3>รับยอดค่าสมาชิก</h3><p>เลือกแพ็กเกจและกรอกอีเมลตามทะเบียนเดิม ระบบจะตรวจ Member, Client และ LINE ให้ตรงกับสลิปก่อนแสดงยอดยืนยัน</p><label>อีเมลสมาชิก <input id="member-context-email" type="email" autocomplete="off" maxlength="180" placeholder="อีเมลที่อยู่ในทะเบียน"></label><label>แพ็กเกจ <select id="member-context-package"><option value="">เลือกแพ็กเกจ</option><option value="standard">Standard</option><option value="premium">Premium</option></select></label><button id="member-context-preview" type="button">ตรวจสมาชิกและยอด</button><p id="member-context-status" role="status" aria-live="polite">ยังไม่ยืนยันเงินเข้า</p></section>
    <div class="review-layout"><div id="evidence-view" class="evidence" role="status" aria-live="polite">กำลังเปิดหลักฐาน… 0%</div><details><summary>รายละเอียดและเลขอ้างอิง</summary><dl id="detail-grid" class="detail-grid"></dl></details></div>
    <section class="detail-cell"><div id="owner-receipt" role="status" aria-live="polite"></div><p id="owner-note" role="status" aria-live="polite"></p><button type="button" id="owner-approve" hidden disabled>ตรวจสอบก่อนรับเงิน</button></section>
    <dialog id="owner-dialog" aria-labelledby="owner-title"><h2 id="owner-title">ยืนยันการรับเงิน</h2><div id="owner-check"></div><p class="owner-line alert">ยืนยันเมื่อเห็นยอดเข้าบัญชีจริงแล้วเท่านั้น</p><button type="button" id="owner-confirm" disabled>ยืนยันรับเงิน</button><button type="button" id="owner-back" autofocus>กลับไปตรวจสลิป</button></dialog>
    <section class="detail-actions" aria-label="อ่านข้อมูลสลิป"><button id="extract-slip" type="button">อ่านยอดและเวลาจากสลิปอีกครั้ง</button><p id="extract-status" role="status" aria-live="polite"></p></section>
    <details><summary>แจ้งปัญหาหรือบันทึกการปฏิเสธ</summary><section class="detail-actions" aria-label="บันทึกผลตรวจ"><label class="detail-cell" style="flex:1"><span>เหตุผลที่บันทึก</span><textarea id="decision-reason" rows="2" style="display:block;width:100%;margin-top:6px;padding:8px;border:1px solid #cbd7ca;border-radius:8px;font:inherit" placeholder="ระบุเหตุผลก่อนบันทึกปัญหาหรือปฏิเสธ"></textarea></label><button id="log-issue" type="button" class="secondary">บันทึกปัญหาข้อมูล</button><button id="reject-proof" type="button" class="secondary">ปฏิเสธหลักฐาน</button></section>
    <section id="decision-confirm" class="detail-cell" hidden><p id="decision-prompt"></p><div class="detail-actions"><button id="confirm-decision" type="button">ยืนยันบันทึก</button><button id="cancel-decision" type="button" class="secondary">กลับไปตรวจ</button></div></section>
    <p id="decision-status" class="q-status" role="status" aria-live="polite"></p></details>
    <section id="job-suggest" aria-label="งานที่อาจตรงกับสลิป"><h3>งานที่อาจตรงกับยอดนี้</h3><p id="suggestion-status" role="status">อ่านยอดจากสลิปเพื่อค้นหางานที่ยังขาดหลักฐาน</p><div id="suggestion-list" class="suggestion-list"></div><button id="suggestion-refresh" type="button">ค้นหางานจากยอดอีกครั้ง</button><p>ค้นจาก 100 งานล่าสุด · ยอดตรงก่อน แล้วใกล้เคียงไม่เกิน 10% (อย่างน้อย 500 สูงสุด 2,000 บาท) · เป็นเพียงตัวช่วยเลือก กรุณาตรวจลูกค้าและงานก่อนบันทึก</p></section>
    <section id="job-bind" aria-label="ผูกสลิปกับงาน"><h3>เลือกลูกค้าและงานของสลิป</h3><button id="binding-jobs" type="button">โหลดงานล่าสุด</button><p>แสดงสูงสุด 100 งานล่าสุด เลือกจากชื่อลูกค้าและน้อง</p><select id="binding-job" aria-label="ลูกค้าและงาน"><option value="">เลือกงาน</option></select><select id="binding-stage" aria-label="ประเภทเงินที่ผูก"><option value="final">ยอดคงเหลือ</option><option value="deposit">มัดจำ</option><option value="full">เต็มจำนวน</option></select><button id="binding-preview" type="button">ตรวจการจับคู่</button><p id="binding-status" role="status"></p><label><input id="binding-checked" type="checkbox">ตรวจภาพสลิปแล้ว ตรงกับลูกค้าและงานที่เลือก</label><label>เหตุผลการจับคู่<input id="binding-reason" minlength="10" maxlength="600"></label><button id="binding-save" type="button" disabled>บันทึกการผูกงาน</button><p>การผูกงานยังไม่ยืนยันเงินเข้า</p></section>
  </section>
  <section class="queue" aria-label="คิวหลักฐานการชำระเงิน">
    <header class="q-head"><div><h2>หลักฐานที่รอตรวจ</h2><p id="queue-scope">ล่าสุดไม่เกิน 100 รายการ</p></div><button id="refresh" type="button">โหลดใหม่</button></header>
    <div id="slip-totals" hidden aria-label="ยอดรอตรวจแยกประเภท"></div>
    <details id="separated-proofs" class="detail-cell" hidden></details>
    <div id="triage" hidden>
      <div><strong id="scan-label" role="status"></strong>
        <p>ตรวจยอด เวลา และสลิปซ้ำอัตโนมัติ 5 ใบล่าสุดที่อ่านได้ · ยังไม่ยืนยันเงินเข้า</p></div>
      <button type="button" id="focus-issues">ดูจุดที่ต้องตรวจ</button>
      <button type="button" id="scan-next" hidden>ตรวจต่อ</button>
    </div>
    <details class="queue-filters"><summary>ค้นหาหรือกรองรายการ</summary><div class="controls"><input id="search" type="search" placeholder="ค้นลูกค้า ชื่อ LINE โมเดล งาน หรือยอดเงิน" aria-label="ค้นในรายการที่โหลด"><select id="match-filter" aria-label="กรองการจับคู่งาน"><option value="">ทุกสลิป</option><option value="check">ต้องตรวจการจับคู่</option><option value="linked">มีงานอ้างอิง</option><option value="member">สมาชิก</option></select><select id="status-filter" aria-label="กรองสถานะ"><option value="">ทุกสถานะ</option></select><select id="stage-filter" aria-label="กรองประเภทเงิน"><option value="">ทุกประเภทเงิน</option></select><select id="channel-filter" aria-label="กรองช่องทาง"><option value="">ทุกช่องทาง</option></select></div></details>
    <p id="q-status" class="q-status" role="status" aria-live="polite">กำลังโหลดคิว…</p><div id="q-list" class="q-list"></div>
    <section id="upload-panel" class="detail" hidden><details><summary>อัปโหลดสลิปให้งานนี้</summary><p id="upload-job"></p><form id="upload-form"><label>รูปสลิป <input id="upload-file" type="file" accept="image/jpeg,image/png,image/webp" required></label><label>ที่มาของสลิป <select id="upload-source"><option value="line_ofc">ลูกค้าส่งทาง LINE</option><option value="cdm_paper">สลิปกระดาษ</option></select></label><label>ประเภทเงิน <select id="upload-stage"><option value="deposit">มัดจำ</option><option value="final">ยอดคงเหลือ</option><option value="full">เต็มจำนวน</option><option value="tips">ทิป</option></select></label><div class="detail-actions"><button id="upload-submit" type="submit">อัปโหลดเข้าคิวตรวจ</button></div></form><p id="upload-status" role="status" aria-live="polite"></p></details></section>
    <details><summary>วิธีตรวจรับเงิน</summary><p>การรับสลิปเข้าคิวเป็นเพียงการรับหลักฐาน ผู้มีสิทธิ์ต้องตรวจยอดเงินเข้าจริงก่อนยืนยัน</p><section class="steps" aria-label="ลำดับงานตรวจรับเงิน">
    <article class="step"><b>1</b><strong>เปิดหลักฐาน</strong><p>เลือกสลิปที่ต้องตรวจ หรือใช้ลิงก์ตรงเมื่อมี Proof ID</p></article>
    <article class="step"><b>2</b><strong>เทียบยอดและลูกค้า/งาน</strong><p>เทียบภาพสลิปกับยอดที่คาดและรายการงานที่ตรงกัน หากไม่ชัดให้บันทึกปัญหาแทน</p></article>
    <article class="step"><b>3</b><strong>บันทึกผลตรวจ</strong><p>ยืนยันเฉพาะเมื่อหลักฐานครบ หรือบันทึกปัญหา/ปฏิเสธพร้อมเหตุผล</p></article>
  </section></details>
  </section>
</main>
<script>
(()=>{
  ${PAYMENT_JOB_SUGGESTIONS_SCRIPT}
  const params=new URL(location.href).searchParams,proofIds=params.getAll('proof_id'),proofFocus=proofIds.length===1&&/^[A-Za-z0-9_-]{1,120}$/.test(proofIds[0])?proofIds[0]:'',sessionFocus=params.get('session_id')||'';
  if(proofFocus)document.body?.classList?.add('proof-focused');
  const status=document.getElementById('q-status'),list=document.getElementById('q-list'),search=document.getElementById('search');
  const detail=document.getElementById('proof-detail'),detailGrid=document.getElementById('detail-grid'),evidence=document.getElementById('evidence-view');
  const filters=[['status-filter',['status','proof_status'],'ทุกสถานะ'],['stage-filter',['payment_stage','stage'],'ทุกประเภทเงิน'],['channel-filter',['source_channel','channel','source'],'ทุกช่องทาง']];
  let records=[],loadState='loading',loadVersion=0;
  const uploadPanel=document.getElementById('upload-panel');
  const text=(v)=>typeof v==='string'?v:(typeof v==='number'&&Number.isFinite(v)?String(v):'');
  const pick=(r,keys)=>{for(const k of keys){const v=r[k];if(typeof v==='string'||typeof v==='number')if(String(v).trim())return text(v)}return ''};
  const flattened=(r)=>{const out={...r};for(const v of Object.values(r)){if(v&&typeof v==='object'&&!Array.isArray(v))for(const [k,x] of Object.entries(v))if(!(k in out))out[k]=x}return out};
  const money=(v)=>{const n=Number(v);return v===null||v===undefined||v===''||!Number.isFinite(n)||n<=0?'ยังอ่านยอดไม่ได้':n.toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})+' บาท'};
  const node=(tag,cls,value)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(value!==undefined)e.textContent=value;return e};
  function href(r){const p=pick(r,['proof_id','id']);if(!/^[A-Za-z0-9_-]{1,120}$/.test(p))return null;const u=new URL('/internal/admin/payments',location.origin);u.searchParams.set('proof_id',p);const sid=pick(r,['session_id','job_ref','session_ref','job_id'])||sessionFocus;if(sid)u.searchParams.set('session_id',sid);return u.pathname+u.search}
  const matchFilter=document.getElementById('match-filter');
  const channelName=v=>({line_ofc:'LINE OFC',line_oa:'LINE OFC',line:'LINE OFC',web:'หน้าเว็บ',web_pay:'หน้าเว็บ',web_upload:'หน้าเว็บ',cdm_paper:'สลิปกระดาษ'}[v]||v||'ไม่ระบุช่องทาง');
  const channel=r=>!r.channel&&!r.source_channel&&/^OWNER-LINE-/.test(r.proof_id)?'ผู้ดูแลบันทึกจาก LINE':channelName(pick(r,['source_channel','channel','source']));
  const jobText=r=>[r.model_name,r.job_type,r.job_date,r.start_time].filter(Boolean).join(' · ');
  const conflicting=r=>['conflict','unavailable'].includes(r.customer_display_state)||r.context_issues?.some(x=>/mismatch|ambiguous|unavailable|cancelled/.test(x));
  function group(r){
    if(conflicting(r)||r.session_binding?.duplicate_of_proof_id)return 'check';
    if(r.slip_category==='unresolved')return 'check';
    if(['signup','renewal'].includes(r.slip_category))return 'member';
    if(r.session_id)return r.customer_display_state==='matched'?'linked':'check';
    return r.package_code||['membership','renewal','signup'].includes(r.payment_stage)?'member':'check';
  }
  const normalize=v=>String(v).toLowerCase().replace(/[\\s,]/g,'');
  // Read-only extraction and cross-channel duplicate lookup. Never post a decision.
  const scans=new Map(), panel=document.getElementById('triage'), nextScan=document.getElementById('scan-next');
  const scanLabel=document.getElementById('scan-label'), focusButton=document.getElementById('focus-issues');
  const labels=${JSON.stringify(slipLabels)}, totals=document.getElementById('slip-totals');
  const categoryOf=r=>Object.hasOwn(labels,r.slip_category)?r.slip_category:'unresolved';
  let selectedCategory=Object.hasOwn(labels,params.get('category'))?params.get('category'):'';
  function renderTotals(){
    if(!totals||proofFocus||sessionFocus)return;
    totals.hidden=!records.length;
    const groups=new Map(Object.keys(labels).map(k=>[k,{count:0,cents:0,excluded:0}]));
    const seen=new Set();
    for(const r of records){
      if(r.historical_backfill||r.settlement_recovery||r.reviewable===false||seen.has(proofKey(r)))continue;
      seen.add(proofKey(r));
      const group=groups.get(categoryOf(r)), scan=scans.get(proofKey(r));
      group.count++;
      if(scan?.issue||!Number.isSafeInteger(r.pending_cents)||r.pending_cents<=0)group.excluded++;
      else group.cents+=r.pending_cents;
    }
    const note=node('p','','ยอดตามรายการที่โหลด สูงสุด 100 ใบ · ยังไม่ยืนยันเงินเข้า · แตะหมวดเดิมเพื่อดูทั้งหมด');
    totals.replaceChildren(note);
    for(const [key,g] of groups){
      if(key==='other'&&!g.count)continue;
      const button=node('button','');
      button.type='button';button.dataset.key=key;
      button.setAttribute?.('aria-pressed',String(selectedCategory===key));
      button.append(node('strong','',labels[key]+' · '+g.count+' ใบ'),node('span','',g.cents?money(g.cents/100):g.count?'รอตรวจยอด':'0 บาท'));
      if(g.excluded)button.append(node('small','','ไม่รวมยอด '+g.excluded+' ใบ'));
      button.addEventListener('click',()=>{
        selectedCategory=selectedCategory===key?'':key;onlyIssues=false;
        search.value='';if(matchFilter)matchFilter.value='';
        for(const [id] of filters)document.getElementById(id).value='';
        draw();
        totals.querySelector?.('[data-key="'+key+'"]')?.focus({preventScroll:true});
      });
      totals.append(button);
    }
  }
  let onlyIssues=false, running=false, controller=null;
  const proofKey=r=>pick(r,['proof_id','id']);
  const boundJob=r=>r?.session_binding?.bound && r.receipt_job_linked && group(r)==='linked';
  const bindingLabel=r=>r.web_twin?'🔁 ซ้ำกับใบเว็บ':boundJob(r)?'ผูกงานแล้ว · '+stageLabel(r.payment_stage):'';
  function fixedIssue(r){
    if(r.session_binding?.duplicate_of_proof_id)return 'สลิปซ้ำกับ '+r.session_binding.duplicate_of_proof_id;
    if(r.settlement_recovery)return 'รายการนี้เคยรับเงินแล้ว';
    if(r.context_issues?.includes('payment_amount_mismatch'))return 'ยอดไม่ตรงกับยอดที่รอรับ';
    if(conflicting(r))return 'ข้อมูลลูกค้าหรืองานขัดกัน';
    if(r.owner_attention_required||r.review_flags?.length)return 'ยอดต้องให้เจ้าของตรวจ';
    if(r.reviewable!==true||r.historical_backfill||!href(r)||r.evidence_type!=='image'||!r.evidence_preview_url)return 'ต้องเปิดหลักฐานเอง';
    return '';
  }
  function assessment(r){
    const issue=fixedIssue(r);
    if(issue)return {kind:'issue',label:issue};
    const check=scans.get(proofKey(r));
    if(!check)return {kind:'waiting',label:'รอตรวจเบื้องต้น'};
    if(check.issue)return {kind:'issue',label:check.issue};
    if(group(r) === 'check'){
      const hits=hints(r);
      if(!r.session_id&&hits.length===1&&r.client_record_id&&hits[0].client_record_id===r.client_record_id&&
         (!r.payment_stage||r.payment_stage==='unknown'||r.payment_stage===hits[0].payment_stage))
        return {kind:'issue',label:'พบงานลูกค้าคนนี้ยอดตรง 1 งาน · รอยืนยันการจับคู่'};
      return {kind:'issue',label:hits.length>1?'มีหลายงานยอดตรงกัน':'ตรวจลูกค้าและการผูกงาน'};
    }
    if(boundJob(r)&&r.context_issues?.includes('canonical_payment_context_missing'))
      return {kind:'issue',label:'รอตรวจเงินเข้า'};
    if(r.customer_display_state!=='matched'||!r.client_record_id||!r.payment_ref||r.context_loaded!==true||
       r.can_approve!==true||!Array.isArray(r.context_issues)||r.context_issues.length||r.pending_member_profile||!check.transferAt||
       !(Number(r.expected_amount_thb)>0)||Number(r.expected_amount_thb)!==check.amount)
      return {kind:'issue',label:'ข้อมูลหรือยอดอ้างอิงยังไม่ตรงครบ'};
    return {kind:'matched',label:'ลูกค้าและยอดตรง · ยังไม่พบสลิปซ้ำ · รอยืนยันเงินเข้า'};
  }
  function scanResult(r,data){
    const check=data?.precheck, read=data?.extraction;
    if(data?.ok!==true||data.action!=='precheck_evidence'||data.proof_id!==proofKey(r)||
       data.money_truth_changed!==false||data.evidence_changed!==false||check?.complete!==true)
      return {issue:'ตรวจไม่ครบ · เปิดดูหลักฐาน'};
    if(check.status==='duplicate'||check.duplicate_count>0)
      return {issue:'พบหลักฐานซ้ำ · ตรวจรายการเดิม',matches:Array.isArray(check.matches)?check.matches:[]};
    if(check.status==='needs_review'||check.matches?.length||check.issues?.length)
      return {issue:'อาจซ้ำหรือข้อมูลขัดกัน',matches:Array.isArray(check.matches)?check.matches:[]};
    if(check.status!=='clear'||check.duplicate_count!==0||!Array.isArray(check.matches))
      return {issue:'ข้อมูลไม่พอสำหรับตรวจซ้ำ'};
    const amount=Number(read?.amount_thb);
    if(data.extraction_error||!Number.isFinite(amount)||amount<=0)return {issue:'อ่านยอดไม่ได้'};
    if(data.amount_matches_record===false||Number(amountOf(r))>0&&amount!==Number(amountOf(r)))
      return {issue:'ยอดที่อ่านได้ '+money(amount)+' ไม่ตรงกับรายการ'};
    if(data.amount_matches_record!==true||!Number(amountOf(r)))return {amount,issue:'อ่านได้ '+money(amount)+' · ยังไม่มียอดยืนยันในระบบ'};
    // The extractor returns a validated timestamp. A web form may only record the Bangkok day.
    const ms=Date.parse(read.paid_at);
    if(!Number.isFinite(ms)||!/[T].*(Z|[+-][0-9]{2}:[0-9]{2})$/.test(read.paid_at))
      return {amount,issue:'ตรวจวันและเวลาโอน'};
    const web=['web','web_pay','web_upload'].includes(r.channel)||['mmd_web_payment_proof_v1','mmd_shop_payment_proof_v1'].includes(r.source_context);
    const dayOnly=/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(r.paid_at);
    const missing=r.paid_at==null||r.paid_at==='';
    const matches=missing ? web : dayOnly
      ? web && new Date(ms+7*3600000).toISOString().slice(0,10)===r.paid_at
      : Date.parse(r.paid_at)===ms;
    if(!matches)return {amount,issue:'ตรวจวันและเวลาโอน'};
    return {amount,transferAt:missing?read.paid_at:r.paid_at};
  }
  function pendingScans(){
    return records.filter(r=>!fixedIssue(r)&&!scans.has(proofKey(r)));
  }
  function summary(){
    const states=records.map(assessment), issues=states.filter(s=>s.kind==='issue').length;
    const waiting=states.filter(s=>s.kind==='waiting').length;
    scanLabel.textContent=(running?'กำลังตรวจ':'คัดกรองแล้ว')+' '+(records.length-waiting)+' / '+records.length+
      ' · ข้อมูลตรง '+(records.length-waiting-issues)+' · รอตรวจ '+waiting;
    focusButton.textContent=onlyIssues?'แสดงทั้งหมด':'ดูจุดที่ต้องตรวจ ('+issues+')';
    focusButton.disabled=!onlyIssues&&!issues;
    nextScan.hidden=!waiting||running;
    nextScan.textContent='ตรวจต่อ '+Math.min(10,waiting)+' ใบ';
  }
  async function scanQueue(version,limit){
    if(version!==loadVersion||running||loadState!=='ready'||proofFocus||sessionFocus)return;
    running=true;summary();
    const batch=pendingScans().slice(0,limit);
    for(const r of batch){
      if(version!==loadVersion)return;
      const id=proofKey(r);
      if(scans.has(id))continue;
      const abort=new AbortController();controller=abort;
      const timer=setTimeout(()=>abort.abort(),20000);
      let result,stop=false;
      try{
        const res=await fetch('/v1/admin/payments/review',{method:'POST',credentials:'include',cache:'no-store',
          redirect:'error',signal:abort.signal,headers:{'content-type':'application/json'},
          body:JSON.stringify({action:'precheck_evidence',proof_id:id})});
        if(!res.ok){
          stop=[401,403,429].includes(res.status)||res.status>=500;
          result={issue:stop?'ระบบตรวจสลิปหยุดชั่วคราว · ลองโหลดใหม่':'ตรวจใบนี้ไม่ได้ · เปิดดูหลักฐาน'};
        }else result=scanResult(r,await res.json());
      }catch{result={issue:'ตรวจไม่สำเร็จ · โหลดคิวใหม่เพื่อลองอีกครั้ง'};stop=true}
      finally{clearTimeout(timer)}
      if(version!==loadVersion)return;
      scans.set(id,result);
      if(!document.activeElement?.closest?.('#q-list'))draw();else summary();
      if(stop)break;
    }
    if(version!==loadVersion)return;
    running=false;controller=null;draw();
    if(!recent&&!hintsRequested&&records.some(eligible))void loadHints(version);
  }
  let hintsRequested=false;
  focusButton?.addEventListener('click',()=>{
    selectedCategory='';onlyIssues=!onlyIssues;
    search.value='';if(matchFilter)matchFilter.value='';
    for(const [id] of filters)document.getElementById(id).value='';
    draw();
  });
  nextScan?.addEventListener('click',()=>scanQueue(loadVersion,10));
  const amountOf=r=>pick(r,['evidence_amount_thb','proof_amount_thb','amount_thb','amount'])||scans.get(proofKey(r))?.amount;
  const eligible=r=>!r.session_id&&!r.session_binding&&!r.package_code&&!conflicting(r)&&!r.inferred_package_code&&
    ['', 'deposit','final','full','unknown'].includes(r.payment_stage||'')&&Number(amountOf(r))>0;
  let recent=null;
  function jobsFor(r,jobs){
    if(!r)return jobs;
    if(conflicting(r)||r.session_binding?.duplicate_of_proof_id||r.package_code||r.inferred_package_code||['membership','renewal','signup'].includes(r.payment_stage))return [];
    return jobs.filter(j=>!r.client_record_id||r.client_record_id===j.client_record_id);
  }
  function hints(r){
    const scan=scans.get(proofKey(r));
    if(!recent||!eligible(r)||r.settlement_recovery||(scan?.issue&&!scan.amount))return [];
    return suggestPaymentJobs(jobsFor(r,recent),amountOf(r),r.paid_at).filter(j=>j.exact);
  }
  async function loadHints(version){
    hintsRequested=true;
    try{
      const data=await bindingApi('/v1/admin/payments/review-queue?view=recent_jobs&limit=100');
      if(version!==loadVersion||!Array.isArray(data.jobs))return;
      recent=data.jobs;draw();
    }catch{if(version===loadVersion)status.textContent+=' · โหลดงานแนะนำไม่ได้ เปิดตรวจทีละสลิปได้'}
  }
  function filtered(){let rows=onlyIssues?records.filter(r=>assessment(r).kind==='issue'):records.slice();if(selectedCategory&&!sessionFocus&&!proofFocus)rows=rows.filter(r=>!r.historical_backfill&&!r.settlement_recovery&&r.reviewable!==false&&categoryOf(r)===selectedCategory);if(sessionFocus)rows=rows.filter(r=>pick(r,['session_id','job_ref','session_ref','job_id'])===sessionFocus);if(matchFilter?.value)rows=rows.filter(r=>group(r)===matchFilter.value);
    const q=normalize(search.value);
    if(q)rows=rows.filter(r=>[...Object.values(r),...((scans.get(proofKey(r))?.matches||[]).map(m=>m?.proof_id)),...(r.customer_aliases||[]),...(r.model_aliases||[]),channel(r),...hints(r).flatMap(j=>[j.customer_name,j.model_name,j.session_id])].some(v=>['string','number'].includes(typeof v)&&normalize(v).includes(q)));
    for(const [id,keys] of filters){const v=document.getElementById(id).value;if(v)rows=rows.filter(r=>pick(r,keys)===v)}return rows}
  function customerDisplay(r){
    if(r.customer_display_state==='conflict')return 'ข้อมูลลูกค้าขัดกัน';
    if(r.customer_display_state==='unavailable')return 'อ่านข้อมูลลูกค้าไม่ได้';
    if(r.customer_display_state==='missing')return r.membership_bill?(r.membership_bill==='signup'?'ลูกค้าใหม่ · ':'ยังไม่พบสมาชิก · ')+(r.claimed_customer||'ลูกค้าไม่ได้กรอกชื่อ'):'ยังไม่ผูกลูกค้า';
    if(r.customer_display_state==='matched')return r.verified_customer_display||'ผูกลูกค้าแล้ว · ยังไม่มีชื่อ';
    return pick(r,['client_display','per_rename','remembered_name','client_name','customer_name'])||'ยังไม่ผูกลูกค้า';
  }
  const thaiDate=new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',day:'numeric',month:'short',year:'numeric'});
  const thaiClock=new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const dayOnlyValue=value=>/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value);
  function paymentTime(value){
    if(!value)return '';
    const day=dayOnlyValue(value);
    // Never interpret a missing offset in the operator's device timezone.
    if(!day&&!/T.*(Z|[+-][0-9]{2}:?[0-9]{2})$/i.test(value))return '';
    const date=new Date(value);
    if(!Number.isFinite(date.getTime()))return '';
    return thaiDate.format(date)+(day?'':' '+thaiClock.format(date)+' น. (เวลาไทย)');
  }
  function transferTime(r){
    const fromImage=scans.get(proofKey(r))?.transferAt;
    const paid=r.paid_at||r.transfer_at;
    const when=paid||fromImage||r.received_at||r.created_at;
    const display=paymentTime(when);
    if(!display)return '';
    return (paid?(dayOnlyValue(paid)?'วันที่โอน ':'โอน '):fromImage?'โอนตามรูป ':'รับสลิป ')+display;
  }
  function row(r){const a=href(r);if(!a)return null;const e=node('a','q-row');e.href=a;const who=node('span','q-person');who.append(node('strong','',customerDisplay(r)));who.append(node('b','',[channel(r),bindingLabel(r)||(r.slip_category&&categoryOf(r)!=='other'?labels[categoryOf(r)]:stageLabel(r.payment_stage)),jobText(r)].filter(Boolean).join(' · ')));
    if(!sessionFocus&&!proofFocus){
      const scan=assessment(r);
      who.append(node('span','scan-note '+scan.kind,scan.label));
      const matches=scans.get(proofKey(r))?.matches;
      if(Array.isArray(matches))for(const match of matches.slice(0,2)){
        if(match?.proof_id)who.append(node('small','',[channelName(match.channel),match.proof_id].join(' · ')));
      }
    }
    if(!r.web_twin&&group(r)==='check'&&!['signup','renewal'].includes(categoryOf(r))){
      const matches=hints(r);
      const label=r.session_binding?.duplicate_of_proof_id?'ตรวจสลิปซ้ำ':conflicting(r)?'ตรวจข้อมูลที่ขัดกันหรืออ่านไม่ได้':r.session_id?'ตรวจชื่อลูกค้าของงานนี้':matches.length?'ยอดตรง · ยังไม่ผูกงาน':'ยังไม่ผูกงาน';
      if(!scans.has(proofKey(r))||matches.length)who.append(node('em','',label));
      for(const j of matches.slice(0,2))who.append(node('small','',[j.customer_name,jobText(j),stageLabel(j.payment_stage),j.session_id].filter(Boolean).join(' · ')));
      if(matches.length>2)who.append(node('small','','เปิดดูงานยอดตรงเพิ่มเติม'));
    }
    const secondary=[r.verified_membership_status,pick(r,['proof_id','id']),pick(r,['payment_ref'])].filter(Boolean).join(' · ');who.append(node('small','',secondary||'ไม่มีเลขอ้างอิง'));const amount=node('span','q-amount','สลิป: '+money(pick(r,['evidence_amount_thb','proof_amount_thb','amount_thb','amount'])));const expected=pick(r,['expected_amount_thb','expected_amount']);const meta=node('span','q-meta',[Number(expected)>0?'คาดไว้: '+money(expected):'',pick(r,['session_id','job_ref','session_ref','job_id']),transferTime(r)].filter(Boolean).join(' · '));const act=node('span','open','เปิดตรวจ →');const statusText=pick(r,['status','proof_status']);if(r.session_binding?.duplicate_of_proof_id)act.append(node('span','badge duplicate',' หลักฐานซ้ำ'));if(statusText)act.append(node('span','badge review',' '+(statusText==='pending'?'รอตรวจ':statusText)));e.append(who,amount,meta,act);return e}
  const detailFields=[['เลขหลักฐาน',['proof_id']],['สถานะ',['status','proof_status']],['ประเภทเงิน',['payment_stage','stage']],['ยอดในหลักฐาน',['evidence_amount_thb','proof_amount_thb','amount_thb','amount']],['ยอดที่คาด',['expected_amount_thb','expected_amount']],['ลูกค้า',[]],['สถานะสมาชิก',['verified_membership_status']],['โมเดล',['model_name']],['วันที่งาน',['job_date']],['เวลาเริ่ม',['start_time']],['ประเภทงาน',['job_type']],['งาน / Session',['session_id','job_ref','session_ref','job_id']],['Payment Reference',['payment_ref']],['ช่องทางรับ',['source_channel','channel','source']],['โอนเมื่อ',['paid_at','transfer_at']],['รับเมื่อ',['received_at','created_at']],['การอ่านหลักฐาน',['extraction_status','ocr_status']],['ประเด็นตรวจ',['extraction_issues','issues']]];
  let evidenceUrl='',evidenceRequest=0,pendingDecision=null,decisionRequest=null,decisionBusy=false;
  // Slips without a bill number: the reviewer says what the money is for before picking a job.
  const memberEl=id=>document.getElementById('member-context'+(id?'-'+id:''));
  const manualMemberEligible=r=>Boolean(r&&r.channel==='line_ofc'&&!r.payment_ref&&!r.session_id&&!r.session_binding&&!r.web_twin&&
    r.client_record_id&&r.match_flags?.linked_member_present&&!r.match_flags?.linked_payment_present&&
    !r.match_flags?.linked_session_present&&!r.match_flags?.linked_renewal_present&&!conflicting(r)&&
    ['','unknown','membership','signup','renewal'].includes(r.payment_stage||''));
  const memberSelection=()=>({payment_stage:'membership',member_email:memberEl('email').value.trim().toLowerCase(),package_code:memberEl('package').value});
  function chooseType(type){
    const row=records.find(r=>proofKey(r)===proofFocus);
    const member=type==='member',eligible=manualMemberEligible(row);
    if(ownerLocked||bindingBusy||bindingRequest)return;
    clearOwner();
    if(member){suggestionVersion++;bindingPreview=null;}
    for(const id of ['job-bind','job-suggest']){const section=document.getElementById(id);if(section&&(!document.getElementById('slip-type').hidden||member))section.hidden=type!=='job'}
    for(const [id,value] of [['type-member','member'],['type-job','job']])document.getElementById(id).setAttribute?.('aria-pressed',String(type===value));
    memberEl('').hidden=!(member&&eligible);
    document.getElementById('type-help').hidden=!member||eligible;
    memberEl('status').textContent='ยังไม่ยืนยันเงินเข้า';
  }
  for(const [id,value] of [['type-member','member'],['type-job','job']])document.getElementById(id)?.addEventListener('click',()=>chooseType(value));
  // One transfer sent both on the website and in LINE: the website slip has the bill, so only that one is confirmed.
  function showWebTwin(r){
    const box=document.getElementById('web-twin'),twin=r.web_twin,close=document.getElementById('web-twin-close');if(!box)return;
    box.hidden=!twin;detail.classList?.toggle('has-web-twin',Boolean(twin));document.getElementById('web-twin-status').textContent='';if(!twin)return;
    document.getElementById('web-twin-text').textContent=twin.verified?'ใบเว็บยืนยันเงินเข้าแล้ว · ปิดใบ LINE นี้ได้เลย ไม่นับเงินซ้ำ':'ยืนยันเงินเข้าที่ใบเว็บใบเดียว · ใบ LINE นี้ปิดได้ ไม่นับเงินซ้ำ';
    document.getElementById('web-twin-open').href='/internal/admin/payments?proof_id='+encodeURIComponent(twin.proof_id);
    close.hidden=false;close.disabled=false;close.onclick=()=>closeWebTwin(r.proof_id,twin.proof_id);
  }
  async function closeWebTwin(proofId,webProofId){
    const close=document.getElementById('web-twin-close'),line=document.getElementById('web-twin-status');close.disabled=true;line.textContent='กำลังปิดใบซ้ำ…';
    try{
      const res=await fetch('/v1/admin/payments/review',{method:'POST',credentials:'include',cache:'no-store',headers:{'content-type':'application/json',accept:'application/json','Idempotency-Key':'webdup_'+proofId},body:JSON.stringify({action:'close_web_duplicate',proof_id:proofId,web_proof_id:webProofId})});
      const body=await res.json().catch(()=>null);if(!res.ok||body?.ok!==true)throw Error('close_unconfirmed');
      records=records.filter(row=>row.proof_id!==proofId);close.hidden=true;line.textContent='ปิดใบซ้ำแล้ว · ออกจากคิวแล้ว สถานะเงินไม่เปลี่ยน';
      if(!proofFocus)draw();
    }catch{close.disabled=false;line.textContent='ยังปิดไม่สำเร็จ · กดอีกครั้ง หรือโหลดหน้าใหม่'}
  }
  function renderDetail(r){detail.hidden=false;detailGrid.replaceChildren();const pid=pick(r,['proof_id','id']);const kind=categoryOf(r), member=['signup','renewal'].includes(kind);
    for(const id of ['job-bind','job-suggest']){const section=document.getElementById(id);if(section)section.hidden=member||Boolean(r.session_binding?.bound)}
    const typePicker=document.getElementById('slip-type');memberEl('email').value=r.member_email||'';memberEl('package').value='';if(typePicker){typePicker.hidden=member||Boolean(r.session_binding?.bound||r.payment_ref||r.session_id);chooseType(member&&manualMemberEligible(r)?'member':typePicker.hidden?'job':'')}
    showWebTwin(r);
    document.getElementById('detail-title').textContent=customerDisplay(r)+' · '+money(r.evidence_amount_thb).replace(' บาท',' บาท');
    document.getElementById('detail-note').textContent=[r.status==='pending'?'รอตรวจ':r.status,bindingLabel(r)||(kind==='unresolved'&&r.customer_display_state==='matched'?'ยังไม่ทราบประเภทหรืองาน':labels[kind]),channel(r),jobText(r),transferTime(r),r.review_hint,r.matched_by_email?'จับคู่จากอีเมลที่ลูกค้ากรอก':''].filter(Boolean).join(' · ');
    document.getElementById('extract-slip').hidden=r.has_private_image===false;
    const continueUrl=new URL('/internal/admin/payments',location.origin);continueUrl.searchParams.set('proof_id',pid);const sid=pick(r,['session_id','job_ref','session_ref','job_id']);if(sid)continueUrl.searchParams.set('session_id',sid);continueUrl.searchParams.set('mmd_worker_view','existing');if(r.membership_bill==='signup'&&r.customer_display_state==='missing'&&r.payment_ref)continueUrl.search='?payment_ref='+encodeURIComponent(r.payment_ref);document.getElementById('continue-review').href=continueUrl.pathname+continueUrl.search;for(const [label,keys] of detailFields){let value=label==='ลูกค้า'?customerDisplay(r):pick(r,keys);
    if(keys[0]==='paid_at'||keys[0]==='received_at')value=paymentTime(value);
    if(label==='ยอดที่คาด'&&!Number(value))continue;if(label==='สถานะ'&&value==='pending')value='รอตรวจ';if(label==='ช่องทางรับ')value=channel(r);
    if(label==='ประเภทเงิน')value=r.slip_category&&categoryOf(r)!=='other'?labels[categoryOf(r)]:stageLabel(value);
    if(label==='สถานะสมาชิก'&&!r.customer_display_state)continue;
    if(label==='สถานะสมาชิก'&&!value)value='ยังยืนยันสถานะไม่ได้';
    if(keys.includes('evidence_amount_thb')||keys.includes('expected_amount_thb'))value=money(value);if(!value)continue;const cell=node('div','detail-cell'),dt=node('dt','',label),dd=node('dd','',value);cell.dataset.field=keys[0];cell.append(dt,dd);detailGrid.append(cell)}const duplicate=r.session_binding?.duplicate_of_proof_id;if(duplicate){const cell=node('div','detail-cell'),dt=node('dt','','ความสัมพันธ์หลักฐาน'),dd=node('dd','','รายการซ้ำของ '+duplicate);cell.append(dt,dd);detailGrid.append(cell)}evidence.replaceChildren();evidence.textContent='กำลังเปิดหลักฐานส่วนตัว…';if(r.has_private_image===false&&!r.held_reference){++evidenceRequest;evidence.textContent=r.evidence_preview_url?'เปิดตรวจยอดเพื่อดูไฟล์ต้นฉบับ':'ไม่มีภาพแนบ · ตรวจรายการโอนกับธนาคารก่อนยืนยัน'}else void loadEvidence(pid,r.held_reference);const knownAmount=Number(pick(r,['evidence_amount_thb','proof_amount_thb','amount_thb','amount']));if(!member&&knownAmount>0&&!sid&&!r.session_binding)void loadSuggestions(knownAmount,pick(r,['paid_at','transfer_at']))}
  function chooseDecision(decision){if(ownerLocked||decisionBusy)return;if(decisionRequest&&decisionRequest.decision!==decision)return;pendingDecision=decision;document.getElementById('decision-confirm').hidden=false;document.getElementById('decision-prompt').textContent=decision==='issue'?'ยืนยันบันทึกปัญหานี้เป็น audit note โดยไม่เปลี่ยนสถานะเงิน?':'ยืนยันบันทึกการปฏิเสธหลักฐานเป็น audit note โดยไม่เปลี่ยนสถานะเงิน?'}
  async function submitDecision(){if(decisionBusy||!pendingDecision)return;const reason=document.getElementById('decision-reason'),statusLine=document.getElementById('decision-status'),proofId=proofFocus;if(!proofId)return;if(!decisionRequest){const detailText=reason.value.trim();if(detailText.replace(/\s/g,'').length===0){statusLine.textContent='กรุณาระบุเหตุผลก่อน';return}decisionRequest={proof_id:proofId,decision:pendingDecision,admin_reason:'เหตุผลผู้ดูแล: '+detailText,idempotency_key:crypto.randomUUID()}}decisionBusy=true;document.getElementById('confirm-decision').disabled=true;statusLine.textContent='กำลังบันทึกผล…';try{const res=await fetch('/v1/admin/payments/review',{method:'POST',credentials:'include',cache:'no-store',headers:{'content-type':'application/json',accept:'application/json','Idempotency-Key':decisionRequest.idempotency_key},body:JSON.stringify(decisionRequest)});const body=await res.json().catch(()=>null);if(!res.ok||body?.ok!==true)throw new Error('decision_unconfirmed');statusLine.textContent=(body.decision==='issue'?'บันทึกปัญหาแล้ว':'บันทึกการปฏิเสธแล้ว')+' · สถานะเงินไม่เปลี่ยน\\nเหตุผล: '+reason.value.trim()+'\\nเลขบันทึก: '+(body.audit_event_id||decisionRequest.idempotency_key);document.getElementById('decision-confirm').hidden=true;document.getElementById('log-issue').disabled=true;document.getElementById('reject-proof').disabled=true;decisionRequest=null;pendingDecision=null;reason.disabled=true}catch{statusLine.textContent='ยังยืนยันผลไม่ได้ · กดส่งคำขอเดิมอีกครั้งเพื่อให้ระบบตรวจ idempotency';document.getElementById('confirm-decision').textContent='ส่งคำขอเดิมอีกครั้ง'}finally{decisionBusy=false;document.getElementById('confirm-decision').disabled=false}}
  async function heldImage(ref){
    const base='/v1/admin/payments/held-images';let cursor='';
    for(let page=0;page<20;page++){
      const data=await bindingApi(base+(cursor?'?cursor='+encodeURIComponent(cursor):''));
      const item=data.items?.find(x=>x.reference===ref);
      if(item?.image_url?.startsWith(base+'/image?id='))return item.image_url;
      if(!data.next_cursor||item)break;cursor=data.next_cursor;
    }
    throw Error('held_image_unavailable')
  }
  async function loadEvidence(pid,ref){clearOwner();const request=++evidenceRequest;if(evidenceUrl){URL.revokeObjectURL(evidenceUrl);evidenceUrl=''}try{const res=await fetch(ref?await heldImage(ref):'/v1/admin/payments/evidence?proof_id='+encodeURIComponent(pid),{credentials:'include',cache:'no-store',headers:{accept:'image/*,application/pdf'}});if(!res.ok)throw new Error('evidence_unavailable');const type=(res.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();if(!type.startsWith('image/')&&type!=='application/pdf')throw new Error('evidence_type_unavailable');const blob=await res.blob();if(!blob.size)throw new Error('evidence_empty');if(request!==evidenceRequest)return;evidenceUrl=URL.createObjectURL(blob);evidence.replaceChildren();if(type.startsWith('image/')){const img=node('img');img.alt='หลักฐานการชำระเงินส่วนตัว';img.src=evidenceUrl;evidence.append(img);const full=node('a','','เปิดภาพเต็ม / ซูมในแท็บใหม่');full.href=evidenceUrl;full.target='_blank';full.rel='noopener noreferrer';evidence.append(full);if(memberEl('').hidden)void prepareOwner(bindingPreview?{session_id:bindingPreview.session_id,payment_stage:bindingPreview.payment_stage}:null)}else{const a=node('a','','เปิด PDF หลักฐานในแท็บใหม่');a.href=evidenceUrl;a.target='_blank';a.rel='noopener noreferrer';evidence.append(a)}}catch{if(request!==evidenceRequest)return;evidence.replaceChildren();evidence.textContent='โหลดภาพสลิปไม่ได้ ';const retry=node('button','','ลองเปิดภาพอีกครั้ง');retry.type='button';retry.addEventListener('click',()=>loadEvidence(pid,ref));evidence.append(retry)}}
  function draw(){if(loadState!=='ready')return;renderTotals();if(panel&&!sessionFocus&&!proofFocus){panel.hidden=!records.length;summary()}
    list.replaceChildren();const rows=filtered();for(const r of rows){const e=row(r);if(e)list.append(e)}if(!rows.length){status.dataset.kind='';status.textContent=records.length?'ไม่พบรายการที่ตรงกับคำค้นหาหรือตัวกรอง':(sessionFocus?'ยังไม่มีสลิปที่รอตรวจของงานนี้ · อาจยังไม่ได้อัปโหลดหรือถูกตรวจแล้ว':'ยังไม่มีสลิปที่รอตรวจในคิวล่าสุด')}else{status.dataset.kind='';status.textContent='แสดง '+rows.length+' จาก '+records.length+' รายการที่โหลด'+(sessionFocus?' · เฉพาะงาน '+sessionFocus:'')+(proofFocus&&rows.some(r=>pick(r,['proof_id','id'])===proofFocus)?' · พบ Proof ID ที่ส่งมา':'')}}
  function facets(){for(const [id,keys,label] of filters){const select=document.getElementById(id);select.replaceChildren(new Option(label,''));const vals=[...new Set(records.map(r=>pick(r,keys)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'th'));for(const v of vals)select.append(new Option(id==='channel-filter'?channelName(v):id==='stage-filter'?stageLabel(v):v,v))}}
  function showSeparated(rows){
    const panel=document.getElementById('separated-proofs');
    if(!panel)return;
    panel.replaceChildren();
    panel.hidden=!rows.length;
    if(!rows.length)return;
    const outgoing=rows.filter(row=>row.direction==='outgoing').length;
    const review=rows.length-outgoing;
    const parts=[];
    const groups=new Set(rows.filter(row=>row.direction==='outgoing').map(row=>row.payout_group).filter(Boolean));
    if(outgoing)parts.push('เงินออก '+outgoing+' ใบ'+(groups.size?' ('+groups.size+' รายการ)':''));
    const seen=new Set();
    if(review)parts.push('รอตรวจทิศทาง '+review+' ใบ');
    panel.append(node('summary','',parts.join(' · ')));
    panel.append(node('p','',rows.some(row=>row.direction==='unavailable')?
      'อ่านทะเบียนเงินออกไม่ได้ · พักการรับเงินไว้ก่อน กรุณาโหลดใหม่':
      'แยกจากยอดรับเงิน · นับตามจำนวนภาพ อาจมีหลายภาพต่อหนึ่งธุรกรรม'));
    for(const row of rows){
      const card=node('div','detail-cell');
      const same=row.payout_group&&seen.has(row.payout_group);
      const label=row.direction==='outgoing'?(same?'ภาพเพิ่มของรายการที่ ':'เงินออก รายการที่ ')+row.payout_group:'รอตรวจว่าเป็นเงินเข้าหรือออก';
      if(row.payout_group)seen.add(row.payout_group);
      card.append(node('strong','',[label,row.model_name,same?'':money(row.amount_thb)].filter(Boolean).join(' · ')));
      const date=Number.isFinite(Date.parse(row.occurred_at))?new Date(row.occurred_at).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'}):'';
      card.append(node('small','',[date,row.proof_id].filter(Boolean).join(' · ')));
      if(row.has_image&&/^[A-Za-z0-9_-]{1,120}$/.test(row.proof_id)){
        const a=node('a','','เปิดหลักฐาน');
        a.href='/v1/admin/payments/evidence?proof_id='+encodeURIComponent(row.proof_id);
        a.target='_blank';a.rel='noopener noreferrer';card.append(a);
      }
      panel.append(card);
    }
    panel.open=Boolean(proofFocus)||rows.some(row=>row.direction==='unavailable');
  }
  async function load(){clearOwner();showSeparated([]);if(detail)detail.hidden=true;const version=++loadVersion;
    controller?.abort();controller=null;scans.clear();onlyIssues=false;running=false;hintsRequested=false;
    if(panel)panel.hidden=true;if(totals)totals.hidden=true;
    recent=null;loadState='loading';records=[];uploadPanel.hidden=true;status.dataset.kind='';status.textContent='กำลังค้นหาสลิป… 0%';list.replaceChildren();try{const queueUrl=new URL('/v1/admin/payments/review-queue',location.origin);queueUrl.searchParams.set('limit','100');queueUrl.searchParams.set('include_context','1');if(proofFocus)queueUrl.searchParams.set('proof_id',proofFocus);if(sessionFocus)queueUrl.searchParams.set('session_id',sessionFocus);const res=await fetch(queueUrl.pathname+queueUrl.search,{credentials:'include',cache:'no-store',headers:{accept:'application/json'}});const body=await res.json().catch(()=>null);if(version!==loadVersion)return;if(!res.ok||body?.ok!==true)throw new Error(res.status===401||res.status===403?'auth':body?.error||'queue_unavailable');const data=body?.data&&typeof body.data==='object'?body.data:body;if(!Array.isArray(data?.items)||(sessionFocus&&(data.scope!=='session'||data.session_id!==sessionFocus)))throw new Error('queue_incomplete');const separated=Array.isArray(data.separated_proofs)?data.separated_proofs:[];showSeparated(separated);const rows=data.items;records=rows.map(flattened);const stamp=Date.now();records.sort((a,b)=>{const av=Date.parse(pick(a,['received_at','created_at'])),bv=Date.parse(pick(b,['received_at','created_at']));return(Number.isNaN(bv)?-stamp:bv)-(Number.isNaN(av)?-stamp:av)});loadState='ready';facets();draw();if(!proofFocus&&!sessionFocus&&records.some(eligible))void loadHints(version);if(sessionFocus)status.textContent+=' · โหลดครบ 100%';
    if(!sessionFocus&&!proofFocus&&panel&&records.length)void scanQueue(version,5);
    if(sessionFocus){document.getElementById('queue-scope').textContent='ค้นสลิปที่รอตรวจของงานนี้โดยตรง';document.getElementById('upload-job').textContent='งาน: '+sessionFocus;uploadPanel.hidden=false;}const focused=proofFocus&&records.find(r=>pick(r,['proof_id','id'])===proofFocus);if(focused)renderDetail(focused);else if(proofFocus&&separated.some(row=>row.proof_id===proofFocus)){status.textContent='แยกหลักฐานนี้ออกจากคิวรับเงินแล้ว'}else if(proofFocus){status.dataset.kind='';status.textContent='Proof ID ที่ระบุไม่อยู่ในคิว · อาจถูกตรวจแล้วหรือไม่อยู่ในรายการที่อ่านได้'}else if(proofIds.length){status.dataset.kind='error';status.textContent='ลิงก์ Proof ID ไม่ชัดเจน (ว่าง ซ้ำ หรือไม่ถูกต้อง) · ไม่เลือกสลิปให้ กรุณาเลือกจากคิวเอง'}}catch(error){if(version!==loadVersion)return;loadState='error';records=[];list.replaceChildren();status.dataset.kind='error';status.textContent=error.message==='auth'?'เซสชันผู้ดูแลหมดอายุหรือไม่มีสิทธิ์ · เข้าสู่ระบบแล้วลองใหม่':error.message==='payment_session_missing'?'ไม่พบงานนี้ · กลับไปตรวจลิงก์จากรายการงาน':'โหลดสลิปไม่สำเร็จ · กดโหลดคิวล่าสุดเพื่อลองใหม่'}}
  document.getElementById('upload-form').addEventListener('submit',async event=>{event.preventDefault();const button=document.getElementById('upload-submit'),message=document.getElementById('upload-status'),file=document.getElementById('upload-file').files[0];if(button.disabled||!sessionFocus||loadState!=='ready')return;if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10*1024*1024){message.textContent='เลือกรูป JPG, PNG หรือ WebP ขนาดไม่เกิน 10 MB';return}button.disabled=true;message.textContent='กำลังอัปโหลด… 0%';try{const form=new FormData();form.set('file',file);form.set('session_id',sessionFocus);form.set('source_channel',document.getElementById('upload-source').value);form.set('payment_stage',document.getElementById('upload-stage').value);const res=await fetch('/studio/api/payments/slip-intake',{method:'POST',credentials:'include',body:form});const body=await res.json().catch(()=>null);if(!res.ok||body?.ok!==true||!/^[-A-Za-z0-9_]{1,120}$/.test(body.proof_id||''))throw new Error('upload_failed');message.textContent=body.duplicate?'พบสลิปนี้ในระบบแล้ว · ไม่ได้สร้างซ้ำ':'อัปโหลดครบ 100% · รอตรวจ ยังไม่ยืนยันรับเงิน';const link=node('a','','เปิดตรวจสลิป');link.href=(typeof body.review_path==='string'&&/^\\/internal\\/admin\\/payments(?:\\/historical-backfill)?\\?proof_id=[A-Za-z0-9_-]+$/.test(body.review_path))?body.review_path:'/internal/admin/payments?proof_id='+encodeURIComponent(body.proof_id);message.append(link);await load()}catch{message.textContent='ยังยืนยันการอัปโหลดไม่ได้ หรือข้อมูลไม่ตรงงาน · ลองใหม่ด้วยภาพเดิม ระบบตรวจสลิปซ้ำให้'}finally{button.disabled=false}});
  document.getElementById('extract-slip').addEventListener('click',async()=>{const button=document.getElementById('extract-slip'),message=document.getElementById('extract-status');if(button.disabled||!proofFocus)return;button.disabled=true;suggestionVersion++;suggestionList.replaceChildren();suggestionAmount=0;bindingReset();suggestionStatus.textContent='รอผลอ่านสลิป';message.textContent='กำลังอ่านสลิป… 20%';try{const response=await fetch('/v1/admin/payments/review',{method:'POST',credentials:'include',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify({action:'extract_evidence',proof_id:proofFocus})});const data=await response.json();if(!response.ok||data?.ok!==true)throw Error(data?.error||'extraction_unavailable');const result=data.result||{};if(!(Number(result.amount_thb)>0))throw Error(data.extraction_error||'amount_not_found');const displayedTime=paymentTime(result.paid_at);for(const [key,label,value] of [['evidence_amount_thb','ยอดที่อ่านจากสลิป',money(result.amount_thb)],['paid_at','โอนเมื่อ',displayedTime||'ยังอ่านเวลาไม่ได้']]){let cell=detailGrid.querySelector?.('[data-field="'+key+'"]');if(!cell){cell=node('div','detail-cell');cell.dataset.field=key;detailGrid.append(cell)}cell.replaceChildren(node('dt','',label),node('dd','',value))}message.textContent='อ่านครบ 100% · ยอด '+money(result.amount_thb)+(displayedTime?' · โอนเมื่อ '+displayedTime:'')+' · ข้อมูลรอตรวจ ยังไม่ได้บันทึกหรือยืนยันเงินเข้า';void loadSuggestions(Number(result.amount_thb),result.paid_at||'');}catch(error){message.textContent='อ่านสลิปไม่สำเร็จ · '+error.message+' · ตรวจยอดจากภาพและเปิดหน้าตรวจรับเงินต่อ';}finally{button.disabled=false}});
  const ownerButton=document.getElementById('owner-approve'),ownerNote=document.getElementById('owner-note');
  const ownerDialog=document.getElementById('owner-dialog'),ownerConfirm=document.getElementById('owner-confirm'),ownerCheck=document.getElementById('owner-check'),ownerReceipt=document.getElementById('owner-receipt');
  let ownerPlan=null,ownerVersion=0,ownerLocked=false;
  const isMember=stage=>['membership','signup','renewal','member_renewal'].includes(stage);
  function ownerRows(s,receipt){
    const box=document.createDocumentFragment(),dl=node('dl','owner-table');
    const rows=[['ลูกค้า',s.customer],['อีเมลสมาชิก',s.member_email],['ประเภท',isMember(s.stage)?'สมาชิก':stageLabel(s.stage)],['แพ็กเกจ',s.package_code?String(s.package_code).toUpperCase():''],['งาน',s.session_id],['ผู้ให้บริการ',s.model],['วันที่นัด',s.job_date],['Payment ref',(receipt&&receipt.payment_ref)||s.payment_ref],['Proof ID',proofFocus],['เลขบันทึก',receipt&&receipt.audit_event_id]];
    for(const [label,value] of rows){if(!value)continue;const row=node('div');row.append(node('dt','',label),node('dd','',String(value)));dl.append(row)}
    box.append(node('div','owner-total',money(s.amount)),dl);
    if(!receipt&&s.remaining!=null)box.append(node('p','owner-line','คงเหลือหลังรับ '+(s.remaining===s.amount?'0 บาท':money(s.remaining-s.amount))));
    if(!receipt&&s.limited_check)box.append(node('p','owner-line alert','ตรวจสลิปซ้ำได้ไม่ครบ กรุณาตรวจรายการซ้ำเอง'));
    return box;
  }
  function clearOwner(){
    ownerVersion++;ownerPlan=null;
    if(ownerDialog&&ownerDialog.open)ownerDialog.close();
    if(ownerConfirm)ownerConfirm.disabled=true;
    if(ownerButton){ownerButton.hidden=true;ownerButton.disabled=true;}
    if(ownerNote&&!ownerLocked)ownerNote.textContent='';
  }
  async function prepareOwner(selection=null){
    if(!ownerButton||ownerLocked||!proofFocus||!evidenceUrl)return;
    clearOwner();
    const version=ownerVersion;
    ownerNote.textContent='กำลังตรวจลูกค้า ยอด และรายการซ้ำ…';
    try{
      const {summary:s}=await bindingApi('/v1/admin/payments/review',{action:'owner_preview',proof_id:proofFocus,selection});
      if(version!==ownerVersion||ownerLocked)return;
      const row=records.find(r=>proofKey(r)===proofFocus);
      if(!row||!s||!s.customer||!Number.isFinite(s.amount)||s.amount<=0||Number(row.evidence_amount_thb)!==s.amount||
        (s.proof_id&&s.proof_id!==proofFocus)||
        (selection && (s.stage!==selection.payment_stage||(selection.payment_stage==='membership'?(s.member_email!==selection.member_email||s.package_code!==selection.package_code||Boolean(s.session_id)):s.session_id!==selection.session_id)))||
        (!selection && row.payment_ref && s.payment_ref!==row.payment_ref)||
        (!selection && row.session_id && row.session_id!==s.session_id)){
        ownerNote.textContent='ข้อมูลเปลี่ยน โปรดโหลดรายการใหม่';return;
      }
      ownerPlan={action:'owner_receive',proof_id:proofFocus,selection,snapshot:s.snapshot,summary:s};
      ownerNote.textContent='ตรวจยอดเงินเข้าบัญชีก่อนกดยืนยัน';
      ownerButton.textContent=selection?.payment_stage==='membership'?'ตรวจสอบก่อนรับค่าสมาชิก':selection?'ตรวจสอบก่อนผูกงานและรับเงิน':'ตรวจสอบก่อนรับเงิน';
      ownerButton.hidden=false;ownerButton.disabled=false;
      if(selection)ownerButton.scrollIntoView?.({block:'center'});
    }catch(e){
      if(version!==ownerVersion)return;
      ownerNote.textContent=e.message==='owner_required'?'':e.message==='owner_receipt_reconcile'?
        'มีคำขอรับเงินแล้ว ตรวจประวัติรายการก่อน ห้ามลงยอดซ้ำ':e.message==='owner_duplicate_review'?
        'ยังยืนยันไม่ได้ โปรดตรวจสลิปซ้ำ':boundJob(records.find(r=>proofKey(r)===proofFocus))?
        'รอตรวจเงินเข้า · เปิดตรวจยอดและหลักฐาน':'ตรวจข้อมูลไม่ครบ เลือกงานหรือเปิดตรวจยอดและหลักฐาน';
    }
  }
  function ownerBlocked(){return ownerLocked||bindingBusy||bindingRequest||decisionBusy||pendingDecision||decisionRequest}
  function ownerSelectionStale(plan){if(!plan.selection)return false;if(plan.selection.payment_stage==='membership'){const current=memberSelection();return memberEl('').hidden||current.member_email!==plan.selection.member_email||current.package_code!==plan.selection.package_code;}return plan.selection.session_id!==bindEl('job').value||plan.selection.payment_stage!==bindEl('stage').value;}
  for(const id of ['email','package'])memberEl(id).addEventListener('input',()=>{if(!ownerLocked){clearOwner();memberEl('status').textContent='ข้อมูลเปลี่ยน · ตรวจสมาชิกและยอดใหม่';}});
  memberEl('preview').addEventListener('click',async()=>{if(ownerBlocked()||memberEl('').hidden||!evidenceUrl)return;const selection=memberSelection();if(!selection.member_email.includes('@')||!['standard','premium'].includes(selection.package_code)){memberEl('status').textContent='ระบุอีเมลและแพ็กเกจให้ครบ';clearOwner();return;}memberEl('status').textContent='กำลังตรวจทะเบียนเดิม…';await prepareOwner(selection);memberEl('status').textContent=ownerPlan?.selection?.payment_stage==='membership'?'ตรวจพบสมาชิกตรงกัน · ตรวจยอดก่อนยืนยัน':'ยังไม่สามารถยืนยันการจับคู่ กรุณาตรวจทะเบียนและหลักฐาน';});
  ownerButton?.addEventListener('click',()=>{
    if(!ownerPlan||ownerDialog.open||ownerBlocked())return;
    if(ownerSelectionStale(ownerPlan)){clearOwner();return;}
    ownerCheck.replaceChildren(ownerRows(ownerPlan.summary,null));
    ownerConfirm.textContent=ownerPlan.selection?.payment_stage==='membership'?'ยืนยันรับค่าสมาชิก':ownerPlan.selection?'ยืนยันผูกงานและรับเงิน':'ยืนยันรับเงิน';
    ownerConfirm.disabled=false;ownerDialog.showModal();
  });
  document.getElementById('owner-back')?.addEventListener('click',()=>{ownerConfirm.disabled=true;if(ownerDialog.open)ownerDialog.close()});
  ownerDialog?.addEventListener('cancel',()=>{ownerConfirm.disabled=true});
  function showOwnerReceipt(r,plan){
    const s=plan.summary,write=r.membership_write_through;
    ownerReceipt.replaceChildren(node('h3','owner-title',r.idempotent||r.duplicate||r.money_truth_already_changed?'รับเงินไว้แล้ว':'รับเงินแล้ว'),ownerRows(s,r));
    if(isMember(s.stage)||isMember(r.payment_stage)||r.manual_membership_review_required||write){
      const granted=write?.status==='materialized'||(r.entitlement_materialized===true&&!write?.status);
      const manual=r.manual_membership_review_required||write?.manual_reconciliation_required;
      const packageCode=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9_-]*$/i.test(value.trim())?value.trim().toLowerCase():'';
      const wanted=packageCode(s.package_code),got=packageCode(write?.package_code);
      if(granted&&!manual&&(!wanted||!got)){
        ownerReceipt.append(node('p','owner-line alert','ข้อมูลแพ็กเกจไม่ครบ ยังยืนยันสิทธิ์สมาชิกไม่ได้ กรุณาตรวจสิทธิ์ก่อนแจ้งลูกค้า ห้ามรับเงินซ้ำ'));
      }else if(granted&&!manual&&wanted!==got){
        ownerReceipt.append(node('p','owner-line alert','แพ็กเกจที่ระบบให้ ('+got.toUpperCase()+') ไม่ตรงกับที่ตรวจ ('+wanted.toUpperCase()+') กรุณาตรวจสิทธิ์ก่อนแจ้งลูกค้า'));
      }else if(granted&&!manual){
        const date=write?.expire_at||r.membership_expire_at;
        const until=date&&Number.isFinite(Date.parse(date))?new Intl.DateTimeFormat('th-TH',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Bangkok'}).format(new Date(date)):'';
        ownerReceipt.append(node('p','owner-line ok',[write?.action==='renewal'?'ต่ออายุสมาชิกแล้ว':'ยืนยันสิทธิ์สมาชิกแล้ว',got.toUpperCase(),until?'ถึง '+until:''].filter(Boolean).join(' · ')));
      }else ownerReceipt.append(node('p','owner-line alert','ระบบยังไม่ยืนยันสิทธิ์สมาชิก กรุณาตรวจสิทธิ์ก่อนแจ้งลูกค้า'));
    }
    if(r.audit_write_failed||r.manual_audit_required)ownerReceipt.append(node('p','owner-line alert','ต้องตรวจบันทึกประวัติ ห้ามรับเงินซ้ำ'));
  }
  ownerConfirm?.addEventListener('click',async()=>{
    const plan=ownerPlan;
    if(!plan||!ownerDialog.open||ownerBlocked())return;
    if(ownerSelectionStale(plan)){clearOwner();return;}
    ownerLocked=true;ownerVersion++;ownerConfirm.disabled=true;ownerDialog.close();ownerButton.disabled=true;ownerButton.hidden=true;
    for(const id of ['log-issue','reject-proof','binding-save','binding-preview','binding-jobs','binding-stage','binding-job','member-context-email','member-context-package','member-context-preview','type-member','type-job','extract-slip','refresh']){
      const el=document.getElementById(id);if(el)el.disabled=true;
    }
    ownerNote.textContent='กำลังตรวจยอดล่าสุดและบันทึก…';
    try{
      const r=await bindingApi('/v1/admin/payments/review',{action:plan.action,proof_id:plan.proof_id,selection:plan.selection,snapshot:plan.snapshot});
      if(r.proof_id!==proofFocus||r.decision!=='approve'||r.authority!=='payments-worker'||
        (plan.summary.payment_ref&&r.payment_ref&&r.payment_ref!==plan.summary.payment_ref)||
        !(r.money_truth_changed===true||r.money_truth_already_changed===true))throw Error('unconfirmed');
      ownerNote.textContent='';
      showOwnerReceipt(r,plan);
      ownerReceipt.scrollIntoView?.({block:'center'});
    }catch(e){
      ownerNote.textContent=e.message==='owner_receipt_reconcile'?'มีคำขอรับเงินแล้ว ตรวจประวัติรายการก่อน ห้ามลงยอดซ้ำ':
        e.message==='owner_snapshot_changed'?'ข้อมูลเปลี่ยน โปรดโหลดรายการใหม่':
        'ยังยืนยันผลไม่ได้ ตรวจสถานะรายการเดิมก่อน ห้ามลงยอดซ้ำ';
      ownerButton.textContent='โหลดสถานะล่าสุด';ownerButton.hidden=false;
      ownerButton.disabled=false;
      ownerButton.addEventListener('click',()=>location.reload(),{once:true});
    }
  });
  let bindingPreview=null,bindingRequest=null,bindingBusy=false;
  const bindEl=id=>document.getElementById('binding-'+id);
  async function bindingApi(url,body){const response=await fetch(url,{credentials:'include',cache:'no-store',...(body?{method:'POST',headers:{'content-type':'application/json',...(body.idempotency_key?{'Idempotency-Key':body.idempotency_key}:{})},body:JSON.stringify(body)}:{})});const data=await response.json();if(!response.ok||data.ok!==true)throw Error(data.error||'binding_unavailable');return data;}
  let suggestionAmount=0,suggestionPaidAt='',suggestionVersion=0;
  const suggestionStatus=document.getElementById('suggestion-status'),suggestionList=document.getElementById('suggestion-list');
  const stageLabel=stage=>({deposit:'มัดจำ',final:'ยอดคงเหลือ',full:'เต็มจำนวน'}[stage]||stage);
  async function loadSuggestions(amount,paidAt){
    suggestionAmount=Number(amount)||0;suggestionPaidAt=paidAt||'';
    const version=++suggestionVersion;suggestionList.replaceChildren();bindingReset();
    if(!(suggestionAmount>0)){suggestionStatus.textContent='อ่านยอดจากสลิปก่อนค้นหางาน';return;}
    suggestionStatus.textContent='กำลังหางานยอดตรงและใกล้เคียง… 20%';
    try{const data=await bindingApi('/v1/admin/payments/review-queue?view=recent_jobs&limit=100');if(version!==suggestionVersion)return;
      if(!Array.isArray(data.jobs))throw Error('jobs_unavailable');
      const candidates=suggestPaymentJobs(jobsFor(records.find(r=>pick(r,['proof_id','id'])===proofFocus),data.jobs),suggestionAmount,suggestionPaidAt);
      suggestionStatus.textContent='ค้นครบ 100% · '+(candidates.length?'พบ '+candidates.length+' รายการที่อาจตรง':'ไม่พบงานที่ยังขาดหลักฐานและยอดใกล้เคียงใน 100 งานล่าสุด · เลือกงานเองด้านล่างได้');
      for(const candidate of candidates){
        const button=node('button','suggestion');button.type='button';
        button.append(node('strong','',(candidate.exact?'ยอดตรง':'ยอดใกล้เคียง')+' · '+money(candidate.expected_amount_thb)+' · '+stageLabel(candidate.payment_stage)));
        button.append(node('span','',[candidate.customer_name||'ไม่พบชื่อลูกค้า',candidate.model_name||'ไม่พบชื่อน้อง',candidate.job_date||'ไม่พบวันงาน',candidate.start_time||''].filter(Boolean).join(' · ')));
        button.append(node('small','',(candidate.exact?'ส่วนต่าง 0 บาท':'สลิป'+(candidate.difference_thb>0?'มากกว่า':'น้อยกว่า')+'ยอดงาน '+money(Math.abs(candidate.difference_thb)))+' · ยังไม่พบหลักฐานของรายการนี้ · '+candidate.session_id));
        button.append(node('span','','เลือกงานนี้และตรวจการจับคู่ →'));
        button.addEventListener('click',()=>{if(bindingBusy||bindingRequest||version!==suggestionVersion)return;bindingReset();
          const option=node('option','',[candidate.customer_name||'ลูกค้า',candidate.model_name,candidate.job_date,candidate.session_id].filter(Boolean).join(' · '));option.value=candidate.session_id;
          bindEl('job').replaceChildren(option);bindEl('job').value=candidate.session_id;bindEl('stage').value=candidate.payment_stage;
          bindEl('status').textContent='เลือกงานแล้ว · กำลังตรวจการจับคู่';bindEl('preview').click();
        });suggestionList.append(button);
      }
    }catch(error){if(version===suggestionVersion)suggestionStatus.textContent='ค้นหางานไม่สำเร็จ · กดค้นหาอีกครั้งหรือเลือกงานด้านล่าง';}
  }
  document.getElementById('suggestion-refresh').addEventListener('click',()=>{void loadSuggestions(suggestionAmount,suggestionPaidAt)});
  function bindingReset(){clearOwner();if(bindingBusy||bindingRequest)return;bindingPreview=null;bindEl('save').disabled=true;bindEl('checked').checked=false;}
  bindEl('job').addEventListener('change',bindingReset);bindEl('stage').addEventListener('change',bindingReset);
  bindEl('jobs').addEventListener('click',async()=>{if(ownerLocked||bindingBusy||bindingRequest)return;bindingReset();bindingBusy=true;bindEl('jobs').disabled=true;bindEl('status').textContent='กำลังโหลดงาน… 20%';try{const data=await bindingApi('/v1/admin/payments/review-queue?view=recent_jobs&limit=100');if(!Array.isArray(data.jobs))throw Error('jobs_unavailable');bindEl('job').replaceChildren(new Option('เลือกงาน',''));for(const j of data.jobs){if(j.session_id)bindEl('job').append(new Option([j.client_name||j.customer_name||'ลูกค้า',j.model_name||'',j.job_date||'',j.session_id].join(' · '),j.session_id));}bindingPreview=null;bindEl('save').disabled=true;bindEl('status').textContent='โหลดครบ 100% · '+data.jobs.length+' งาน';}catch(e){bindEl('status').textContent='โหลดงานไม่สำเร็จ · '+e.message;}finally{bindingBusy=false;bindEl('jobs').disabled=false;}});
  bindEl('preview').addEventListener('click',async()=>{if(ownerLocked||bindingBusy||bindingRequest||!proofFocus)return;clearOwner();bindingPreview=null;bindEl('save').disabled=true;bindEl('checked').checked=false;bindingBusy=true;bindEl('status').textContent='กำลังตรวจการจับคู่… 20%';const sid=bindEl('job').value,stage=bindEl('stage').value;try{if(!sid)throw Error('กรุณาเลือกงาน');const data=await bindingApi('/v1/admin/payments/review-queue?'+new URLSearchParams({view:'bind_session',proof_id:proofFocus,session_id:sid,payment_stage:stage}));if(bindEl('job').value!==sid||bindEl('stage').value!==stage)return;bindingPreview=data;void prepareOwner({session_id:sid,payment_stage:stage});bindEl('status').textContent=[data.client_name,data.model_name,data.job_date,'คงเหลือ '+money(data.remaining_amount_thb),'ตรวจครบ 100%'].join(' · ');bindEl('save').disabled=false;}catch(e){bindEl('status').textContent='ยังจับคู่ไม่ได้ · '+e.message;}finally{bindingBusy=false;}});
  bindEl('save').addEventListener('click',async()=>{if(ownerLocked||bindingBusy||!bindingPreview)return;if(!bindingRequest){const reason=bindEl('reason').value.trim();if(!bindEl('checked').checked||reason.length<10){bindEl('status').textContent='ตรวจสลิปและระบุเหตุผลอย่างน้อย 10 ตัวอักษร';return;}clearOwner();bindingRequest={action:'bind_session',proof_id:proofFocus,session_id:bindingPreview.session_id,payment_stage:bindingPreview.payment_stage,expected_snapshot:bindingPreview.snapshot,evidence_checked:true,admin_reason:reason,idempotency_key:crypto.randomUUID()};}bindingBusy=true;bindEl('save').disabled=true;for(const id of ['job','stage','reason','checked','preview','jobs'])bindEl(id).disabled=true;try{await bindingApi('/v1/admin/payments/review',bindingRequest);bindEl('status').textContent='ผูกงานแล้ว · ยังไม่ยืนยันเงินเข้า';bindingPreview=null;await load();}catch(e){bindEl('status').textContent='ยังยืนยันผลบันทึกไม่ได้ · '+e.message+' · กดบันทึกซ้ำเพื่อตรวจคำขอเดิม';bindEl('save').disabled=false;}finally{bindingBusy=false;}});
  matchFilter?.addEventListener('change',draw);
  search.addEventListener('input',draw);for(const [id] of filters)document.getElementById(id).addEventListener('change',draw);document.getElementById('refresh').addEventListener('click',load);document.getElementById('log-issue').addEventListener('click',()=>chooseDecision('issue'));document.getElementById('reject-proof').addEventListener('click',()=>chooseDecision('reject'));document.getElementById('confirm-decision').addEventListener('click',submitDecision);document.getElementById('cancel-decision').addEventListener('click',()=>{if(!decisionRequest){pendingDecision=null;document.getElementById('decision-confirm').hidden=true}});void load();
  globalThis.addEventListener?.('pagehide',()=>{controller?.abort();if(evidenceUrl)URL.revokeObjectURL(evidenceUrl)});
})();
</script></body></html>`;

export function isMoneyControlWorkerHomeRequest(path, method = "GET") {
  const verb = String(method || "GET").toUpperCase();
  return (verb === "GET" || verb === "HEAD") && String(path || "").replace(/\/+$/g, "") === "/internal/admin/payments";
}

export function handleMoneyControlWorkerHome(request) {
  if (wantsPaymentsWorkspace(request.url)) return handlePaymentsWorkspacePage(request);
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store, private",
    "x-mmd-route-owner": "admin-worker-money-control-home",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; font-src https://cdn.prod.website-files.com; script-src 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data: blob:; font-src https://cdn.prod.website-files.com; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
    "x-robots-tag": "noindex, nofollow",
  });
  const held = new URL(request.url).searchParams.get('view') === 'held-images';
  const page = held ? renderHeldDocumentPage(PAGE) : PAGE.replace('<main>', `<main>${heldDocumentNavigation(false)}`);
  return new Response(request.method === "HEAD" ? null : page, { status: 200, headers });
}

