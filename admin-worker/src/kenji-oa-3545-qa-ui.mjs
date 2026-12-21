// Owner-facing presentation only. Kept as static text so Worker bundling cannot
// rename helpers inside an inline function serialized with Function#toString.
export const KENJI_OA_QA_CSS = String.raw`
/* The canonical console and the compatibility views keep their own markup. */
html[data-kenji-admin]:root {
  color-scheme:light;--background:#fff;--foreground:#272b30;--surface:#f3f4f6;--surface-foreground:#272b30;
  --card:#fff;--card-foreground:#272b30;--primary:#fed7aa;--primary-foreground:#272b30;
  --secondary:#fff;--secondary-foreground:#272b30;--muted-foreground:#545c66;--border:#c7ccd2;
  --border-soft:#edf0f3;--gold:#9a4a0b;--gold-soft:#fff7ed;--gold-foreground:#272b30;--ring:#9a4a0b;
  --sidebar:#fff;--sidebar-foreground:#272b30;--sidebar-accent:#fed7aa;--sidebar-accent-foreground:#272b30;
}
html[data-kenji-admin] body .table-text {font-size:16px!important;line-height:1.65!important}
html[data-kenji-admin] body .meta-text {font-size:14px!important;line-height:1.6!important;color:#545c66!important}
html[data-kenji-admin] body :is(.bg-card,.bg-sidebar,.bg-surface) {background:#fff!important;color:#272b30!important}
html[data-kenji-admin] body [aria-label="ห้องหลัก"] a[aria-current="page"] {background:#fed7aa!important;color:#272b30!important}
html body #kenjiQaEntry#kenjiQaEntry,
html body #kenjiQaDialog#kenjiQaDialog,
html body #kenjiOa3545Qa#kenjiOa3545Qa,
html body #kenjiQaReceipt#kenjiQaReceipt {
  --mqa-ink:#272b30;--mqa-muted:#545c66;--mqa-line:#c7ccd2;--mqa-soft:#f3f4f6;
  --mqa-action:#fed7aa;--mqa-accent:#9a4a0b;--mqa-ok:#286442;--mqa-error:#a12535;
  box-sizing:border-box;color:var(--mqa-ink)!important;background:#fff!important;
  font:16px/1.65 "LINE Seed Sans TH","Noto Sans Thai",Tahoma,system-ui,sans-serif;
  text-align:left;overflow-wrap:anywhere;color-scheme:light;
}
html body #kenjiQaEntry#kenjiQaEntry {display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 20px;border-bottom:1px solid var(--mqa-line);position:relative;z-index:10}
html body #kenjiQaEntry#kenjiQaEntry[hidden] {display:none!important}
html body #kenjiQaEntry#kenjiQaEntry p {margin:0;font-size:14px;color:var(--mqa-muted)!important}
html body #kenjiQaEntry#kenjiQaEntry nav {display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:#fff!important}
html body #kenjiQaDialog#kenjiQaDialog {width:min(1040px,calc(100% - 24px));max-height:calc(100dvh - 24px);padding:0;border:1px solid var(--mqa-line);border-radius:18px;box-shadow:0 18px 60px #272b3033}
html body #kenjiQaDialog::backdrop {background:#272b3080}
html body #kenjiOa3545Qa#kenjiOa3545Qa {max-width:1080px;margin:0 auto;padding:20px;border:0;border-radius:0;box-shadow:none}
html body #kenjiOa3545Qa#kenjiOa3545Qa * {box-sizing:border-box;-webkit-text-fill-color:currentColor!important}
html body #kenjiOa3545Qa#kenjiOa3545Qa [hidden] {display:none!important}
html body #kenjiOa3545Qa#kenjiOa3545Qa :is(h2,h3,h4,p) {margin:0;color:var(--mqa-ink)!important;line-height:1.55}
html body #kenjiOa3545Qa#kenjiOa3545Qa h2 {font-size:24px;letter-spacing:-.025em}
html body #kenjiOa3545Qa#kenjiOa3545Qa h3 {font-size:18px}
html body #kenjiOa3545Qa#kenjiOa3545Qa h4 {font-size:17px}
html body #kenjiOa3545Qa#kenjiOa3545Qa :is(p,.mqa__hint) {color:var(--mqa-muted)!important;font-size:14px}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__heading {display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:16px}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__heading p {margin-top:5px}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__kicker {color:var(--mqa-accent)!important;font-size:13px;font-weight:700;letter-spacing:.04em}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__status {padding:9px 12px;background:var(--mqa-soft)!important;border-radius:9px;margin:10px 0;font-size:14px;color:var(--mqa-muted)!important}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__status[data-error=true] {color:var(--mqa-error)!important;border-left:3px solid var(--mqa-error)}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__counts {display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:18px}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__count {padding:12px 14px;border:1px solid var(--mqa-line);border-radius:12px;background:#fff!important}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__count span {display:block;font-size:14px;color:var(--mqa-muted)!important}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__count strong {display:block;font-size:24px;color:var(--mqa-ink)!important;line-height:1.4}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__grid {display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);gap:22px;align-items:start}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__grid>.mqa__section:nth-child(1) {grid-column:1;grid-row:1}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__grid>.mqa__section:nth-child(2) {grid-column:2;grid-row:1 / span 2}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__grid>.mqa__section:nth-child(3) {grid-column:1;grid-row:2}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__section {min-width:0;padding:0;margin:0 0 20px;background:#fff!important}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__step {display:flex;align-items:center;gap:9px;margin-bottom:12px}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__step>span {flex:0 0 28px;height:28px;display:grid;place-items:center;border-radius:50%;background:var(--mqa-action)!important;color:var(--mqa-ink)!important;font-size:14px;font-weight:700}
html body #kenjiOa3545Qa#kenjiOa3545Qa label {display:block;font-size:14px;font-weight:700;margin-bottom:6px;color:var(--mqa-ink)!important}
html body #kenjiOa3545Qa#kenjiOa3545Qa :is(input,textarea,select) {display:block;width:100%;min-height:44px;max-width:100%;font:inherit!important;line-height:1.6!important;border:1px solid #929ba6!important;border-radius:9px;background:#fff!important;color:var(--mqa-ink)!important;padding:10px 12px;margin-bottom:12px}
html body #kenjiOa3545Qa#kenjiOa3545Qa textarea {min-height:100px;resize:vertical}
html body :is(#kenjiOa3545Qa#kenjiOa3545Qa,#kenjiQaEntry#kenjiQaEntry,#kenjiQaReceipt#kenjiQaReceipt) :is(button,.mqa__link) {
  display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;max-width:100%;padding:9px 14px;
  border:1px solid var(--mqa-line)!important;border-radius:9px;background:#fff!important;color:var(--mqa-ink)!important;
  font:inherit!important;font-size:15px!important;font-weight:650!important;line-height:1.5!important;white-space:normal;text-align:center;
  text-decoration:none;box-shadow:none!important;transform:none!important;cursor:pointer;
}
html body :is(#kenjiOa3545Qa#kenjiOa3545Qa,#kenjiQaEntry#kenjiQaEntry) button.mqa__primary {background:var(--mqa-action)!important;border-color:#c47a38!important}
html body :is(#kenjiOa3545Qa#kenjiOa3545Qa,#kenjiQaEntry#kenjiQaEntry,#kenjiQaReceipt#kenjiQaReceipt) :is(button,a):hover {background:#fff7ed!important;border-color:var(--mqa-accent)!important}
html body #kenjiOa3545Qa#kenjiOa3545Qa #mqa-job-trial {margin-bottom:16px}
html body #kenjiOa3545Qa#kenjiOa3545Qa #mqa-job-trial button[aria-pressed="true"] {background:var(--mqa-action)!important;border-color:var(--mqa-accent)!important}
html body #kenjiOa3545Qa#kenjiOa3545Qa #mqa-job-trial [aria-live]:not(:empty) {margin:12px 0}
html body #kenjiOa3545Qa#kenjiOa3545Qa button:disabled {background:var(--mqa-soft)!important;color:var(--mqa-muted)!important;cursor:wait;opacity:1}
html body :is(#kenjiOa3545Qa#kenjiOa3545Qa,#kenjiQaEntry#kenjiQaEntry,#kenjiQaReceipt#kenjiQaReceipt) :focus-visible {outline:3px solid var(--mqa-accent)!important;outline-offset:3px}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__actions {display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__joblink {display:inline-flex;align-items:center;min-height:46px;padding:0 16px;border-radius:12px;font-weight:700;background:#26372e;color:white!important;text-decoration:none}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__joblink:focus-visible {outline:3px solid #bc6405;outline-offset:3px}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__bubble {padding:18px;border:1px solid var(--mqa-line);border-radius:16px;background:#fff!important;margin:10px 0;box-shadow:0 4px 14px #272b3008}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__bubble p {font-size:16px;white-space:pre-wrap;margin-top:8px;color:var(--mqa-ink)!important}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__cta {padding:10px 12px;border:1px solid var(--mqa-line);border-radius:8px;margin-top:10px;text-align:center;font-size:16px;color:var(--mqa-ink)!important;background:var(--mqa-soft)!important;font-weight:700}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__cta:first-of-type {background:var(--mqa-action)!important}
html body #kenjiOa3545Qa#kenjiOa3545Qa details {background:#fff!important;border:1px solid var(--mqa-line);border-radius:10px;padding:10px 12px;margin-top:10px}
html body #kenjiOa3545Qa#kenjiOa3545Qa summary {min-height:28px;cursor:pointer;font-size:14px;font-weight:700;color:var(--mqa-ink)!important}
html body #kenjiOa3545Qa#kenjiOa3545Qa code {display:block;font:13px/1.6 ui-monospace,monospace;white-space:pre-wrap;word-break:break-word;margin:6px 0 12px;color:var(--mqa-muted)!important}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__result {display:inline-block;padding:3px 8px;border-radius:6px;background:var(--mqa-soft)!important;font-size:14px;color:var(--mqa-muted)!important}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__result[data-state=pass] {color:var(--mqa-ok)!important}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__result[data-state=fail] {color:var(--mqa-error)!important}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__summary {border-top:1px solid var(--mqa-line);padding-top:18px}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__case-row {display:flex;gap:12px;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--mqa-line);font-size:14px}
html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__case-row:last-child {border-bottom:0}
html body #kenjiQaReceipt#kenjiQaReceipt {margin:14px 0;padding:12px;border:1px solid var(--mqa-line);border-radius:10px;font-size:14px}
html body #kenjiQaReceipt#kenjiQaReceipt p {color:var(--mqa-muted)!important;margin:5px 0}
@media(max-width:680px) {
  html body #kenjiQaEntry#kenjiQaEntry {padding:12px;gap:10px;align-items:stretch;flex-direction:column}
  html body #kenjiOa3545Qa#kenjiOa3545Qa {padding:14px 4px}
  html body #kenjiQaDialog#kenjiQaDialog #kenjiOa3545Qa {padding:16px}
  html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__grid {grid-template-columns:minmax(0,1fr);gap:0}
  html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__grid>.mqa__section:nth-child(n) {grid-column:auto;grid-row:auto}
  html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__heading {flex-wrap:wrap}
  html body #kenjiOa3545Qa#kenjiOa3545Qa h2 {font-size:22px}
  html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__counts {gap:8px}
  html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__count {padding:10px}
  html body #kenjiOa3545Qa#kenjiOa3545Qa .mqa__actions>* {flex:1 1 160px}
}
@media(prefers-reduced-motion:reduce) {html[data-kenji-admin] * {scroll-behavior:auto!important}}
`;

