/* Confirmation Compact Hard Lock. Page footer after the Draft skin and main runtime.
 * The runtime owns amounts, branding, consent and actions. No requests or stored data.
 */
(() => {
  "use strict";
  const id = "mmd-confirmation-compact";
  if (document.getElementById(id)) return;
  const routes = ["/sigil/confirm/job-model", "/sigil/confirm/job-confirmation", "/sigil/confirm/job-partner", "/sigil/confirm/payment-confirmation"];
  if (!routes.includes(location.pathname.replace(/\/$/, "")) &&
      !document.querySelector("#mmd-payment-confirmation, #mmd-model-confirm-v15, #mmd-job-confirm-v16")) return;
  const style = document.createElement("style");
  style.id = id;
  style.textContent = `
html,body{margin:0!important;background:#101214!important}
html body [data-confirm-surface],html body [data-confirm-surface] *{box-sizing:border-box}
html body [data-confirm-surface] [hidden]{display:none!important}
html body #mmd-model-confirm-v15[data-confirm-surface],html body #mmd-job-confirm-v16[data-confirm-surface]{padding:0!important}
html body #mmd-payment-confirmation.atelier[data-atelier-world][data-confirm-surface] .atelier-hero{display:none!important}
html body #mmd-payment-confirmation.atelier[data-atelier-world][data-confirm-surface] .mpc-shell{padding:12px 0 28px!important;gap:10px!important;grid-template-columns:1fr auto!important}
html body #mmd-payment-confirmation.atelier[data-confirm-surface][data-atelier-world] .mpc-card{width:100%!important;min-width:0!important;max-width:none!important;padding:0!important;margin:0!important}
html body #mmd-payment-confirmation.atelier[data-confirm-surface][data-atelier-world] .mpc-quote-layout{display:flex!important;flex-direction:column;gap:12px}
html body #mmd-payment-confirmation.atelier[data-confirm-surface] .mpc-language{min-height:38px!important;height:38px;width:auto;padding:0 10px!important}
html body #mmd-payment-confirmation.atelier[data-confirm-surface] .mpc-brand{min-height:42px!important}
html body #mmd-payment-confirmation.atelier[data-confirm-surface] .mpc-quote-cover{width:100%;margin:0!important;padding:16px 18px!important}
html body #mmd-payment-confirmation.atelier[data-confirm-surface] .mpc-quote-row{padding:6px 0!important;font-size:15px!important;line-height:1.55!important}
html body #mmd-payment-confirmation.atelier[data-confirm-surface] .mpc-summary:not(:has(>:not([hidden]))){display:none}
html body #mmd-payment-confirmation.atelier[data-confirm-surface] .mpc-status{margin:12px 0!important}
html body #mmd-payment-confirmation.atelier[data-confirm-surface] .mpc-actions{margin-top:14px!important}
html body [data-confirm-surface] .confirmation-fold{margin:0;border:1px solid #48423a;border-radius:12px;overflow:hidden;background:#1a1d1f;color:#fff8ee;min-width:0}
html body [data-confirm-surface] .confirmation-fold>summary{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:13px 16px;cursor:pointer;min-height:48px;font:500 14px/1.6 "SĪGIL Text",sans-serif;list-style:none}
.confirmation-fold>summary::-webkit-details-marker{display:none}
.confirmation-fold>summary:after{content:"";width:7px;height:7px;flex:none;border:solid #dec18d;border-width:0 1.5px 1.5px 0;transform:rotate(45deg);margin:-4px 2px 0 0}
.confirmation-fold[open]>summary:after{transform:rotate(225deg);margin:4px 2px 0 0}
.confirmation-fold[open]>summary{border-bottom:1px solid #48423a}
.confirmation-fold>section{margin:0!important;border:0!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__grid{display:grid!important;grid-template-columns:1fr!important;gap:12px!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__header{border:none!important;margin-bottom:6px!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__pricing>div{padding:7px 0!important;font-size:15px;line-height:1.5}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__card--pricing{padding:16px 18px!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__pricing .is-total b{font-size:21px!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__bill-note{font-size:14px!important;margin:3px 0 6px!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__card--pricing>.mjc16__map{display:flex;align-items:center;justify-content:center;width:100%;margin-top:10px;padding:10px 12px}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__confirm:not(:has([data-c-status]:not([hidden]),[data-c-retry]:not([hidden]))){display:none!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__footer{display:none!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__paycta{margin-top:14px}
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__wrap{padding:12px 0 30px!important;display:flex!important;flex-direction:column;gap:12px!important}
html body #mmd-model-confirm-v15[data-confirm-surface] :is(.mm15__card,.mm15__confirm){width:100%!important;max-width:none!important;margin:0!important}
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__header{margin:0!important}
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__rows{padding:0 14px}
html body #mmd-model-confirm-v15[data-confirm-surface] [data-mmd-model-work-nav]{order:9}
html body [data-confirm-surface] [data-confirm-intro]{isolation:isolate;overflow:hidden}
@media(max-width:767px){
html body :is(#mmd-payment-confirmation,#mmd-job-confirm-v16,#mmd-model-confirm-v15)[data-confirm-surface] :is(.mpc-shell,.mjc16__wrap,.mm15__wrap){box-sizing:border-box!important;width:calc(100vw - 32px)!important;margin-inline:auto!important;max-width:none!important}
html body :is(#mmd-payment-confirmation,#mmd-job-confirm-v16,#mmd-model-confirm-v15)[data-confirm-surface] [data-confirm-intro]{min-height:242px!important}
}
html body :is(#mmd-job-confirm-v16,#mmd-model-confirm-v15,#mmd-payment-confirmation).atelier[data-confirm-surface="private"][data-atelier-world] .mpc-brand img,
html body :is(#mmd-job-confirm-v16,#mmd-model-confirm-v15)[data-confirm-surface="private"] :is(.mjc16__brand,.mm15__brand) img[data-sg],
html[data-model-job-brand] body #mmd-model-confirm-v15[data-confirm-surface="private"] .mm15__brand img{
  margin: -8px -10px!important;object-fit:contain!important;width:102px!important;height:58px!important;max-width:102px!important;transform:none!important
}
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__card>h2,
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__payout::before,
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__card--pricing>.mjc16__section-kicker{display:none!important}
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__payout{display:grid!important;grid-template-columns:1fr auto!important;align-items:center!important;margin:12px 0 0!important;padding:0!important;border:0!important;gap:8px!important}
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__payout>strong{font-size:23px!important;white-space:nowrap}
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__payout>span{font-size:16px!important}
html body #mmd-model-confirm-v15[data-confirm-surface] [data-m-payout-breakdown]{grid-column:1/-1;grid-row:1;border:none!important;margin:0!important;padding:0 0 12px!important;border-bottom:1px solid #494846!important}
html body #mmd-model-confirm-v15[data-confirm-surface] [data-m-payout-breakdown] strong{font-size:16px!important}
html body #mmd-model-confirm-v15[data-confirm-surface] [data-m-payout-breakdown-title]{display:none}
html body #mmd-model-confirm-v15[data-confirm-surface] [data-m-payout-breakdown-rows] small{font-size:15px!important;line-height:1.65!important;color:#e4d8c7!important}
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__confirm{padding:16px!important}
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__check{margin:0 0 12px!important;font-size:15px!important}
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__primary{margin:0!important}
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__confirm details{margin-top:12px}
html body #mmd-model-confirm-v15[data-confirm-surface] [data-m-map]{margin:10px 14px}
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__intro>p{font-size:14px!important;max-width:38ch}
html body #mmd-payment-confirmation.atelier[data-atelier-world][data-confirm-surface] .mpc-quote-layout>.confirmation-fold{margin:0!important;width:100%!important;max-width:none!important;padding:0!important;justify-self:stretch!important;align-self:stretch!important}
html body #mmd-payment-confirmation.atelier[data-atelier-world][data-confirm-surface] .mpc-quote-layout>.confirmation-fold>summary{padding:12px 16px!important;min-height:46px!important;display:flex!important;width:100%!important;font-size:14px!important;background:transparent!important;border:0!important}
html body #mmd-payment-confirmation.atelier[data-atelier-world][data-confirm-surface] .mpc-quote-cover h2{margin:0 0 7px!important}
html body #mmd-payment-confirmation.atelier[data-confirm-surface] .mpc-quote-cover .mpc-quote-row{padding:5px 0!important}
html body #mmd-payment-confirmation.atelier[data-confirm-surface] .mpc-quote-row[data-reason]{border:0!important;font-size:14px!important;color:#ddcaa3!important}
html body #mmd-payment-confirmation.atelier[data-confirm-surface] .mpc-quote-row[data-reason] dd{font-weight:400!important}
html body #mmd-payment-confirmation.atelier[data-confirm-surface] .mpc-progress{margin:16px 0 8px!important}
html body #mmd-payment-confirmation.atelier[data-confirm-surface] .mpc-progress li{color:#d7c9b7!important;border-color:#55524d!important}
html body #mmd-payment-confirmation.atelier[data-confirm-surface] .mpc-progress li:is(.is-done,.is-current){border-color:#dfbd80!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__card--pricing > h2{font-size:19px!important;margin:0 0 6px!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__pricing>[data-c-discount-note]{margin:0!important;padding:2px 0 7px!important;color:#dfc99e!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__pricing>div{padding:6px 0!important;margin:0!important;min-height:0!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__pricing>div:has([data-c-deposit][data-empty]){display:none!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__pricing>[data-c-service-items]{padding:0!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__wrap>.confirmation-fold{margin-top:12px!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__pricing>[data-public-deposit-policy]{font-size:13px!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__pricing .is-total{border-top:1px solid #504435!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__pricing>.confirmation-fold{margin-top:8px}
html body [data-confirm-surface] .rate-info{grid-column:1/-1;display:grid;gap:7px;color:#dbd0bf;font-size:15px}
html body [data-confirm-surface] .rate-info>div{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
html body [data-confirm-surface] .rate-info b{color:#fff8ee;font-weight:500;white-space:nowrap}
html body [data-confirm-surface] .rate-info small{color:#e3bd7c;font-size:13px}
html body [data-confirm-surface] [data-pricing-source] {display:none!important}
@media(min-width:960px){
html body #mmd-payment-confirmation.atelier[data-atelier-world][data-confirm-surface] .mpc-card{display:grid!important;grid-template-columns:1.15fr 1fr;align-content:start;align-items:start;gap:0 22px}
html body #mmd-payment-confirmation.atelier[data-atelier-world][data-confirm-surface] .mpc-quote-layout{grid-column:1;grid-row:2/9}
html body #mmd-payment-confirmation.atelier[data-atelier-world][data-confirm-surface] .mpc-card>[data-confirm-intro]{grid-column:1/-1}
html body #mmd-payment-confirmation.atelier[data-atelier-world][data-confirm-surface] .mpc-card>:not([data-confirm-intro],.mpc-quote-layout){grid-column:2}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__grid{grid-template-columns:1fr 1.17fr!important;align-items:start;gap:12px 20px!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__grid>.mjc16__card--pricing{grid-column:2;grid-row:1/4}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__wrap>.confirmation-fold{width:calc((100% - 20px)/2.17);margin-top:12px}
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__wrap{display:grid!important;grid-template-columns:1.15fr 1fr!important;align-items:start;gap:14px 20px!important}
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__wrap>:is(header,.mm15__intro,nav){grid-column:1/-1}
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__wrap>.mm15__confirm{padding:24px!important}
}
html body #mmd-model-confirm-v15[data-confirm-surface] [data-m-payout-breakdown-rows]>div:has(.rate-info)>strong{white-space:nowrap;color:#fff8ee}
html body #mmd-model-confirm-v15[data-confirm-surface] [data-m-payout-breakdown-rows]>div:has(.rate-info)>strong::before{content:"สุทธิ ";font-size:13px;font-weight:400;color:#ddcaa3}
html body #mmd-model-confirm-v15[data-confirm-surface] [data-m-payout-breakdown-rows]>div:has(.rate-info)>span{color:#e3bd7c;font-size:14px}
html body #mmd-model-confirm-v15[data-confirm-surface] [data-m-payout-breakdown-rows]>div:has(.rate-info)>small{display:none!important}
html body #mmd-model-confirm-v15[data-confirm-surface] [data-mmd-model-work-nav]{grid-column:1/-1}
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__wrap>.mm15__card {grid-column:1}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__grid{grid-auto-rows:min-content!important;align-content:start!important}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__grid>.confirmation-fold{grid-column:1}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__grid>.confirmation-fold:has([data-session-tracker]){grid-row:2}
@media(min-width:960px){
html body #mmd-model-confirm-v15[data-confirm-surface] .mm15__wrap>.mm15__confirm{grid-column:2}
html body #mmd-job-confirm-v16[data-confirm-surface] .mjc16__grid{grid-template-rows:min-content min-content 1fr!important}
}
`;
  document.head.append(style);

  function fold(node, label) {
    if (!node || node.parentElement.classList.contains("confirmation-fold")) return;
    const details = document.createElement("details");
    details.className = "confirmation-fold";
    const summary = document.createElement("summary");
    summary.textContent = label;
    node.before(details);
    details.append(summary, node);
  }
  function refresh() {
    const map=document.querySelector("[data-m-map]"),rowset=document.querySelector(".mm15__rows");
    if(map&&rowset&&rowset.parentNode.matches("details")&&!rowset.parentNode.contains(map))rowset.after(map);
    const trackerBox = document.querySelector('[data-session-tracker]')?.closest('details');
    const jobGrid=document.querySelector('.mjc16__grid');
    if (trackerBox && jobGrid && trackerBox.parentElement!==jobGrid) jobGrid.append(trackerBox);
    const language = document.documentElement.lang || "th";
    const text = language.startsWith("zh")
      ? ["工作详情", "照片与其他信息"]
      : language.startsWith("en")
        ? ["Job details", "Photo and additional information"]
        : ["รายละเอียดงาน", "รูปและข้อมูลเพิ่มเติม"];
    const quote=document.querySelector(".mpc-quote-layout");
    if (quote) {
      const sections=quote.querySelectorAll(".mpc-quote-cover");
      const first=sections[0], bill=sections[1];
      if (first?.querySelector("h2") && !first.hidden) {
        fold(first,first.querySelector('h2').textContent);
        first.querySelector('h2').hidden=true;
        const sum=first.parentNode.querySelector("summary"),title=first.querySelector("h2").textContent;
        if(sum.textContent!==title)sum.textContent=title;
      }
      if (bill?.querySelector("details") && bill.querySelector("dl")) {
        const dl=bill.querySelector('dl'),details=bill.querySelector('details');
        const reason=Array.from(details.querySelectorAll('dt')).find(dt=>['รายละเอียดส่วนลด','Discount details','优惠详情'].includes(dt.textContent));
        if(reason && dl.children[1]){
          reason.parentNode.dataset.reason="";
          dl.children[1].after(reason.parentNode);
        }
        details.hidden = !details.querySelector("dt");
      }
    }
    const job = document.querySelector("#mmd-job-confirm-v16 .mjc16__card--job");
    fold(job, text[0]);
    if (job) {
      const values = ["[data-c-model]", "[data-c-date]", "[data-c-time]"]
        .map(selector => job.querySelector(selector)?.textContent.trim())
        .filter(value => value && value !== "—");
      const summary = job.parentElement.querySelector("summary");
      const label = text[0] + (values.length ? " · " + values.join(" · ") : "");
      if (summary.textContent !== label) summary.textContent = label;
    }
    fold(document.querySelector(".mmd-model-current-photo-v1"), text[1]);
    const tracker = document.querySelector("[data-session-tracker]");
    fold(tracker, text[0]);
    if(tracker){
      const st=tracker.parentNode.querySelector("summary"),label=language.startsWith('en')?'Job status':language.startsWith('zh')?'工作状态':'ติดตามสถานะงาน';
      if(st.textContent!==label)st.textContent=label;
    }
    const modelRows = document.querySelector("#mmd-model-confirm-v15 .mm15__rows");
    fold(modelRows, text[0]);
    if (modelRows) {
      const values = ["[data-m-client]", "[data-m-date]", "[data-m-time]"]
        .map(selector => modelRows.querySelector(selector)?.textContent.trim())
        .filter(value => value && value !== "—");
      const summary = modelRows.parentElement.querySelector("summary");
      const label = text[0] + (values.length ? " · " + values.join(" · ") : "");
      if (summary.textContent !== label) summary.textContent = label;
    }
    for (const root of document.querySelectorAll(".confirmation-fold")) {
      if (root.hasAttribute("data-mmd-payment-fold") || root.closest(".mpc-quote-layout") || (job && root.contains(job)) || (modelRows && root.contains(modelRows)) || (tracker && root.contains(tracker))) continue;
      const summary = root.querySelector("summary");
      if (summary.textContent !== text[1]) summary.textContent = text[1];
    }
  }

  function refreshRates() {
    const deposit = document.querySelector("[data-c-deposit]");
    if (deposit) deposit.toggleAttribute("data-empty", /^฿?0(\.00)?$/.test(deposit.textContent.trim()));
    for (const note of document.querySelectorAll("[data-m-payout-breakdown-rows] small")) {
      const old = note.nextElementSibling?.matches(".rate-info") ? note.nextElementSibling : null;
      // Keep the native breakdown when the runtime supplies a different format.
      const parsed = document.documentElement.lang.startsWith("th") &&
        note.textContent.match(/(\d[\d,]*(?:\.\d+)?) THB · .*?([+−-]?\d[\d,]*(?:\.\d+)?) THB$/);
      if (!parsed) {
        note.removeAttribute("data-pricing-source");
        old?.remove();
        continue;
      }
      if (old && old.dataset.source === note.textContent) continue;
      const rates = document.createElement("div");
      rates.className = "rate-info";
      rates.dataset.source = note.textContent;
      for (const [label, value] of [["Standard Rate", parsed[1]], ["ปรับเรทงานนี้", parsed[2]]]) {
        const line = document.createElement("div");
        const amount = document.createElement("b");
        amount.textContent = value + " THB";
        line.append(label, amount);
        rates.append(line);
      }
      note.setAttribute("data-pricing-source", "");
      if (old) old.replaceWith(rates);
      else note.after(rates);
    }
  }

  let scheduled = false;
  function render() {
    scheduled = false;
    refresh();
    refreshRates();
  }
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(render);
  }
  function start() {
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    render();
  }
  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
})();