export const KENJI_OA_QA_SCRIPT = String.raw`
(function () {
  "use strict";
  function mount() {
    if (document.getElementById("kenjiOa3545Qa")) return;
    document.documentElement.dataset.kenjiAdmin = "owner";
    const root = document.getElementById("mmdKenjiAdminV1");
    const panel = root && root.querySelector('[data-panel="qa"]');
    if (root && !panel) return; // A failed legacy asset load is not a new QA page.
    const api = "/v1/admin/kenji/qa/line-oa";
    const el = (tag, text, className) => {
      const node = document.createElement(tag);
      if (text !== undefined) node.textContent = text;
      if (className) node.className = className;
      return node;
    };
    const add = (parent, tag, text, className) => {const node = el(tag, text, className);parent.append(node);return node;};
    const button = (parent, text, action, primary) => {
      const node = add(parent, "button", text, primary ? "mqa__primary" : "");
      node.type = "button";node.addEventListener("click", action);return node;
    };
    const step = (parent, number, title) => {
      const section = add(parent, "section", undefined, "mqa__section");
      const heading = add(section, "div", undefined, "mqa__step");
      add(heading, "span", number);add(heading, "h3", title);return section;
    };
    let suite = [], selectedId = "A1", variant = 0, busy = false, customBusy = false;
    let loadedAt = null, customResult = null, returnFocus = null;
    const evidence = new Map();
    const states = {pending:"ยังไม่ทดสอบ",pass:"ผ่าน",fail:"ไม่ผ่าน",blocked:"ติดเงื่อนไข"};
    let dialog = null;
    if (!panel) {
      const entry = el("section");entry.id = "kenjiQaEntry";
      const copy = add(entry, "div");add(copy, "strong", "Kenji Admin · ตรวจคำตอบก่อนใช้จริง");
      add(copy, "p", "สอนคำตอบ → ทดสอบ LINE OA → ตรวจสรุป → Use Live");
      const entryResult = add(copy, "p", "ผล LINE OA · ยังไม่ทดสอบ");entryResult.id = "mqa-entry-result";
      const entryActions = add(entry, "nav");entryActions.setAttribute("aria-label", "งานหลักของ Kenji");
      const teachLink = add(entryActions,"a","สอน / แก้คำตอบ","mqa__link");teachLink.href="/internal/admin/kenji?view=teach";
      button(entryActions, "ทดสอบ LINE OA", openQa, true);
      const knowledgeLink = add(entryActions,"a","คำตอบที่บันทึก","mqa__link");knowledgeLink.href="/internal/admin/kenji?view=knowledge";
      document.body.prepend(entry);
      dialog = el("dialog");dialog.id = "kenjiQaDialog";dialog.setAttribute("aria-labelledby", "mqa-title");
      document.body.append(dialog);
      dialog.addEventListener("close", () => {if (returnFocus && returnFocus.isConnected) returnFocus.focus();});
      const syncRoute = () => {
        const active = location.pathname.replace(/\/+$/, "") === "/internal/admin/kenji";
        entry.hidden = !active;
        if (active) document.documentElement.dataset.kenjiAdmin = "owner";
        else {
          delete document.documentElement.dataset.kenjiAdmin;
          if (dialog.open) dialog.close();
        }
      };
      new MutationObserver(syncRoute).observe(document.body, {childList:true,subtree:true});
      window.addEventListener("popstate", syncRoute);
      document.addEventListener("click", () => setTimeout(syncRoute,0));
      syncRoute();
    }
    const box = el("section");box.id = "kenjiOa3545Qa";box.setAttribute("aria-labelledby", "mqa-title");
    (panel || dialog).prepend(box);
    if (panel) {
      // Replace only the original QA placeholder; retain any other existing tools.
      Array.from(panel.children).forEach(node => {
        if (node === box) return;
        if (node.classList.contains("ka__title") || /อยู่ใน build order ถัดไป/.test(node.textContent)) node.hidden = true;
      });
      const nav = root.querySelector(".kso-nav") || root.querySelector(".ka__nav");
      if (nav && !nav.querySelector('[data-tab="qa"]')) {
        const trigger = button(nav, "ทดสอบ LINE OA", () => {});trigger.dataset.tab = "qa";
      }
      root.addEventListener("click", event => {
        if (event.target.closest('[data-tab="qa"]')) setTimeout(openQa, 0);
      });
    }
    const heading = add(box, "div", undefined, "mqa__heading");
    const intro = add(heading, "div");add(intro, "span", "LINE OA · คู่มือ #3545", "mqa__kicker");
    const title = add(intro, "h2", "ทดสอบคำตอบและปุ่ม CTA");title.id = "mqa-title";title.tabIndex = -1;
    add(intro, "p", "เลือกคำสั่ง ดูคำตอบ แล้วบันทึกผลที่ทดสอบใน LINE จริง");
    if (dialog) button(heading, "ปิดการทดสอบ", () => dialog.close());
    const counts = add(box, "div", undefined, "mqa__counts");
    const sourceCount = add(counts, "div", undefined, "mqa__count");add(sourceCount, "span", "ตรวจชุดคำสั่ง");
    const sourceValue = add(sourceCount, "strong", "ยังไม่ตรวจ");sourceValue.id = "mqa-source-count";
    add(sourceCount, "span", "ผลจากโค้ดชุดนี้");
    const liveCount = add(counts, "div", undefined, "mqa__count");add(liveCount, "span", "ทดสอบใน LINE จริง");
    const liveValue = add(liveCount, "strong", "0 / 13");liveValue.id = "mqa-live-count";
    const liveHint = add(liveCount, "span", "ยังไม่ทดสอบ 13 เคส");
    const status = add(box, "p", "โหมดตรวจคำตอบ · ไม่มีการส่งข้อความหาลูกค้า", "mqa__status");
    status.id = "mqa-status";status.setAttribute("role", "status");

    const autoEvidence=add(box,"details");autoEvidence.id="mqa-payment-evidence";
    add(autoEvidence,"summary","QA Evidence · LINE LIFF Payment 2027");
    add(autoEvidence,"p","22 หน้าเดิม · บันทึกผลจากเซิร์ฟเวอร์ QA อัตโนมัติ ไม่ใช่การรับเงินจริง","mqa__hint");
    const evidenceStatus=add(autoEvidence,"p","เปิดเพื่ออ่านหลักฐานล่าสุด","mqa__status");evidenceStatus.setAttribute("role","status");
    const evidenceControls=add(autoEvidence,"div",undefined,"mqa__actions");
    const filterLabel=add(evidenceControls,"label","แสดง");filterLabel.htmlFor="mqa-auto-filter";
    const evidenceFilter=add(evidenceControls,"select");evidenceFilter.id="mqa-auto-filter";
    [["remaining","เฉพาะที่ยังไม่ผ่าน"],["all","ทุกจุดตรวจ"]].forEach(([value,label])=>{const o=add(evidenceFilter,"option",label);o.value=value;});
    const evidenceRows=add(autoEvidence,"div");
    const evidenceHistory=add(autoEvidence,"details");add(evidenceHistory,"summary","เลขอ้างอิงสมัครล่าสุด (ปกปิด)");
    const evidenceHistoryRows=add(evidenceHistory,"div");
    const prior=add(autoEvidence,"details");add(prior,"summary","ใช้หลักฐานเดิมต่อ · ไม่ต้องทดสอบซ้ำ");
    add(prior,"p","17/17 คำสั่งเดิม · 27/27 สมัครจำลอง · 6/6 คำสั่ง Payment · 7/7 guard จำลอง");
    add(prior,"p","LINE QA เปิดหน้าเลือกแพ็กเกจจริงแล้ว (B1 บางส่วน); QA-A / QA-C ยืนยันสลิปจำลองและมีใบรับ 13 ธ.ค. 2569");
    add(prior,"p","ผลเดิมแยกจากผลบันทึกอัตโนมัติใหม่ ไม่ยกระดับ fixture เป็นผลผ่านเงินจริง","mqa__hint");
    const priorLink=add(prior,"a","อ่านหลักฐาน LINE และใบรับ QA #3577","mqa__link");priorLink.href="https://github.com/MMD-Prive/mmd-workers/pull/3577#issuecomment-7698788258";priorLink.target="_blank";priorLink.rel="noopener noreferrer";
    const evidenceLink=add(autoEvidence,"a","หลักฐานเดิมและงานค้าง #3577","mqa__link");evidenceLink.href="https://github.com/MMD-Prive/mmd-workers/pull/3577#issuecomment-7699318357";evidenceLink.target="_blank";evidenceLink.rel="noopener noreferrer";
    let autoData=null,autoBusy=false,autoTimer=null;
    const autoStates={pass:"ผ่านเฉพาะจุดตรวจ",fail:"ไม่ผ่าน",blocked:"ติดเงื่อนไข",observed:"เปิดเส้นทางแล้ว · ยังไม่ยืนยันผล",pending:"ยังไม่มีหลักฐาน"};
    const autoLogin={verified:"LINE ยืนยันแล้ว",session_verified:"เซสชันยืนยันแล้ว",not_verified:"ยังไม่ยืนยัน",unknown:"ไม่ทราบ"};
    const autoReasons={stale_receipt:"รายการเดิมต้องตรวจสอบ",not_linked:"ไม่พบการเชื่อมสมาชิก",no_offer:"ไม่มีข้อเสนอพร้อมจ่าย",invalid_contract:"ข้อมูลตอบกลับไม่ตรงสัญญา",authorization:"บัญชีหรือสิทธิ์ไม่ผ่าน",http_error:"API ตอบกลับผิดปกติ",qa_job_due:"อ่านยอดจำลองแล้ว",qa_job_review:"รับสลิปจำลอง · รอตรวจ",qa_job_confirmed:"ยืนยันยอดจำลองแล้ว",receipt_ready:"พบเลขอ้างอิง QA",quote_ready:"อ่านแพ็กเกจ QA สำเร็จ",renewal_ready:"อ่านข้อเสนอต่ออายุแล้ว",blackcard_pending:"รอตรวจสิทธิ์ Black Card",blackcard_unavailable:"ยังไม่มีรายการ Black Card",blackcard_active:"อ่านสิทธิ์ Black Card QA แล้ว",companion_saved:"บันทึก Companion QA แล้ว",member_read:"อ่านสถานะสมาชิกแล้ว",login_verified:"ยืนยัน LINE QA แล้ว",redirect:"พบการเปลี่ยนเส้นทาง",page_response:"ได้รับหน้าตอบกลับ",unexpected_error:"Worker เกิดข้อผิดพลาด"};
    const eventLine=(parent,r)=>{
      if(!r)return;
      add(parent,"p",(autoLogin[r.login]||"ไม่ทราบ")+" · HTTP "+(r.httpStatus??"—")+" · "+(autoReasons[r.reason]||"ตรวจหลักฐาน"),"mqa__hint");
      add(parent,"p",(r.account==="primary"?"บัญชี QA หลัก":r.account==="secondary"?"บัญชี QA ที่สอง":r.account==="verified"?"บัญชีที่ตรวจแล้ว":"ไม่ระบุบัญชี")+" · "+new Date(r.at).toLocaleString("th-TH",{timeZone:"Asia/Bangkok"})+(r.workerVersion?" · "+r.workerVersion.slice(0,8):""),"mqa__hint");
      if(r.refs?.length)add(parent,"code",r.refs.join(" · "));
    };
    function renderAutoEvidence(){
      if(!autoData)return;
      evidenceRows.replaceChildren();evidenceHistoryRows.replaceChildren();
      const rows=autoData.rows;
      const n=key=>rows.filter(row=>(row.result?.outcome||"pending")===key).length;
      evidenceStatus.textContent="เป้าหมาย 22 หน้า · "+autoData.checkpointCount+" จุดตรวจทางเทคนิคที่พบ · ผ่าน "+n("pass")+" / ไม่ผ่าน "+n("fail")+" / ติดเงื่อนไข "+n("blocked")+" / พบเส้นทาง "+n("observed")+" / ยังไม่มีหลักฐาน "+n("pending")+" · ยังรอเทียบ manifest 22 หน้า";
      for(const row of rows){
        const state=row.result?.outcome||"pending";
        if(evidenceFilter.value==="remaining"&&state==="pass")continue;
        const card=add(evidenceRows,"section",undefined,"mqa__bubble");
        add(card,"strong",row.label);
        const badge=add(card,"span",autoStates[state]||autoStates.pending,"mqa__result");badge.dataset.state=state;
        eventLine(card,row.result);
      }
      for(const r of autoData.recentSignup||[]){const card=add(evidenceHistoryRows,"section",undefined,"mqa__bubble");add(card,"strong",autoStates[r.outcome]||"ยังไม่ตรวจ");eventLine(card,r);}
      if(!autoData.recentSignup?.length)add(evidenceHistoryRows,"p","ยังไม่มีผลสร้างหรือเปิดรายการสมัครที่ระบบบันทึก");
      add(evidenceRows,"p","ผลล่าสุดของแต่ละจุดตรวจเท่านั้น ไม่แทนการตรวจครบทั้งสองบัญชี / ทั้ง 22 หน้า และไม่อนุมัติ Use Live","mqa__hint");
    }
    async function loadAutoEvidence(){
      if(autoBusy)return;
      autoBusy=true;
      try{
        const response=await fetch(api,{method:"GET",headers:{"X-Kenji-QA-View":"payment-evidence"},credentials:"same-origin",cache:"no-store"});
        const data=await response.json();
        if(!response.ok||data.ok!==true||data.environment!=="isolated_qa"||data.paymentAuthority!==false||!Array.isArray(data.rows))throw Error("unavailable");
        autoData=data;renderAutoEvidence();evidenceStatus.dataset.error="false";
      }catch{evidenceStatus.textContent="ยังอ่านหลักฐาน Cloudflare ไม่ได้ · ไม่เปลี่ยนผลเดิมเป็นผ่าน";evidenceStatus.dataset.error="true";}
      finally{autoBusy=false;}
    }
    button(evidenceControls,"อัปเดตหลักฐาน",loadAutoEvidence);
    evidenceFilter.addEventListener("change",renderAutoEvidence);
    function stopAutoEvidence(){if(autoTimer!==null){clearInterval(autoTimer);autoTimer=null;}}
    function startAutoEvidence(){stopAutoEvidence();if(!autoEvidence.open)return;loadAutoEvidence();autoTimer=setInterval(()=>{if(!autoEvidence.isConnected||!autoEvidence.open||(dialog&&!dialog.open)){stopAutoEvidence();return;}if(document.visibilityState==="visible")loadAutoEvidence();},15000);}
    autoEvidence.addEventListener("toggle",startAutoEvidence);
    if(dialog)dialog.addEventListener("close",stopAutoEvidence);

    const grid = add(box, "div", undefined, "mqa__grid");
    const choose = step(grid, "1", "เลือกคำสั่งที่จะตรวจ");
    const trial = add(choose,"details");
    trial.open=true;
    trial.id="mqa-job-trial";
    add(trial,"summary","เลือกงาน A / B / C · ตรวจยอดและเครดิต");
    add(trial,"p","A ใช้บัญชีที่สอง · B และ C ใช้บัญชีหลัก · ใช้หลักฐาน QA อายุไม่ถึง 30 นาที · SEND_LOCKED · ไม่ส่ง LINE หรือบันทึกยอด","mqa__hint");
    const jobButtons = add(trial,"div",undefined,"mqa__actions");
    const stages = {due:"รอชำระ",reported:"แจ้งโอนแล้ว ยังไม่พบสลิป",received:"ได้รับสลิป รอตรวจยอด",
      deposit:"ยืนยันมัดจำแล้ว",settled:"ชำระครบแล้ว",unassigned:"ยังไม่ทราบงาน"};
    function highlight(job){
      for(const b of jobButtons.children)b.setAttribute("aria-pressed",String(b.value===job));
    }
    const jobLog = add(trial,"div");
    jobLog.setAttribute("aria-live","polite");
    function renderReply(parent,job,data){
      if((job!=="A"&&job!=="B"&&job!=="C")||job!==selectedJob)throw Error("กรุณาเลือกงานอีกครั้ง");
      if(job==="B"&&(data.state!=="settled"||data.balanceSatang!==0||data.action!==null||
         data.reason!=="qa_credit_observed"||data.creditSatang!==1350000))throw Error("ยังยืนยันเครดิตไม่ได้");
      const balance=data.balanceSatang;
      if(data.state==="unassigned"?balance!==null:!Number.isSafeInteger(balance)||balance<0||
        ((data.state==="settled")!==(balance===0)))throw Error("ยอด QA ไม่ตรงกับสถานะ");
      const canOpen=balance>0&&(data.state==="due"||data.state==="deposit");
      if(data.action!==(canOpen?"ดูยอดงานจอง":null))throw Error("ปุ่ม QA ไม่ตรงกับสถานะ");
      add(parent,"p",data.answer,"mqa__bubble");
      if(!canOpen){add(parent,"p","ไม่มีปุ่มชำระเงิน","mqa__hint");return;}
      const link=add(parent,"a","ดูยอดงานจองใน MY MMD","mqa__joblink");
      link.href="https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/qa/kenji-cta/resume/member/payments/job-trial/QA-"+job;
      link.target="_blank";link.rel="noopener noreferrer";
      add(parent,"p","เปิดรายละเอียดงาน "+job+" เฉพาะบัญชีเจ้าของงานใน MY MMD QA","mqa__hint");
    }
    let selectedJob=null;
    const reports = new Map();
    let sequence = 0;
    let expiryTimer;
    function clearExpiry(){
      clearTimeout(expiryTimer);
      expiryTimer=undefined;
    }
    function resetTrial(){
      clearExpiry();
      sequence++; selectedJob=null; examples.hidden=true; reports.clear(); jobLog.replaceChildren(); highlight(null);
      examples.open=false;exampleLog.replaceChildren();
      for(const b of jobButtons.children)b.disabled=false;
    }
    if(dialog)dialog.addEventListener("close",resetTrial);
    async function jobTurn(qaJob,text) {
      const turn = ++sequence;
      selectedJob=qaJob;highlight(qaJob);refreshExamples();
      examples.open=false;exampleLog.replaceChildren();
      clearExpiry();
      const started = Date.now();
      for(const b of jobButtons.children)b.disabled=true;
      jobLog.replaceChildren();
      add(jobLog,"p","กำลังตรวจหลักฐาน QA-" + qaJob);
      try {
        const data = await call({method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({qaJob,text,reportedAt:reports.get(qaJob)??null})});
        if(turn!==sequence)return;
        if(data.mode!=="job_simulation"||data.qaJob!==qaJob||data.send_enabled!==false||
            data.production_write!==false||!data.answer||!Object.hasOwn(stages,data.state)||
            (data.state==="settled"&&qaJob!=="A"&&qaJob!=="B"&&!(qaJob==="C"&&data.finalConfirmed===true&&data.reason==="qa_job_confirmed"))||(data.state==="deposit"&&qaJob!=="C")||data.state==="unassigned")throw Error();
        const remaining = data.remainingMs - Math.max(0,Date.now()-started);
        if(!Number.isSafeInteger(data.remainingMs)||data.remainingMs>1800000||remaining<=0)throw Error();
        reports.set(qaJob,data.reportedAt);
        expiryTimer=setTimeout(()=>{
          if(turn!==sequence)return;
          jobLog.replaceChildren();
          add(jobLog,"p","หลักฐาน QA-"+qaJob+" หมดอายุแล้ว กรุณาเลือกงานอีกครั้งเพื่อตรวจหลักฐานใหม่");
        },remaining);
        expiryTimer?.unref?.();
        jobLog.replaceChildren();
        const command = qaJob==="B"?"ตรวจเครดิตงาน B":qaJob==="A"?"ชำระส่วนที่เหลือ":"มัดจำงาน";
        add(jobLog,"strong","QA-"+qaJob+" · "+(qaJob==="C"&&data.finalConfirmed?"ชำระส่วนที่เหลือ":command));
        add(jobLog,"p","Payments QA · "+stages[data.state]+" · "+new Date(data.at).toLocaleString("th-TH",{timeZone:"Asia/Bangkok"})+" น. ไทย","mqa__hint");
        add(jobLog,"p","คุณ: "+text);
        renderReply(jobLog,qaJob,data);
        if(data.state==="due"){
          button(jobLog,"ส่งสลิปแล้ว",()=>jobTurn(qaJob,"ส่งสลิปแล้ว"));
          button(jobLog,"โอนแล้ว",()=>jobTurn(qaJob,"โอนแล้ว"));
        }
        button(jobLog,"ถามยอดงานนี้อีกครั้ง",()=>jobTurn(qaJob,command));
      } catch (error) {
        if(turn!==sequence)return;
        jobLog.replaceChildren();
        add(jobLog,"p","ยังยืนยันหลักฐาน QA-"+qaJob+" ไม่ได้ · งดแสดงยอดและปุ่มชำระ","mqa__status");
        if(error.message)add(jobLog,"p",error.message,"mqa__hint");
      } finally {
        if(turn===sequence)for(const b of jobButtons.children)b.disabled=false;
      }
    }
    button(jobButtons,"A · ยอดคงเหลือ",()=>jobTurn("A","ชำระส่วนที่เหลือ")).value="A";
    button(jobButtons,"B · เครดิต",()=>jobTurn("B","ตรวจเครดิตงาน B")).value="B";
    button(jobButtons,"C · มัดจำ",()=>jobTurn("C","มัดจำงาน")).value="C";
    highlight(null);
    button(trial,"เริ่มจำลองใหม่",resetTrial);

    // Explicit examples, kept separate from the evidence-backed view and its report history.
    const examples=add(trial,"details");
    examples.hidden=true;
    const exampleTitle=add(examples,"summary","ตัวอย่าง 5 สถานะ");
    add(examples,"p","จำลองจากเอกสารงาน v323 · ไม่เปลี่ยนยอดจริง · SEND_LOCKED","mqa__hint");
    const exampleButtons=add(examples,"div",undefined,"mqa__actions");
    const exampleLog=add(examples,"div");
    exampleLog.setAttribute("aria-live","polite");
    let scenarios=null;
    function loadExamples(replies){scenarios=replies;refreshExamples();}
    function refreshExamples(){
      examples.hidden=true;examples.open=false;
      exampleButtons.replaceChildren();exampleLog.replaceChildren();
      const job=selectedJob;
      const replies=scenarios?.[job];
      const labels={reported:"แจ้งโอน",received:"พบสลิป",deposit:"ยืนยันมัดจำ",settled:"ชำระครบ",unassigned:"ไม่ระบุงาน"};
      if(job==="B"||!replies||Object.keys(labels).some(key=>replies[key]?.state!==key||!replies[key]?.answer))return;
      exampleTitle.textContent="ดูตัวอย่าง 5 สถานะ · งาน "+job;
      for(const [key,label] of Object.entries(labels)){
        const control=button(exampleButtons,label,()=>{
          if(job!==selectedJob)return;
          for(const b of exampleButtons.children)b.setAttribute("aria-pressed",String(b===control));
          exampleLog.replaceChildren();
          add(exampleLog,"strong","ตัวอย่าง QA-"+job+" · "+stages[key]);
          try{renderReply(exampleLog,job,replies[key]);}catch{exampleLog.replaceChildren();add(exampleLog,"p","ยังตรวจยอดตัวอย่างไม่ได้");}
        });
      }
      examples.hidden=false;
    }
    const caseLabel = add(choose, "label", "เคสจากคู่มือ");caseLabel.htmlFor = "mqa-case";
    const caseSelect = add(choose, "select");caseSelect.id = "mqa-case";caseSelect.disabled = true;
    add(caseSelect, "option", "กำลังเตรียมชุดทดสอบ…");
    const variantWrap = add(choose, "div");variantWrap.hidden = true;
    const variantLabel = add(variantWrap, "label", "คำสั่งในเคสนี้");variantLabel.htmlFor = "mqa-variant";
    const variantSelect = add(variantWrap, "select");variantSelect.id = "mqa-variant";
    const customDetails = add(choose, "details");add(customDetails, "summary", "ลองพิมพ์คำถามเอง");
    const customLabel = add(customDetails, "label", "ข้อความที่ต้องการทดสอบ");customLabel.htmlFor = "mqa-input";
    const field = add(customDetails, "input");field.id = "mqa-input";field.maxLength = 80;field.placeholder = "เช่น สมัครสมาชิก";
    const tryButton = button(customDetails, "ดูคำตอบ", tryCustom, true);
    add(customDetails, "p", "ใช้คำถามตัวอย่าง ไม่ใส่ข้อมูลลูกค้า", "mqa__hint");
    const refresh = button(choose, "ตรวจชุดคำสั่งอีกครั้ง", run);
    const preview = step(grid, "2", "ดูคำตอบและปุ่ม");
    const previewContent = add(preview, "div");previewContent.id = "mqa-preview";
    add(previewContent, "p", "เลือกเคสเพื่อดูคำตอบ");
    const live = step(grid, "3", "ตรวจใน LINE และบันทึกผล");
    const proofHint = add(live, "p", "ดูสิ่งที่ต้องตรวจของเคสที่เลือก");proofHint.id = "mqa-evidence-hint";
    const resultLabel = add(live, "label", "ผล LINE จริงของเคสนี้");resultLabel.htmlFor = "mqa-evidence-status";
    const resultSelect = add(live, "select");resultSelect.id = "mqa-evidence-status";resultSelect.disabled = true;
    Object.entries(states).forEach(([value,label]) => {const option = add(resultSelect, "option", label);option.value = value;});
    const noteLabel = add(live, "label", "ผลที่พบ / ลิงก์หรือชื่อภาพหลักฐาน");noteLabel.htmlFor = "mqa-note";
    const note = add(live, "textarea");note.id = "mqa-note";note.maxLength = 1000;note.disabled = true;
    note.placeholder = "เช่น A1: การ์ดครบ 2 ปุ่ม · ภาพ A1-01";
    const evidenceError = add(live, "p", "", "mqa__status");evidenceError.hidden = true;evidenceError.setAttribute("role", "status");evidenceError.dataset.error = "true";
    add(live, "p", "เก็บไว้ระหว่างเปิดหน้านี้ · ดาวน์โหลดผลก่อนปิดหรือรีเฟรช", "mqa__hint");
    const summary = step(box, "4", "ตรวจผลก่อนกลับไป Use Live");summary.classList.add("mqa__summary");
    const summaryText = add(summary, "p", "ยังไม่มีผลตรวจ");summaryText.id = "mqa-summary-text";
    const summaryDetails = add(summary, "details");add(summaryDetails, "summary", "ดูผลทั้ง 13 เคส");
    const caseRows = add(summaryDetails, "div");
    const actions = add(summary, "div", undefined, "mqa__actions");
    const download = button(actions, "ดาวน์โหลดผล QA", exportResults);download.disabled = true;
    button(actions, dialog ? "กลับ Kenji Admin" : "กลับตรวจสรุปก่อน Use Live", backToSummary, true);
    add(summary, "p", "ผลชุดคำสั่งไม่แทนผล LINE จริง · Use Live ยืนยันที่หน้าสรุปเดิม", "mqa__hint");
    const technical = add(box, "details");add(technical, "summary", "ขอบเขตการทดสอบ");
    add(technical, "p", "คำตอบมาจากโมดูลสมาชิกเดียวกับ Chat Worker ใน build นี้ โดยใช้ค่าทดสอบคงที่ ไม่ยืนยันรุ่นหรือการตั้งค่าที่ใช้อยู่บน Production และไม่ส่ง LINE สร้างยอด หรือให้สิทธิ์สมาชิก");
    add(technical, "p", "บันทึกที่กรอกเองยังเก็บเฉพาะในหน้านี้ ส่วน QA Evidence อ่านหลักฐานอัตโนมัติจากระบบทดสอบ การดาวน์โหลดจะรวมผลชุดคำสั่งและหลักฐานที่กรอกไว้ ไม่มีการอนุมัติหรือกด Use Live ให้อัตโนมัติ");
    const reportStatus = (text, error) => {status.textContent = text;status.dataset.error = error ? "true" : "false";};
    const currentCase = () => suite.find(item => item.id === selectedId);
    const currentEvidence = () => evidence.get(selectedId) || {status:"pending",note:""};
    function openQa() {
      returnFocus = document.activeElement;
      if (dialog && !dialog.open) dialog.showModal();
      if (panel) {
        panel.hidden = false;
        const trigger = root.querySelector('.kso-nav [data-tab="qa"]');
        if (trigger) trigger.setAttribute("aria-current", "page");
      }
      if (!suite.length && !busy) run();
      if(autoEvidence.open)startAutoEvidence();
    }
    async function call(options) {
      const response = await fetch(api, {credentials:"same-origin",cache:"no-store",...options});
      if (response.status === 401) throw Error("เซสชันหมดอายุ · ดาวน์โหลดบันทึกที่มี แล้วเข้าสู่ระบบใหม่");
      if (response.status === 403) throw Error("ต้องใช้บัญชี Owner เพื่อตรวจคำตอบ");
      let data;
      try {data = await response.json();} catch {throw Error("ยังอ่านผลไม่ได้ กรุณาลองอีกครั้ง");}
      if (response.status===409 && data.error==="qa_job_not_proven") throw Error("ตรวจบัญชีและงานที่เลือก แล้วเปิดงานใน QA ใหม่เพื่ออัปเดตหลักฐานภายใน 30 นาที");
      if (response.status===503 && data.error==="qa_evidence_binding_unavailable") throw Error("ยังไม่ได้เชื่อมแหล่งหลักฐาน QA");
      if (response.status===503 && data.error==="qa_evidence_read_unavailable") throw Error("อ่านหลักฐาน QA ไม่สำเร็จ กรุณาลองใหม่");
      if (!response.ok || !data.ok) throw Error("ยังตรวจคำสั่งไม่ได้ กรุณาลองอีกครั้ง");
      return data;
    }
    async function run() {
      if (busy) return;busy = true;refresh.disabled = true;box.setAttribute("aria-busy", "true");
      reportStatus("กำลังตรวจชุดคำสั่ง…");
      try {
        const data = await call();loadExamples(data.slipExamples);suite = data.cases;loadedAt = new Date().toISOString();
        caseSelect.replaceChildren();
        suite.forEach(item => {const option = add(caseSelect, "option", item.id + " · " + item.title);option.value = item.id;});
        if (!currentCase()) selectedId = suite[0].id;
        caseSelect.value = selectedId;caseSelect.disabled = false;download.disabled = false;
        resultSelect.disabled = false;note.disabled = false;
        reportStatus("ตรวจชุดคำสั่งแล้ว · ยังไม่มีการส่งข้อความหาลูกค้า");
        showCase();updateSummary();
      } catch (error) {reportStatus(error.message, true);}
      finally {busy = false;refresh.disabled = false;box.setAttribute("aria-busy", "false");}
    }
    function showCase() {
      const item = currentCase();if (!item) return;
      customResult = null;variant = Math.min(variant,item.checks.length - 1);if (variant < 0) variant = 0;
      variantWrap.hidden = item.checks.length < 2;variantSelect.replaceChildren();
      item.checks.forEach((check,index) => {const option = add(variantSelect,"option",check.text);option.value = String(index);});
      variantSelect.value = String(variant);
      renderPreview(item.checks[variant] || null, item);
      proofHint.textContent = item.id + " · " + item.evidence;
      const saved = currentEvidence();resultSelect.value = saved.status;note.value = saved.note;evidenceError.hidden = true;
    }
    function renderPreview(result, item) {
      previewContent.replaceChildren();
      if (customResult) {
        add(previewContent,"p","คำถามที่พิมพ์เอง · ไม่นับเพิ่มใน 13 เคส");
        button(previewContent,"กลับดูเคส " + selectedId,showCase);
      }
      if (!result) {add(previewContent,"p","เคสนี้ตรวจจาก LINE และหน้าปลายทางจริง ใช้รายการที่ต้องตรวจในขั้น 3");return;}
      add(previewContent,"p","ข้อความ: “" + result.text + "”");
      if (typeof result.passed === "boolean") {
        const badge = add(previewContent,"span",result.passed ? "✓ ตรงตามคู่มือ" : "ต้องตรวจเพิ่ม · ไม่ตรงตามคู่มือ","mqa__result");
        badge.dataset.state = result.passed ? "pass" : "fail";
      }
      const message = result.message;
      if (!message) {add(previewContent,"p","คำนี้ไม่เรียกการ์ดสมัครสมาชิก · Kenji อาจตอบจากเส้นทางอื่น");return;}
      const bubble = add(previewContent,"div",undefined,"mqa__bubble");bubble.setAttribute("aria-label","ตัวอย่างเนื้อหาคำตอบ");
      if (message.type === "text") {add(bubble,"p",message.text);return;}
      (message.contents && message.contents.body && message.contents.body.contents || []).forEach(line => add(bubble,line.weight === "bold" ? "h4" : "p",line.text));
      const ctas = message.contents && message.contents.footer && message.contents.footer.contents || [];
      ctas.forEach(item => {if(item.action && item.action.type === "uri") add(bubble,"div",item.action.label,"mqa__cta");});
      if (!ctas.length) return;
      const destinations = add(previewContent,"details");add(destinations,"summary","ตรวจปลายทาง CTA · " + ctas.length + " ปุ่ม");
      add(destinations,"p","URL ที่ระบบตอบแสดงตามจริง ส่วนปุ่มทดสอบเปิดใน LIFF QA");
      const mapping = new Map([
        ["https://liff.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup22","https://liff.line.me/2012247942-w3oDpgpB/?intent=signup&view=signup22"],
        ["https://liff.line.me/2010862595-yT4DCEMc/?intent=renew&view=renew22","https://liff.line.me/2012247942-w3oDpgpB/?intent=renew&view=renew22"],
        ["https://miniapp.line.me/2010862595-yT4DCEMc/?intent=continue_payment","https://liff.line.me/2012247942-w3oDpgpB/?intent=continue_payment"],
        ["https://miniapp.line.me/2010862595-yT4DCEMc/?intent=continue_payment&view=job_history","https://liff.line.me/2012247942-w3oDpgpB/?intent=continue_payment&view=job_history"]
      ]);
      ctas.forEach(item => {
        const action = item.action;if (!action || action.type !== "uri") return;
        add(destinations,"strong",action.label);add(destinations,"code",action.uri);
        if (mapping.has(action.uri)) {
          const link = add(destinations,"a","เปิด “" + action.label + "” ใน LIFF QA","mqa__link");
          link.href = mapping.get(action.uri);link.target = "_blank";link.rel = "noopener noreferrer";
        } else {add(destinations,"p","ปลายทางนี้ยังไม่มีลิงก์ QA ที่ยืนยันแล้ว");}
      });
      add(destinations,"p","ยังต้องตรวจ Login และหน้าปลายทางจริงด้วยบัญชี LINE QA");
    }
    async function tryCustom() {
      if (customBusy) return;
      const value = field.value.trim();if (!value) {reportStatus("พิมพ์คำถามก่อนดูคำตอบ",true);field.focus();return;}
      customBusy = true;tryButton.disabled = true;
      try {
        const data = await call({method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:value})});
        customResult = data.result;renderPreview(customResult,currentCase());reportStatus("แสดงคำตอบของคำถามที่พิมพ์เองแล้ว");
      } catch(error) {reportStatus(error.message,true);}
      finally {customBusy = false;tryButton.disabled = false;}
    }
    function saveEvidence() {
      if (!currentCase()) return;
      let state = resultSelect.value;
      if (state === "pass" && !note.value.trim()) {
        state = "blocked";resultSelect.value = state;
        evidenceError.textContent = "ระบุผลที่พบหรือหลักฐาน LINE จริงก่อนเลือก “ผ่าน”";evidenceError.hidden = false;
      } else {evidenceError.hidden = true;}
      evidence.set(selectedId,{status:state,note:note.value});updateSummary();
    }
    function totals() {
      const checks = suite.flatMap(item => item.checks);
      const liveTotals = {pending:0,pass:0,fail:0,blocked:0};
      suite.forEach(item => {const saved = evidence.get(item.id);liveTotals[saved ? saved.status : "pending"]++;});
      return {checks:checks.length,passed:checks.filter(check => check.passed).length,live:liveTotals};
    }
    function updateSummary() {
      const total = totals();sourceValue.textContent = total.passed + " / " + total.checks;
      liveValue.textContent = total.live.pass + " / " + suite.length;
      liveHint.textContent = "ยังไม่ทดสอบ " + total.live.pending + " · ต้องดูเพิ่ม " + (total.live.fail + total.live.blocked);
      const remaining = suite.length - total.live.pass;
      const text = "ชุดคำสั่งผ่าน " + total.passed + "/" + total.checks + " · LINE จริงผ่าน " + total.live.pass + "/" + suite.length +
        (remaining ? " · ยังต้องตรวจ " + remaining + " เคส" : " · ตรวจหลักฐานและฉบับร่างก่อนใช้จริง");
      summaryText.textContent = text;caseRows.replaceChildren();
      const entryResult = document.getElementById("mqa-entry-result");if (entryResult) entryResult.textContent = text;
      suite.forEach(item => {
        const row = add(caseRows,"div",undefined,"mqa__case-row");add(row,"span",item.id + " · " + item.title);
        const saved = evidence.get(item.id);add(row,"strong",states[saved ? saved.status : "pending"]);
      });
      const receiptText = document.getElementById("mqa-receipt-text");if (receiptText) receiptText.textContent = text;
    }
    function backToSummary() {
      if (dialog) {dialog.close();return;}
      const home = root.querySelector('.ka__nav [data-tab="overview"]') || root.querySelector('.kso-nav [data-kso-home]');
      if (home) home.click();
      const summaryNode = root.querySelector("#ksoKnowledgeSummary");
      const target = summaryNode && !summaryNode.hidden ? summaryNode : root.querySelector("#ksoTeach");
      if (!target) return;
      let receipt = document.getElementById("kenjiQaReceipt");
      if (!receipt) {
        receipt = el("aside");receipt.id = "kenjiQaReceipt";
        add(receipt,"strong","ผลทดสอบ LINE OA ล่าสุด");
        const text = add(receipt,"p","");text.id = "mqa-receipt-text";
        button(receipt,"กลับดูผล QA",() => {
          const trigger = root.querySelector('.kso-nav [data-tab="qa"]') || root.querySelector('.ka__nav [data-tab="qa"]');
          if (trigger) trigger.click();
        });
      }
      target.before(receipt);if (suite.length) updateSummary();
      receipt.tabIndex = -1;receipt.focus();receipt.scrollIntoView({block:"start"});
    }
    function exportResults() {
      if (!suite.length) return;
      const report = {recorded_at:new Date().toISOString(),source_checked_at:loadedAt,scope:"source_preview_not_live",send_enabled:false,
        suite,evidence:suite.map(item => ({id:item.id,...(evidence.get(item.id)||{status:"pending",note:""})}))};
      const href = URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
      const anchor = el("a");anchor.href = href;anchor.download = "Kenji-3545-QA.json";anchor.click();
      setTimeout(() => URL.revokeObjectURL(href),1000);reportStatus("ดาวน์โหลดผล QA แล้ว · บันทึกนี้ยังไม่ได้ส่งเข้าระบบหลังบ้าน");
    }
    caseSelect.addEventListener("change",() => {selectedId = caseSelect.value;variant = 0;showCase();});
    variantSelect.addEventListener("change",() => {variant = Number(variantSelect.value);showCase();});
    resultSelect.addEventListener("change",saveEvidence);note.addEventListener("input",saveEvidence);
    field.addEventListener("keydown",event => {if(event.key === "Enter"){event.preventDefault();tryCustom();}});
    if (panel && new URL(location.href).searchParams.get("view") === "qa") {
      const trigger = root.querySelector('.kso-nav [data-tab="qa"]') || root.querySelector('.ka__nav [data-tab="qa"]');
      if (trigger) trigger.click();else openQa();
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
})();
`;

