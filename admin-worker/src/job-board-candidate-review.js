// Rendered only on the existing authenticated Job Board page. Every read uses
// the credential-bound admin API; no owner cookies or public media URLs.
import { jobBoardOwnerRequest } from './job-board-owner-request.js';
export function jobBoardCandidateReview() {
  return `<section id="jb-review" aria-label="ผู้สนใจงาน"><style>
#jb-review{max-width:1120px;margin:32px auto;padding:24px;background:#111;color:#f7f3eb;border:1px solid #65522f;border-radius:20px;font-family:inherit}#jb-review button,#jb-review input,#jb-review select{font:inherit;padding:10px;border:1px solid #65522f;border-radius:8px;background:#191919;color:inherit}#jb-review label{display:block;margin:12px 0}#jb-review input{width:min(100%,450px)}#jb-review article{border-top:1px solid #65522f;padding:20px 0}#jb-review .jb-media{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}#jb-review figure{margin:0;min-width:0}#jb-review img,#jb-review video{width:100%;max-height:320px;object-fit:contain;background:#000}#jb-review audio{width:100%;max-width:100%}#jb-review .jb-attachment{padding:12px;border:1px solid #65522f;border-radius:8px}#jb-review .jb-attachment figcaption{overflow-wrap:anywhere;margin:8px 0}#jb-review .jb-attachment small{display:block;margin:4px 0}#jb-review a{color:#e0bd72}#jb-review p{overflow-wrap:anywhere}#jb-review #jb-brief-form{padding:8px 0 0}#jb-review .jb-brief-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 12px}#jb-review .jb-brief-fields label{min-width:0;font-size:13px}#jb-review .jb-brief-fields input,#jb-review .jb-brief-fields select,#jb-review .jb-brief-fields textarea{box-sizing:border-box;width:100%;min-height:44px;font:inherit;color:#f7f3eb;background:#191919;padding:9px;border:1px solid #65522f;border-radius:8px}#jb-review .jb-brief-fields textarea{min-height:76px;resize:vertical}#jb-review .jb-brief-fields .wide{grid-column:1/-1}#jb-review .jb-brief-approval{display:flex;gap:9px;align-items:flex-start}#jb-review .jb-brief-approval input{width:22px;min-width:22px;height:22px;accent-color:#d8b779}#jb-review #jb-brief-save{min-height:44px}#jb-review #jb-brief-save:disabled{opacity:.5}@media(max-width:560px){#jb-review .jb-brief-fields{grid-template-columns:1fr}}
#jb-review [hidden]{display:none!important}#jb-overview{margin:0 0 20px}#jb-review .jb-overview-tools{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;align-items:end}#jb-review .jb-overview-tools label{margin:0}#jb-review .jb-overview-tools input,#jb-review .jb-overview-tools select{width:100%;box-sizing:border-box;min-height:44px}#jb-review .jb-board-summary{font-size:14px;color:#cec2ab;margin:12px 0}#jb-review .jb-board-card{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;width:100%;text-align:left;padding:14px;margin:9px 0;min-height:70px;background:#1e1c19;border-radius:12px}#jb-review .jb-board-card strong,#jb-review .jb-board-card small{display:block;overflow-wrap:anywhere}#jb-review .jb-board-card small{color:#d7cebb;margin-top:5px}#jb-review .jb-board-count{text-align:center;font-size:20px;color:#f4d18a;font-weight:700;min-width:66px}#jb-review .jb-board-count small{font-size:11px;font-weight:400}#jb-review .jb-state{display:inline-block;font-size:12px;font-weight:700;color:#f6d082}#jb-review .jb-state[data-state=published]{color:#9fe0ad}#jb-review .jb-state[data-state=closed],#jb-review .jb-state[data-state=expired]{color:#d0c9c0}#jb-review .jb-state[data-state=qa]{color:#ffbbac}#jb-review .jb-board-actions{display:flex;flex-wrap:wrap;gap:8px}#jb-review .jb-board-actions button{min-height:44px}#jb-review #jb-detail-heading{font-size:18px;overflow-wrap:anywhere;margin:12px 0}#jb-review #jb-person-nav{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:14px 0}#jb-review #jb-person-nav select{min-width:0;max-width:100%;flex:1;min-height:44px}#jb-review #jb-person-nav button{min-height:44px}@media(max-width:560px){#jb-review{padding:14px;margin:16px auto}#jb-review .jb-overview-tools{grid-template-columns:1fr}#jb-review .jb-board-card{padding:12px;gap:8px}#jb-review .jb-board-count{min-width:54px;font-size:18px}}
#jb-review .jb-revise-card{box-sizing:border-box;min-width:0;max-width:100%;margin:10px 0;padding:12px 14px;border:1px solid #dfc9a5;border-left:4px solid #81243c;border-radius:12px;background:#fff8eb;color:#392920;overflow-wrap:anywhere;line-height:1.55;font-size:15px}
#jb-review .jb-revise-card strong{color:#81243c}
#jb-review .jb-revise-card button{margin-top:8px;min-height:44px;max-width:100%;white-space:normal}
#jb-review:not([data-flow="review"]) #jb-revise{display:none!important}
/* Keep each part of the existing job workflow in a separate view. */
#jb-review[data-flow] > :is(#jb-close-controls,#jb-owner-review,#jb-entry-settings,#jb-brief-settings,#jb-channel-summary,[data-jb-owner-panel],#jb-test-channels){display:none!important}
#jb-review[data-flow]:not([data-flow="settings"]) #jb-detail-top #jb-owner-review{display:none!important}
#jb-review[data-flow="settings"] > :is(#jb-close-controls,#jb-owner-review,#jb-entry-settings,#jb-brief-settings,#jb-channel-summary,[data-jb-owner-panel],#jb-test-channels):not([hidden]){display:revert!important}
#jb-review[data-flow="review"] > :is(#jb-shortlist,#jb-reserves,#jb-curated-list),#jb-review[data-flow="settings"] > :is(#jb-shortlist,#jb-reserves,#jb-curated-list),#jb-review[data-flow]:not([data-flow="review"]) > :is(#jb-person-nav,#jb-results,#jb-person-anchor){display:none!important}
#jb-review #jb-flow:not([hidden]){scroll-margin-top:var(--jb-top-offset,0px);display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:10px 0 14px;position:sticky;top:var(--jb-top-offset,0px);z-index:6;background:#fffdf7;padding:6px 0}
#jb-review #jb-flow button{min-height:44px;padding:8px 5px;white-space:normal;font-size:14px;background:#fffdf7;color:#4c3b32}
#jb-review #jb-flow button[aria-pressed="true"]{background:#8f2636!important;color:#fff!important;-webkit-text-fill-color:#fff!important;border-color:#8f2636!important}
#jb-review[data-flow="review"] #jb-person-nav{top:calc(var(--jb-top-offset,0px) + var(--jb-flow-height,60px))}
#jb-review #jb-person-anchor{scroll-margin-top:calc(var(--jb-top-offset,0px) + var(--jb-flow-height,60px))}
#jb-review #jb-person-query,#jb-review #jb-person-filter{min-width:0;width:100%;box-sizing:border-box}
#jb-review #jb-results[data-single] .jb-media{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
#jb-review #jb-results[data-single] .jb-media img{display:block;min-height:120px;aspect-ratio:3/4;object-fit:contain;max-height:360px;background:#eee7da}
#jb-review .jb-media-retry{width:100%;min-height:44px}
@media(max-height:480px){#jb-review #jb-flow:not([hidden]),#jb-review[data-flow="review"] #jb-person-nav{position:static}}
</style><h2>จัดการงานและผู้สมัคร</h2>
<details class="jb-extra" id="jb-test-channels"><summary>ทดสอบรับข้อความ · เฉพาะบัญชีที่ยืนยันแล้ว</summary>
<p>ส่งข้อความทดสอบส่วนตัวทีละช่องทาง ไม่ส่งงาน ไม่เปลี่ยนคิว และไม่เพิ่มเข้า Presentation</p>
<label>ชื่อใน Models<input id="jb-test-name" maxlength="100" autocomplete="off"></label>
<label>รหัสระเบียน Models<input id="jb-test-record" placeholder="rec…" autocomplete="off"></label>
<button type="button" data-test-channel="line">ทดสอบ LINE</button>
<button type="button" data-test-channel="telegram">ทดสอบ Telegram</button>
<p id="jb-test-output" role="status" aria-live="polite"></p></details><div id="jb-overview"><div class="jb-overview-tools"><label>ค้นหางาน<input id="jb-board-query" type="search" placeholder="ชื่องาน · วันที่ · Job ID"></label><label>แสดง<select id="jb-board-filter"><option value="all">ทุกงาน (ไม่รวมที่ระบุ QA)</option><option value="published">เปิดรับสมัคร</option><option value="closed">ปิดรับสมัคร</option><option value="in_progress">งานยังไม่จบ (ยืนยันแล้ว)</option><option value="completed">งานจบแล้ว (ยืนยันแล้ว)</option><option value="cancelled">งานยกเลิก</option><option value="unconfirmed">ยังไม่ยืนยันสถานะงาน</option><option value="other">ร่าง / พัก / หมดอายุ</option><option value="qa">งานที่ระบุทดสอบ / QA</option></select></label></div><p class="jb-board-summary" id="jb-board-summary" role="status">กำลังโหลดรายการงาน…</p><div id="jb-board-list"></div><div class="jb-board-actions"><button type="button" id="jb-jobs">รีเฟรชรายการ</button><button type="button" id="jb-board-next" hidden>ดูงานถัดไป</button><button type="button" id="jb-more" hidden>โหลดงานเพิ่มเติม</button></div><details><summary>ค้นหาด้วย Job ID โดยตรง</summary><label>เลือกงาน <select id="jb-select"><option value="">เลือกงานจากรายการ</option></select></label><form id="jb-search"><label>Job ID <input id="jb-id" required placeholder="JOB-…"></label><button>ดูผู้สนใจ</button></form></details></div><div id="jb-detail-top" hidden><button type="button" id="jb-back">กลับรายการงาน</button> <button type="button" id="jb-start-review" hidden>ดูทีละคน</button><h3 id="jb-detail-heading"></h3><details id="jb-owner-review" hidden><summary>จัดประเภทงานและสถานะหลังบ้าน · <span id="jb-review-current"></span></summary><div class="jb-overview-tools"><label>ประเภทงาน<select id="jb-review-kind"><option value="unknown">ยังไม่ยืนยัน</option><option value="real">งานจริง</option><option value="qa">งานทดสอบ / QA</option></select></label><label>การดำเนินงาน<select id="jb-review-completion"><option value="unknown">ยังไม่ยืนยัน</option><option value="in_progress">ยังไม่จบ</option><option value="completed">จบแล้ว</option><option value="cancelled">ยกเลิก</option></select></label></div><p>เมื่อบันทึกว่า “จบแล้ว” ลิงก์ Presentation ของลูกค้าและเพื่อนทุกคนจะหมดอายุทันที รูปและตัวเลือกจะเปิดดูไม่ได้ การบันทึกนี้ ไม่ปิดรับสมัคร ไม่ลบงาน ไม่เปลี่ยนการจองหรือการจ่ายเงิน</p><button type="button" id="jb-review-save">บันทึกสถานะหลังบ้าน</button><p id="jb-review-note" role="status"></p></details></div><p id="jb-status" role="status"></p>
<div id="jb-close-controls" class="jb-extra" hidden><p id="jb-close-status" role="status" aria-live="polite"></p><button id="jb-close" type="button">ปิดรับสมัครงานนี้</button></div>
<details id="jb-entry-settings" class="jb-extra" hidden><summary>ช่องทางส่งงาน · <span id="jb-entry-current"></span></summary><label for="jb-entry-mode">ช่องทางส่งงานจากลิงก์ Broadcast</label><select id="jb-entry-mode" aria-describedby="jb-entry-hint"><option value="my_model">ผ่าน MY MODEL</option><option value="direct">Job Board โดยตรง (สำรอง)</option></select><p id="jb-entry-hint"></p><button id="jb-entry-save" type="button" disabled>บันทึกช่องทางส่งงาน</button><p id="jb-entry-status" role="status" aria-live="polite"></p><a id="jb-entry-link" target="_blank" rel="noopener noreferrer">เปิดลิงก์ Broadcast เดิม</a></details>
<details id="jb-brief-settings" class="jb-extra" hidden>
<summary>แก้บรีฟประกาศนี้ · <span id="jb-brief-revision"></span></summary>
<p>แก้เฉพาะข้อความและเงื่อนไขที่เปลี่ยน · ใช้ Job ID และ Broadcast Link เดิม · ผู้ส่งข้อมูลแล้วต้องตรวจรับตามบรีฟใหม่</p>
<form id="jb-brief-form"><div class="jb-brief-fields">
<label>หัวข้องาน<input name="title" maxlength="160" required></label>
<label>ค่าตอบแทน (ถึงตัว)<input name="compensation" maxlength="120"></label>
<label>วันที่<input name="date" maxlength="80"></label>
<label>เวลา<input name="time" maxlength="80"></label>
<label>ระยะเวลา<input name="duration" maxlength="80"></label>
<label>เขต<input name="area" maxlength="120"></label>
<label class="wide">ชื่อสถานที่<input name="venue_name" maxlength="160"></label>
<label>จำนวนลูกค้า<input name="customer_count" type="number" min="1" max="20"></label>
<label>จำนวนรูปที่แนะนำ<input name="media_count" type="number" min="1" max="8"></label>
<label>เพศลูกค้า<select name="customer_gender"><option value="unspecified">ไม่ระบุ</option><option value="male">ชาย</option><option value="female">หญิง</option><option value="couple">คู่</option><option value="mixed">Mixed</option></select></label>
<label class="wide">ข้อความลงประกาศ<textarea name="listing_description" maxlength="1000"></textarea></label>
<label class="wide">ลักษณะที่ต้องการ<textarea name="required_appearance_profile" maxlength="600"></textarea></label>
<label class="wide">รายละเอียดลูกค้าสำหรับผู้สมัคร (ไม่ระบุตัวตน)<textarea name="safe_customer_description" maxlength="500"></textarea></label>
<label class="wide">โน้ตหลังบ้านเท่านั้น<textarea name="owner_note" maxlength="1200"></textarea></label>
</div>
<label class="jb-brief-approval"><input type="checkbox" id="jb-brief-reviewed">ตรวจข้อความที่จะแสดงแก่ผู้สมัครและยืนยันว่าไม่มีชื่อ/เบอร์/LINE ของลูกค้า</label>
<button id="jb-brief-save" type="submit">บันทึกบรีฟลงประกาศเดิม</button>
<p id="jb-brief-status" role="status" aria-live="polite"></p>
</form></details>
<style>
#jb-channel-summary:not([hidden]){display:flex;flex-wrap:wrap;gap:6px 16px;background:#faf6ed;color:#362b23;padding:14px 16px;border:1px solid #d9cfbe;border-radius:12px;margin:12px 0;font-size:14px;line-height:1.55}
#jb-channel-summary strong{width:100%;font-size:17px}
#jb-review .jb-telegram-contact{padding:8px 12px;background:#f4f0e9;color:#4f483e;border-radius:8px;overflow-wrap:anywhere}
#jb-review .jb-telegram-contact[data-stage=verified]{background:#e1f3ea;color:#155843}
#jb-review .jb-telegram-contact[data-stage=expired],#jb-review .jb-telegram-contact[data-stage=pending]{background:#fff0dc;color:#7d3e05}
#jb-review .jb-telegram-contact a{color:inherit}
#jb-review :is(#jb-person-anchor,#jb-shortlist){scroll-margin-top:calc(var(--jb-top-offset,0px) + var(--jb-flow-height,60px))}
#jb-review #jb-person-nav{position:sticky;top:var(--jb-top-offset,0px);z-index:5;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px;padding:8px 0;background:#fffdf7;color:#26201c;border-block:1px solid #ded4c4}
#jb-review #jb-person-nav select{width:100%;background:#fffdf7;color:#26201c;box-sizing:border-box}
#jb-review #jb-person-actions{grid-column:1/-1;display:grid;grid-template-columns:1fr 2fr 1fr;gap:6px}
#jb-review #jb-person-actions:has(#jb-person-add[hidden]){grid-template-columns:1fr 1fr}
#jb-review #jb-person-nav button{padding:8px 6px!important;min-width:0;background:#faf6ed;color:#4c3b32}
#jb-review #jb-person-nav button:disabled{opacity:.58}
#jb-review #jb-person-nav #jb-person-add,#jb-review #jb-start-review:not([hidden]){background:#8f2636!important;color:white!important;-webkit-text-fill-color:white!important;border-color:#8f2636!important}
#jb-review #jb-person-nav #jb-person-add[aria-pressed=true]{background:#4c3b32!important;border-color:#4c3b32!important}
#jb-review #jb-person-note{grid-column:1/-1;font-size:14px;line-height:1.5;overflow-wrap:anywhere}
#jb-review #jb-results article h3{margin:0 0 6px}
#jb-review #jb-results article details.jb-person-info{margin:12px 0}
#jb-review .jb-person-info summary{cursor:pointer;min-height:44px;line-height:44px}
#jb-review #jb-results[data-single] article:not([hidden]) > [data-jb-shortlist]{display:none!important}
/* Compact applicant index and persistent review actions. */
#jb-review #jb-thumbnail-panel{margin:12px 0;min-width:0}
#jb-review[data-flow]:not([data-flow="review"]) #jb-thumbnail-panel,#jb-review[data-person-mode="grid"] #jb-results,#jb-review[data-person-mode="grid"] #jb-person-actions,#jb-review[data-person-mode="grid"] #jb-person-note,#jb-review[data-person-mode="grid"] #jb-person-select{display:none!important}
#jb-review[data-person-mode="detail"] #jb-thumbnail-panel{display:none!important}
#jb-review[data-person-mode="grid"] #jb-person-draft{grid-column:1/-1}
#jb-review #jb-thumbnail-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}
#jb-review #jb-thumbnail-grid button.jb-thumb{box-sizing:border-box;display:flex;flex-direction:column;gap:5px;align-items:stretch;min-width:0;width:100%;padding:6px!important;text-align:left;white-space:normal;background:#faf6ed;color:#392920;min-height:44px}
#jb-review #jb-thumbnail-grid .jb-thumb[aria-current="true"]{border:2px solid #8f2636}
#jb-review #jb-thumbnail-grid .jb-thumb-photo{position:relative;display:grid;place-items:center;aspect-ratio:3/4;overflow:hidden;border-radius:7px;background:#eee7da;color:#6d5e50;font-size:12px}
#jb-review #jb-thumbnail-grid img{width:100%!important;height:100%!important;min-height:0!important;max-height:none!important;object-fit:cover!important;display:block;background:#eee7da}
#jb-review #jb-thumbnail-grid strong,#jb-review #jb-thumbnail-grid small{overflow-wrap:anywhere;font-size:13px;line-height:1.35;min-height:0}
#jb-review #jb-thumbnail-grid small{color:#715329}
#jb-review #jb-thumbnail-pages{display:grid;grid-template-columns:1fr auto 1fr;gap:8px;align-items:center;margin:12px 0}
#jb-review #jb-thumbnail-pages button{min-height:44px}
#jb-review[data-flow="review"][data-person-mode="detail"]{padding-bottom:110px!important}
#jb-review[data-flow="review"][data-person-mode="detail"] #jb-person-actions{position:fixed;bottom:0;left:50%;transform:translateX(-50%);width:min(calc(100% - 16px),680px);box-sizing:border-box;padding:8px 8px max(8px,env(safe-area-inset-bottom));background:#fffdf7;border:1px solid #ded4c4;border-radius:12px 12px 0 0;box-shadow:0 -4px 18px #39292020;z-index:50;grid-template-columns:1fr 1fr 1.7fr 1fr;gap:5px}
#jb-review[data-flow="review"][data-person-mode="detail"] #jb-person-actions:has(#jb-person-add[hidden]){grid-template-columns:repeat(3,minmax(0,1fr))}
#jb-review #jb-person-actions button{min-height:44px;white-space:normal}
@media(max-width:800px){#jb-review #jb-thumbnail-grid{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media(max-width:460px){#jb-review #jb-thumbnail-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}}
/* Mobile sizing must win over the authenticated workspace shell's shared button/media styles. */
@media(max-width:600px){
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review{padding:10px!important;min-width:0}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-flow:not([hidden]){gap:4px;padding:4px 0;margin:6px 0 8px}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-flow button{box-sizing:border-box;min-width:0;min-height:46px!important;font-size:13px!important;line-height:1.3!important;padding:5px 3px!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-person-nav{grid-template-columns:minmax(0,1fr) minmax(0,1fr);margin:6px 0;gap:5px;padding:6px 0}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-person-nav :is(input,select){box-sizing:border-box;min-width:0;padding:7px 8px!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-person-nav button{box-sizing:border-box;min-width:0;padding:6px 4px!important;font-size:13px!important;line-height:1.35!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-person-actions{grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,1.7fr) minmax(0,1fr)}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-person-actions:has(#jb-person-add[hidden]){grid-template-columns:repeat(3,minmax(0,1fr))}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-person-note{font-size:12px;line-height:1.4}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-results article{padding:8px!important;min-width:0;margin-top:8px}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-results[data-single] .jb-media{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:6px!important;align-items:start}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-results[data-single] .jb-media>figure{box-sizing:border-box;min-width:0;padding:5px;border-radius:9px}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-results[data-single] .jb-media>figure:has(video),html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-results[data-single] .jb-media>figure.jb-attachment{grid-column:1/-1}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-results[data-single] .jb-media img{display:block;width:100%;height:auto;min-height:0!important;aspect-ratio:3/4;max-height:220px!important;object-fit:contain}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-results[data-single] .jb-media video{display:block;width:100%;height:auto;aspect-ratio:16/9;max-height:180px!important;object-fit:contain}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-results[data-single] .jb-media figcaption{padding:4px 0;font-size:12px;line-height:1.4;overflow-wrap:anywhere}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-results[data-single] .jb-media :is(figure a,.jb-media-retry){box-sizing:border-box;width:100%;min-height:44px!important;padding:5px 3px!important;font-size:12px!important;line-height:1.3!important;overflow-wrap:anywhere}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-curated-list{min-width:0;max-width:100%;overflow-wrap:anywhere}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-curated-list .curated-owner{padding:10px}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-curated-list .curated-actions button{min-width:0;max-width:100%;flex:1 1 140px;padding:8px!important;font-size:14px!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-curated-list .curated-grid{grid-template-columns:minmax(0,1fr)}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review #jb-curated-list .jb-match fieldset label:has([data-curated-slot]){min-width:0;width:calc(50% - 8px)}
}
@media(max-height:480px){#jb-review #jb-person-nav{position:static}}
</style><section hidden id="jb-channel-summary" aria-live="polite"></section>
<nav id="jb-flow" aria-label="ขั้นตอนจัดการงาน" hidden>
<button type="button" data-jb-flow="review" aria-pressed="true">ผู้สมัคร</button><button type="button" data-jb-flow="presentation" aria-pressed="false" aria-label="Presentation / ผลการเลือก">จัดชุด / ผลเลือก</button><button type="button" data-jb-flow="settings" aria-pressed="false">ตั้งค่างาน</button>
</nav><aside id="jb-revise" class="jb-revise-card" hidden></aside><div id="jb-person-anchor"></div>
<div id="jb-person-nav" hidden>
<input id="jb-person-query" type="search" placeholder="ค้นหาชื่อผู้สมัคร" aria-label="ค้นหาชื่อผู้สมัคร">
<select id="jb-person-filter" aria-label="กรองผู้สมัคร"><option value="all">ทุกคน</option><option value="new" disabled>ยังไม่อยู่ในชุดเดิม</option><option value="draft">ในชุดร่าง</option></select>
<select id="jb-person-select" aria-label="เลือกผู้สมัคร"></select>
<button type="button" id="jb-person-draft">ชุดร่าง</button>
<div id="jb-person-actions">
<button type="button" id="jb-person-grid-back">รูปทั้งหมด</button>
<button type="button" id="jb-person-prev">ย้อน</button>
<button type="button" id="jb-person-add" hidden>+ ADD</button>
<button type="button" id="jb-person-next">ถัดไป</button>
</div>
<div id="jb-person-note" role="status"></div>
</div><section id="jb-thumbnail-panel" aria-label="รูปผู้สมัคร" hidden>
<div id="jb-thumbnail-grid"></div><div id="jb-thumbnail-pages"><button type="button" id="jb-thumb-prev">หน้าก่อน</button><span id="jb-thumb-count" role="status"></span><button type="button" id="jb-thumb-next">หน้าถัดไป</button></div>
</section>${jobBoardOwnerRequest()}<div id="jb-results"></div></section><script>
(()=>{
const root=document.getElementById('jb-review'),q=s=>root.querySelector(s),base='/v1/admin/jobs/broadcast';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let cursor=null,entryJob=null,entryBusy=false,briefBusy=false,closeBusy=false,loadSequence=0;
const candidateRef=/^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/;
async function readAllCandidates(id,sequence){let cursor='',job=null,rows=[],seen=new Set(),refs=new Set();do{const d=await api('/'+encodeURIComponent(id)+'/candidates?page=1&owner_review=1'+(cursor?'&cursor='+encodeURIComponent(cursor):''));if(sequence!==loadSequence)return null;if(d.job?.id!==id||!Array.isArray(d.candidates)||!(d.next_cursor===null||typeof d.next_cursor==='string'&&d.next_cursor))throw Error('โหลดใบสมัครไม่ครบ · กรุณาลองใหม่');job=d.job;for(const row of d.candidates){if(!candidateRef.test(row.application_ref||'')||refs.has(row.application_ref))throw Error('พบรายการไม่ครบหรือซ้ำ · กรุณาโหลดใหม่');refs.add(row.application_ref);rows.push(row)}q('#jb-status').textContent='กำลังโหลดใบสมัคร '+rows.length+' รายการ…';cursor=d.next_cursor;if(cursor&&seen.has(cursor))throw Error('โหลดใบสมัครไม่ครบ · กรุณาลองใหม่');seen.add(cursor)}while(cursor);return{job,candidates:rows};}
const briefFields=['title','date','time','duration','area','venue_name','compensation','customer_count','customer_gender','media_count','listing_description','safe_customer_description','required_appearance_profile','owner_note'];
function briefValue(job,key){if(key==='owner_note')return job.protected?.owner_note||'';if(key==='media_count')return String(Math.min(8,Number(job.public?.media_requirements?.count)||8));return String(job.public?.[key]??'')}
async function api(path){const r=await fetch(base+path,{credentials:'same-origin',cache:'no-store'});const d=await r.json();if(!r.ok||!d.ok)throw Error(r.status===401?'กรุณาเข้าสู่ระบบหลังบ้านด้วยสิทธิ์ทีมงาน':d.error||'โหลดข้อมูลไม่ได้');return d}
function showClose(job,message='') {
 const box=q('#jb-close-controls');if(!box)return;box.hidden=!job;if(!job)return;
 q('#jb-close').hidden=job.status!=='published';q('#jb-close').disabled=closeBusy;
 q('#jb-close-status').textContent=message||(job.status==='closed'?'ปิดรับสมัครแล้ว · ดูผู้สมัครและคัดเลือกต่อได้':job.status==='published'?'เปิดรับสมัครอยู่':job.status==='draft'?'ประกาศยังไม่เผยแพร่':'ประกาศนี้ไม่ได้เปิดรับสมัคร');
}
async function closeJob() {
 if(closeBusy||!entryJob||entryJob.status!=='published')return;
 const job=entryJob,sequence=loadSequence;closeBusy=true;showClose(job,'กำลังปิดรับสมัคร…');let saved=null,failure='';
 try {
   const response=await fetch(base+'/'+encodeURIComponent(job.id)+'/close',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify({expected_updated_at:job.updated_at})});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true||data.job?.id!==job.id||data.job.status!=='closed')throw Error(response.status===401?'owner_admin_session_required':data.error||'job_close_unconfirmed');
   saved=data.job;
 } catch(error) {failure=error.message;try{const data=await api('/'+encodeURIComponent(job.id));if(data.job?.id===job.id)saved=data.job}catch{}}
 finally {
   closeBusy=false;
   if(sequence!==loadSequence){
     if(q('#jb-id').value.trim()!==job.id){showClose(entryJob);return}
     // A read started before closing must not restore the published state.
     await load();if(entryJob?.id!==job.id)return;
   }else if(entryJob?.id===job.id){if(saved)showEntry(saved)}else{showClose(entryJob);return}
   showClose(entryJob,entryJob.status==='closed'?'ปิดรับสมัครแล้ว · ดูผู้สมัครและคัดเลือกต่อได้':failure==='job_close_conflict'?'งานนี้มีการแก้ไขล่าสุด · ตรวจสถานะแล้วกดปิดรับสมัครอีกครั้ง':failure==='owner_admin_session_required'?'Session หมดอายุ · เข้าสู่ระบบแล้วลองใหม่':'ยังยืนยันการปิดรับสมัครไม่ได้ · โหลดงานอีกครั้งเพื่อตรวจสอบ');
 }
}
function showBrief(job) {
 const box=q('#jb-brief-settings'),form=q('#jb-brief-form');
 if(!box || !form)return;
 box.hidden=!job;if(!job)return;
 for(const key of briefFields){const el=form.elements.namedItem(key);if(el)el.value=briefValue(job,key)}
 q('#jb-brief-revision').textContent='Revision '+(Number(job.public?.brief_revision)||1);
 q('#jb-brief-reviewed').checked=false;
 q('#jb-brief-status').textContent='';
 q('#jb-brief-save').disabled=briefBusy;
}
async function saveBrief(event) {
 event.preventDefault();
 if(briefBusy||!entryJob)return;
 const job=entryJob,sequence=loadSequence,form=q('#jb-brief-form'),fields={};
 for(const key of briefFields){const el=form.elements.namedItem(key);if(!el)continue;const value=String(el.value??'').trim();if(value!==briefValue(job,key).trim())fields[key]=['customer_count','media_count'].includes(key)?Number(value):value}
 if(!Object.keys(fields).length){q('#jb-brief-status').textContent='ไม่มีข้อมูลที่เปลี่ยน';return}
 if(!q('#jb-brief-reviewed').checked){q('#jb-brief-status').textContent='ตรวจและยืนยันข้อความก่อนบันทึก';return}
 briefBusy=true;q('#jb-brief-save').disabled=true;q('#jb-brief-status').textContent='กำลังบันทึกบรีฟ…';let saved=null,failure='';
 try {
   const res=await fetch(base+'/'+encodeURIComponent(job.id)+'/brief',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify({expected_updated_at:job.updated_at,reviewed_public_copy:true,fields})});
   const data=await res.json().catch(()=>({}));
   if(!res.ok||data.ok!==true||data.job?.id!==job.id)throw Error(data.error||'job_brief_unconfirmed');
   saved=data.job;
 } catch(e) {failure=e.message;try{const data=await api('/'+encodeURIComponent(job.id));if(data.job?.id===job.id)saved=data.job}catch{}}
 finally{
   briefBusy=false;
   if(sequence!==loadSequence||entryJob?.id!==job.id)return;
   const ok=saved&&Object.keys(fields).every(key=>String(briefValue(saved,key)).trim()===String(fields[key]).trim());
   if(ok)showEntry(saved);
   else {
     // Preserve typed local changes on a conflict or lost network response.
     // A newer authoritative revision requires a fresh explicit review.
     if(saved){entryJob=saved;q('#jb-brief-revision').textContent='Revision '+(Number(saved.public?.brief_revision)||1);}
     q('#jb-brief-reviewed').checked=false;
     q('#jb-brief-save').disabled=false;
   }
   q('#jb-brief-status').textContent=ok?'บันทึกบรีฟแล้ว · ลิงก์เดิมใช้ต่อได้':failure==='job_brief_conflict'?'มีการแก้ไขจากอีกแท็บ · ข้อความที่พิมพ์ยังอยู่ กรุณาตรวจและยืนยันใหม่':'ยังยืนยันการแก้บรีฟไม่ได้ · ข้อความยังอยู่ กรุณาตรวจอีกครั้ง';
 }
}
function entryMode(job){return job.public?.application_entry_mode||(job.public?.world==='public'&&job.public?.listing_kind==='recruitment'?'direct':'my_model')}
function entryHint(){if(!entryJob)return;const privateJob=entryJob.public?.world==='private',mode=q('#jb-entry-mode').value;
q('#jb-entry-mode').disabled=entryBusy||privateJob;q('#jb-entry-save').disabled=entryBusy||privateJob||mode===entryMode(entryJob);
q('#jb-entry-hint').textContent=privateJob?'งาน Private ใช้ MY MODEL เพื่อยืนยันตัวตน':mode==='direct'?'รับข้อมูลและรูปผ่าน Job Board เข้าคิวผู้สนใจงานนี้ · ใช้ลิงก์เดิมได้':'เปิดผ่าน MY MODEL ตามเส้นทางเดิม · ใช้ลิงก์เดิมได้'}
function showEntry(job){entryJob=job?.id?job:null;root.dispatchEvent?.(new CustomEvent('mmd-job-board-selected',{detail:{job:entryJob}}));if(entryJob&&q('#jb-overview')&&boardRows.has(entryJob.id)){const old=boardRows.get(entryJob.id),next={...entryJob};if(!Object.prototype.hasOwnProperty.call(next,'owner_review')&&!next.owner_review_unavailable){if(Object.prototype.hasOwnProperty.call(old,'owner_review'))next.owner_review=old.owner_review;if(old.owner_review_unavailable)next.owner_review_unavailable=true;}boardRows.set(entryJob.id,next);}showBrief(entryJob);showClose(entryJob);const box=q('#jb-entry-settings');if(!box)return;box.hidden=!entryJob;if(!entryJob)return;
q('#jb-entry-mode').value=entryMode(job);q('#jb-entry-current').textContent=entryMode(job)==='direct'?'ส่งตรงผ่าน Job Board':'ผ่าน MY MODEL';q('#jb-entry-status').textContent='';
const link=q('#jb-entry-link');try{const url=new URL(job.broadcast_url);if(!['mmdbkk.com','www.mmdbkk.com'].includes(url.hostname)||url.protocol!=='https:'||!/^\\/j\\/[A-F0-9]{12}$/.test(url.pathname)||url.username||url.password||url.port||url.search||url.hash)throw Error();link.href=url.href;link.hidden=false}catch{link.removeAttribute('href');link.hidden=true}entryHint()}
async function saveEntry(){if(entryBusy||!entryJob)return;const job=entryJob,mode=q('#jb-entry-mode').value,sequence=loadSequence;if(job.public?.world==='private'||mode===entryMode(job))return;
entryBusy=true;entryHint();q('#jb-entry-status').textContent='กำลังบันทึกช่องทาง…';let saved=null,failure='';
try{const r=await fetch(base+'/'+encodeURIComponent(job.id)+'/entry-mode',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify({application_entry_mode:mode,expected_updated_at:job.updated_at})});const d=await r.json();if(!r.ok||!d.ok||d.job?.id!==job.id||entryMode(d.job)!==mode)throw Error(d.error||'job_entry_mode_unconfirmed');saved=d.job}
catch(e){failure=e.message;try{const d=await api('/'+encodeURIComponent(job.id));if(d.job?.id===job.id)saved=d.job}catch{}}
finally{entryBusy=false;if(sequence!==loadSequence){if(q('#jb-id').value.trim()===job.id){await load();if(entryJob?.id===job.id&&entryMode(entryJob)===mode)q('#jb-entry-status').textContent='บันทึกแล้ว · ใช้ลิงก์ Broadcast เดิมได้'}entryHint()}else if(entryJob?.id===job.id){if(saved)showEntry(saved);entryHint();q('#jb-entry-status').textContent=saved&&entryMode(saved)===mode?'บันทึกแล้ว · ใช้ลิงก์ Broadcast เดิมได้':failure==='job_entry_mode_conflict'?'งานนี้มีการแก้ไขล่าสุด · ตรวจช่องทางที่โหลดมาแล้วเลือกอีกครั้ง':failure==='owner_admin_session_required'?'Session หมดอายุ · เข้าสู่ระบบแล้วลองใหม่':'ยังยืนยันการเปลี่ยนช่องทางไม่ได้ · โหลดงานอีกครั้งเพื่อตรวจสอบ'}else{entryHint()}}}
const boardRows=new Map(),boardCounts=new Map(),boardPending=new Set();let boardEpoch=0,boardBusy=false,boardLimit=12,boardActive=0,boardPeople=[];
const qaCandidate=(id,a)=>id==='JOB-20261214-4B0C9E512589'&&a.application_ref==='APP-20261214-B45593E69F93';
function qaJob(j){if(j.owner_review?.kind==='real')return false;if(j.owner_review?.kind==='qa')return true;return j.is_test===true||j.controls?.is_test===true||/^JOB-(?:QA|TEST)(?:-|$)/i.test(j.id)||/^(?:งานทดสอบ|ประกาศทดสอบ|QA|TEST)(?:\\s|[:·_-]|$)/i.test(String(j.public?.title||'').trim());}
function reviewReadable(j){return !!j&&j.owner_review_unavailable!==true&&Object.prototype.hasOwnProperty.call(j,'owner_review');}
function completionLabel(j){if(!reviewReadable(j))return 'อ่านสถานะไม่ได้ · กดรีเฟรช';return {in_progress:'ยังไม่จบ',completed:'งานจบแล้ว',cancelled:'งานยกเลิก'}[j.owner_review?.completion]||'ยังไม่ยืนยันว่าจบ';}
function kindLabel(j){if(!reviewReadable(j))return qaJob(j)?'มีป้ายทดสอบ · ยังไม่ยืนยัน':'อ่านประเภทไม่ได้';return j.owner_review?.kind==='real'?'งานจริง · ยืนยันแล้ว':j.owner_review?.kind==='qa'?'QA · ยืนยันแล้ว':qaJob(j)?'มีป้ายทดสอบ · รอยืนยัน':'ประเภทงานยังไม่ยืนยัน';}
function intakeLabel(j){return {published:'เปิดรับสมัคร',closed:'ปิดรับสมัคร',draft:'ร่าง',paused:'พักประกาศ',expired:'หมดอายุ'}[j.status]||'ไม่ทราบสถานะประกาศ';}
function countRows(id,rows){const c={applications:0,contacts:0,drafts:0,qa:0};for(const a of rows){if(qaCandidate(id,a)){c.qa++;continue}if(a.submission_status==='draft'){c.drafts++;continue}if(a.submission_status!=='submitted')continue;if(a.application_kind==='direct_contact'||a.application_ref.startsWith('APP-CONTACT-'))c.contacts++;else c.applications++;}return c;}
function validCounts(c){return c&&['applications','contacts','drafts','qa'].every(k=>Number.isSafeInteger(c[k])&&c[k]>=0);}
function countLabel(c){return c.applications+' ใบสมัคร · ติดต่อ '+c.contacts+' · ร่าง '+c.drafts+(c.qa?' · QA '+c.qa:'');}
function boardVisible(){const search=q('#jb-board-query').value.trim().toLowerCase(),filter=q('#jb-board-filter').value;return [...boardRows.values()].filter(j=>{const qa=qaJob(j);return (filter==='qa'?qa:!qa&&(filter==='all'||filter==='other'&&!['published','closed'].includes(j.status)||filter===j.status||filter===j.owner_review?.completion||filter==='unconfirmed'&&(!j.owner_review?.completion||j.owner_review.completion==='unknown')))&&[j.id,j.public?.title,j.public?.date,j.public?.area].some(v=>String(v||'').toLowerCase().includes(search));}).sort((a,b)=>Number(b.status==='published')-Number(a.status==='published')||String(b.created_at||b.updated_at||b.id).localeCompare(String(a.created_at||a.updated_at||a.id)));}
function showCount(node,c){node.textContent='';const n=document.createElement('strong');n.textContent=c?String(c.applications):'—';const label=document.createElement('small');label.textContent=c?'ใบสมัคร': 'ยังไม่ยืนยัน';node.append(n,label);}
function renderBoard(){if(!q('#jb-overview'))return;const visible=boardVisible(),list=q('#jb-board-list');list.replaceChildren();const rows=[...boardRows.values()],qa=rows.filter(qaJob).length,real=rows.filter(j=>!qaJob(j));q('#jb-board-summary').textContent=(boardBusy?'กำลังโหลด · ':'')+'พบ '+rows.length+' งาน'+(cursor?' (ยังมีเพิ่มเติม)':'')+' · เปิดรับ '+real.filter(j=>j.status==='published').length+' · ปิดรับ '+real.filter(j=>j.status==='closed').length+' · งานจบ '+real.filter(j=>j.owner_review?.completion==='completed').length+' · ระบุ QA '+qa+' · แสดง '+Math.min(boardLimit,visible.length)+' / '+visible.length;
for(const j of visible.slice(0,boardLimit)){const button=document.createElement('button');button.type='button';button.className='jb-board-card';button.dataset.jobId=j.id;const info=document.createElement('span'),state=document.createElement('span');state.className='jb-state';state.dataset.state=qaJob(j)?'qa':j.status;state.textContent=(qaJob(j)?'ระบุทดสอบ / QA · ':'')+intakeLabel(j);const title=document.createElement('strong');title.textContent=j.public?.title||j.id;const meta=document.createElement('small');meta.textContent=[j.public?.date,j.public?.time,j.public?.area,j.public?.world==='private'?'Private':'Public',j.public?.listing_kind==='recruitment'?'รับโมเดลใหม่':'งาน'].filter(Boolean).join(' · ');const detail=document.createElement('small');detail.textContent=j.id+' · '+kindLabel(j)+' · '+completionLabel(j);const breakdown=document.createElement('small');breakdown.dataset.breakdown=j.id;const c=boardCounts.get(j.id);breakdown.textContent=c?countLabel(c):boardCounts.has(j.id)?'นับไม่ได้ · กดรีเฟรช':'กำลังนับใบสมัคร…';info.append(state,title,meta,detail,breakdown);const count=document.createElement('span');count.className='jb-board-count';count.dataset.count=j.id;showCount(count,c);button.append(info,count);button.onclick=()=>{q('#jb-select').value=j.id;q('#jb-id').value=j.id;load();};list.append(button);}
if(!visible.length&&!boardBusy){const p=document.createElement('p');p.textContent='ไม่พบงานในตัวกรองนี้';list.append(p);}
q('#jb-board-next').hidden=visible.length<=boardLimit;q('#jb-more').hidden=!cursor;queueBoardCounts();}
async function fetchCount(id,epoch){let next='',seen=new Set(),refs=new Set(),total={applications:0,contacts:0,drafts:0,qa:0};do{const d=await api('/'+encodeURIComponent(id)+'/candidates?page=1&summary=1'+(next?'&cursor='+encodeURIComponent(next):''));if(epoch!==boardEpoch)return null;if(d.job?.id!==id||!(d.next_cursor===null||typeof d.next_cursor==='string'&&d.next_cursor))throw Error('count_incomplete');let c;if(validCounts(d.counts))c=d.counts;else if(Array.isArray(d.candidates)){for(const a of d.candidates){if(!candidateRef.test(a.application_ref||'')||refs.has(a.application_ref))throw Error('count_duplicate');refs.add(a.application_ref);}c=countRows(id,d.candidates);}else throw Error('count_incomplete');for(const k of Object.keys(total))total[k]+=c[k];next=d.next_cursor;if(next&&seen.has(next))throw Error('count_cursor');seen.add(next);}while(next);return total;}
function queueBoardCounts(){if(!q('#jb-overview')||q('#jb-overview').hidden)return;for(const j of boardVisible().slice(0,boardLimit)){if(boardActive>=3)break;if(boardCounts.has(j.id)||boardPending.has(j.id))continue;const epoch=boardEpoch;boardPending.add(j.id);boardActive++;fetchCount(j.id,epoch).then(c=>{if(epoch===boardEpoch&&!boardCounts.has(j.id))boardCounts.set(j.id,c);}).catch(()=>{if(epoch===boardEpoch&&!boardCounts.has(j.id))boardCounts.set(j.id,null);}).finally(()=>{boardActive--;if(epoch===boardEpoch){boardPending.delete(j.id);const c=boardCounts.get(j.id),node=q('[data-count="'+j.id+'"]'),breakdown=q('[data-breakdown="'+j.id+'"]');if(node)showCount(node,c);if(breakdown)breakdown.textContent=c?countLabel(c):'นับไม่ได้ · กดรีเฟรช';}queueBoardCounts();});}}
async function jobs(more=false){if(boardBusy)return;boardBusy=true;const epoch=++boardEpoch;boardPending.clear();if(!more){cursor=null;boardLimit=12;boardRows.clear();boardCounts.clear();q('#jb-select').innerHTML='<option value="">เลือกงานจากรายการ</option>';}q('#jb-board-summary').textContent='กำลังโหลดรายการงาน…';try{let pages=0,seen=new Set();do{const d=await api('?limit=50&owner_review=1'+(cursor?'&cursor='+encodeURIComponent(cursor):''));if(epoch!==boardEpoch)return;if(!Array.isArray(d.jobs)||!(d.next_cursor===null||typeof d.next_cursor==='string'&&d.next_cursor))throw Error('โหลดงานไม่ครบ · โปรดลองอีกครั้ง');for(const j of d.jobs){if(!candidateRef.test(j.id||''))continue;if(!boardRows.has(j.id)){const o=document.createElement('option');o.value=j.id;o.textContent=(j.public?.title||j.id)+' · '+j.id;q('#jb-select').append(o);}boardRows.set(j.id,j);}cursor=d.next_cursor;if(cursor&&seen.has(cursor))throw Error('โหลดงานไม่ครบ · โปรดลองอีกครั้ง');seen.add(cursor);pages++;}while(cursor&&pages<10);boardBusy=false;renderBoard();}catch(e){boardBusy=false;renderBoard();q('#jb-board-summary').textContent=e.message+' · ข้อมูลที่โหลดแล้วอาจไม่ครบ';}}
let presentedRefs=null,volumeReview=false,thumbPage=0;
const THUMB_PAGE_SIZE=12;
function reviseSummary(context){
  const box=q('#jb-revise');
  box.replaceChildren();box.hidden=!context;
  if(!context)return;
  const title=document.createElement('strong');
  title.textContent='Revise 2 · เก็บ '+context.count+' คนเดิมไว้';
  box.append(title);
  for(const text of context.lines){
    const line=document.createElement('div');line.textContent=text;box.append(line);
  }
}
function flowView(stage,scroll=false){
  if(!q('#jb-flow')||!q('#jb-detail-top')||q('#jb-detail-top').hidden)return;
  root.dataset.flow=stage;q('#jb-flow').hidden=false;
  for(const b of q('#jb-flow').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.jbFlow===stage));
  if(stage==='review')refreshPeople();
  if(scroll)q('#jb-flow').scrollIntoView?.({block:'start'});
}
function detailMode(id){if(!q('#jb-overview'))return;delete root.dataset.flow;q('#jb-flow').hidden=true;presentedRefs=null;volumeReview=false;thumbPage=0;delete root.dataset.personMode;q('#jb-thumbnail-panel').hidden=true;q('#jb-thumbnail-grid').replaceChildren();reviseSummary(null);q('#jb-person-query').value='';q('#jb-person-filter').value='all';q('#jb-person-filter').options[1].disabled=true;q('#jb-overview').hidden=!!id;q('#jb-detail-top').hidden=!id;q('#jb-detail-heading').textContent=id?'งาน '+(boardRows.get(id)?.public?.title||id):'';q('#jb-person-nav').hidden=true;q('#jb-start-review').hidden=true;q('#jb-owner-review').hidden=true;boardPeople=[];if(id)flowView('review');}
let reviewJob=null,reviewBusy=false;
function renderOwnerReview(job){const panel=q('#jb-owner-review');if(!panel)return;reviewJob=job;panel.hidden=!job;if(!job)return;const r=job.owner_review;q('#jb-review-kind').value=r?.kind||'unknown';q('#jb-review-completion').value=r?.completion||'unknown';q('#jb-review-current').textContent=kindLabel(job)+' · '+completionLabel(job);const readable=reviewReadable(job);q('#jb-review-note').textContent=readable?'':'อ่านสถานะไม่สำเร็จ · เปิดงานใหม่ก่อนแก้ไข';q('#jb-review-kind').disabled=!readable;q('#jb-review-completion').disabled=!readable;q('#jb-review-save').disabled=reviewBusy||!readable;panel.open=false;}
async function saveReview(){if(reviewBusy||!reviewReadable(reviewJob)||reviewJob.id!==entryJob?.id)return;const job=reviewJob,sequence=loadSequence,body={kind:q('#jb-review-kind').value,completion:q('#jb-review-completion').value,expected_revision:job.owner_review?.revision??null};reviewBusy=true;q('#jb-review-save').disabled=true;q('#jb-review-note').textContent='กำลังบันทึก…';try{const res=await fetch(base+'/'+encodeURIComponent(job.id)+'/owner-review',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify(body)});const data=await res.json();if(!res.ok||data.ok!==true||data.job_id!==job.id||data.owner_review?.kind!==body.kind||data.owner_review?.completion!==body.completion||!data.owner_review?.revision)throw Error(data.error||'review_unconfirmed');const saved={...(boardRows.get(job.id)||job),owner_review:data.owner_review};boardRows.set(job.id,saved);if(sequence===loadSequence){renderOwnerReview(saved);q('#jb-owner-review').open=true;q('#jb-review-note').textContent='บันทึกแล้ว · ไม่เปลี่ยนประกาศ';}}catch(e){if(sequence===loadSequence)q('#jb-review-note').textContent=e.message==='owner_review_conflict'?'มีคนแก้ไขสถานะแล้ว · กลับรายการและเปิดงานใหม่':'ยังยืนยันการบันทึกไม่ได้ · เปิดงานใหม่เพื่อตรวจสอบ';}finally{reviewBusy=false;if(q('#jb-review-save'))q('#jb-review-save').disabled=!reviewReadable(reviewJob);}}
const personButton=p=>p?.element.querySelector('[data-jb-shortlist]');
const picked=p=>personButton(p)?.getAttribute('aria-pressed')==='true';
const personIndex=()=>Number(q('#jb-person-select').value);
const wasPresented=p=>!!p&&!!presentedRefs?.has(p.application.application_ref);
function allowedPerson(p){
  const text=q('#jb-person-query').value.trim().toLocaleLowerCase('th'),filter=q('#jb-person-filter').value;
  return (!text||p.label.toLocaleLowerCase('th').includes(text))&&(filter==='draft'?picked(p):filter==='new'?!!personButton(p)&&!wasPresented(p):true);
}
function adjacentPerson(index,step){for(let n=index+step;n>=0&&n<boardPeople.length;n+=step)if(allowedPerson(boardPeople[n]))return n;return -1;}
function readyImages(el){for(const img of el.querySelectorAll('img')){img.loading='eager';img.decoding='async';}}
function renderThumbnails(){
  const grid=q('#jb-thumbnail-grid'),panel=q('#jb-thumbnail-panel');
  panel.hidden=!boardPeople.length;
  if(root.dataset.personMode!=='grid')return;
  const visible=boardPeople.map((p,i)=>({p,i})).filter(({p})=>allowedPerson(p));
  const pages=Math.max(1,Math.ceil(visible.length/THUMB_PAGE_SIZE));
  thumbPage=Math.min(thumbPage,pages-1);
  const page=visible.slice(thumbPage*THUMB_PAGE_SIZE,(thumbPage+1)*THUMB_PAGE_SIZE);
  grid.replaceChildren();
  for(const {p,i} of page){
    const b=document.createElement('button'),photo=document.createElement('span'),name=document.createElement('strong'),status=document.createElement('small');
    b.type='button';b.className='jb-thumb';b.dataset.personIndex=String(i);
    b.setAttribute('aria-current',String(i===personIndex()));
    photo.className='jb-thumb-photo';
    // Reuse the authenticated preview from the existing detailed card (including HEIF).
    const source=p.application.application_kind==='direct_contact'?null:p.element.querySelector('.jb-media img');
    if(source?.getAttribute('src')){
      const img=document.createElement('img');img.alt='';img.loading='lazy';img.decoding='async';
      img.addEventListener('error',()=>{photo.textContent='เปิดรูปในรายละเอียด';});
      img.src=source.getAttribute('src');photo.append(img);
    }else photo.textContent='ไม่มีรูปตัวอย่าง';
    name.textContent=p.label;
    status.textContent=picked(p)?'✓ ในชุดร่าง':wasPresented(p)?'อยู่ใน Present เดิม':personButton(p)?'พร้อมตรวจ':'ตรวจรายละเอียด';
    b.append(photo,name,status);b.onclick=()=>visitPerson(i);grid.append(b);
  }
  q('#jb-thumb-count').textContent=visible.length?(thumbPage*THUMB_PAGE_SIZE+1)+'–'+(thumbPage*THUMB_PAGE_SIZE+page.length)+' / '+visible.length:'ไม่พบผู้สมัคร';
  q('#jb-thumb-prev').disabled=thumbPage===0;
  q('#jb-thumb-next').disabled=thumbPage+1>=pages;
}
function showThumbnailGrid(){
  root.dataset.personMode='grid';
  // Return to the page containing the currently reviewed person.
  const visible=boardPeople.map((p,i)=>({p,i})).filter(({p})=>allowedPerson(p));
  const pos=visible.findIndex(({i})=>i===personIndex());
  if(pos>=0)thumbPage=Math.floor(pos/THUMB_PAGE_SIZE);
  for(const p of boardPeople)for(const media of p.element.querySelectorAll('video,audio'))if(!media.paused)media.pause();
  flowView('review');refreshPeople();
  q('#jb-person-anchor').scrollIntoView?.({block:'start'});
}
function applyPersonFilter(){
  thumbPage=0;
  const index=personIndex();
  if(index<0||!boardPeople[index]||!allowedPerson(boardPeople[index])){
    q('#jb-person-select').value=String(adjacentPerson(-1,1));
  }
  refreshPeople();
}
function refreshPeople(message=''){
  if(!boardPeople.length)return;
  const select=q('#jb-person-select'),index=personIndex(),person=boardPeople[index];
  let count=0;
  boardPeople.forEach((p,i)=>{
    const hide=!allowedPerson(p)||(index>=0&&i!==index);
    if(hide&&!p.element.hidden)for(const video of p.element.querySelectorAll('video,audio'))if(!video.paused)video.pause();
    if(p.element.hidden!==hide)p.element.hidden=hide;
    const chosen=picked(p);
    if(chosen)count++;
    select.options[i+1].textContent=(chosen?'✓ ':'')+p.label+(wasPresented(p)?' · อยู่ใน Presentation แล้ว':'');
    select.options[i+1].hidden=!allowedPerson(p);select.options[i+1].disabled=!allowedPerson(p);
    if(!hide&&index>=0&&root.dataset.flow==='review'&&root.dataset.personMode==='detail')readyImages(p.element);
  });
  q('#jb-results').toggleAttribute('data-single',!!person);
  q('#jb-person-prev').disabled=adjacentPerson(index,-1)<0;
  q('#jb-person-next').disabled=adjacentPerson(index,1)<0;
  const button=q('#jb-person-add'),chosen=picked(person);
  button.hidden=!personButton(person)||(volumeReview&&wasPresented(person)&&!chosen);
  button.disabled=!chosen&&count>=12;
  button.setAttribute('aria-pressed',String(chosen));
  button.textContent=chosen?'✓ เอาออก':count>=12?'ชุดเต็ม':index===boardPeople.length-1?'+ ADD':'+ ADD แล้วถัดไป';
  q('#jb-person-draft').hidden=!q('#jb-shortlist')||q('#jb-shortlist').hidden;
  q('#jb-person-draft').textContent=(volumeReview?'Revise 2 · เพิ่ม ':'ชุดร่าง ')+count+'/12';
  const reason=volumeReview&&wasPresented(person)?'อยู่ในชุดเดิมแล้ว · ไม่ต้องเสนอซ้ำ':button.hidden&&person?(person.application.application_kind==='direct_contact'?'ติดต่อเท่านั้น':qaCandidate(entryJob.id,person.application)?'ข้อมูลทดสอบ':person.application.applicant?.share_profile_consent!==true?'ยังไม่ยินยอมให้เสนอโปรไฟล์':'ยังเพิ่มเข้าชุดไม่ได้'):'';
  q('#jb-person-note').textContent=[person?(index+1)+' / '+boardPeople.length:(boardPeople.some(allowedPerson)?'ดูทั้งหมด':'ไม่พบผู้สมัครตรงตัวกรอง'),message,q('#jb-shortlist-hint')?.textContent.startsWith('บันทึกรายชื่อไม่ได้')?'บันทึกไม่ได้ อย่าเพิ่งรีเฟรช':'',reason||(!chosen&&count>=12?'ชุดเต็ม · เอาออกก่อนเพิ่มคนใหม่':'')].filter(Boolean).join(' · ');
  renderThumbnails();
}
function visitPerson(index,message){
  if(index!==-1&&(!boardPeople[index]||!allowedPerson(boardPeople[index])))return;
  root.dataset.personMode='detail';
  q('#jb-person-select').value=String(index);
  flowView('review');
  refreshPeople(message);
  q('#jb-person-anchor').scrollIntoView?.({block:'start'});
}
function peopleNav(rows){
  const nav=q('#jb-person-nav');if(!nav)return;
  boardPeople=rows;nav.hidden=!rows.length;
  const jump=q('#jb-start-review');jump.hidden=!rows.length;
  jump.textContent='รูปผู้สมัคร ('+rows.length+')';
  const select=q('#jb-person-select');select.replaceChildren();
  const all=document.createElement('option');all.value='-1';all.textContent='ทุกคน / ทุกข้อความ';select.append(all);
  rows.forEach((p,i)=>{
    const a=p.application,o=document.createElement('option');o.value=String(i);
    p.label=(i+1)+'. '+(a.applicant?.nickname||'ไม่ระบุชื่อ')+(qaCandidate(entryJob.id,a)?' · QA':a.application_kind==='direct_contact'?' · ติดต่อส่วนตัว':'');
    o.textContent=p.label;select.append(o);
    const info=document.createElement('details'),summary=document.createElement('summary');
    info.className='jb-person-info';summary.textContent='ข้อมูลติดต่อและสถานะใบสมัคร';info.append(summary);
    info.append(...p.element.querySelectorAll('.jb-contact-line'));
    const media=p.element.querySelector('.jb-media');
    if(a.application_kind!=='direct_contact'){
      const heading=p.element.querySelector('h3');
      heading.after(p.element.querySelector('.jb-facts'));
      const message=p.element.querySelector('.jb-customer-message');if(message)media.after(message);
    }
    (p.element.querySelector('.jb-customer-message')||media).after(info);
  });
  const focus=new URLSearchParams(location.search).get('application_ref');
  const target=rows.findIndex(p=>p.application.application_ref===focus);
  const first=rows.findIndex(p=>p.application.application_kind!=='direct_contact'&&!qaCandidate(entryJob.id,p.application));
  root.dataset.personMode=target>=0?'detail':'grid';thumbPage=0;select.value=String(target>=0?target:Math.max(0,first));refreshPeople();
}
function addPerson(){
  const index=personIndex(),person=boardPeople[index],source=personButton(person);
  if(!source||source.disabled)return;
  const before=picked(person);
  source.click();
  if(before===picked(person)){refreshPeople('ยังไม่ได้แก้ชุดร่าง');return;}
  const following=adjacentPerson(index,1);const next=!before&&following>=0?following:index;
  visitPerson(next,(before?'เอาออกแล้ว · ':'เพิ่มแล้ว · ')+(person.application.applicant?.nickname||'ไม่ระบุชื่อ'));
}
function contactAttachments(media,id,application){for(const u of application.uploads||[]){const slot=Number(u.slot);if(!Number.isInteger(slot)||slot<1||slot>5||u.kind!=='attachment')continue;const url=base+'/'+encodeURIComponent(id)+'/candidates/'+encodeURIComponent(application.application_ref)+'/media/'+slot;
const name=String(u.name||'ไฟล์แนบ '+slot),type=String(u.content_type||'');const tag=['image/jpeg','image/png','image/webp','image/gif'].includes(type)?'img':['video/mp4','video/quicktime','video/webm'].includes(type)?'video':['audio/mpeg','audio/mp4','audio/wav','audio/x-wav','audio/ogg','audio/webm'].includes(type)?'audio':null;
const figure=document.createElement('figure');figure.className='jb-attachment';const label=document.createElement('figcaption');label.textContent=name;
if(tag){const preview=document.createElement(tag);if(tag==='img'){preview.alt=name;preview.loading='lazy'}else{preview.controls=true;preview.preload='metadata'}preview.src=url;preview.addEventListener('error',()=>{label.textContent=name+' · เปิดตัวอย่างไม่ได้ ใช้ลิงก์ไฟล์ด้านล่าง'});figure.append(preview)}figure.append(label);
if(Number.isFinite(u.bytes)&&u.bytes>0){const size=document.createElement('small');size.textContent=u.bytes>=1048576?(u.bytes/1048576).toFixed(1)+' MB':Math.max(1,Math.ceil(u.bytes/1024))+' KB';figure.append(size)}
const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener';link.textContent=tag?'เปิดไฟล์ขนาดเต็ม':'ดาวน์โหลดไฟล์';figure.append(link);media.append(figure)}}
function tgStage(a){
 const t=a.notification_contact?.telegram;
 return t?.verified===true?'verified':t?.state==='expired'||(t?.state==='pending'&&Date.parse(t.expires_at)<=Date.now())?'expired':t?.state==='pending'?'pending':'unconfirmed';
}
function channelSummary(rows){
 const box=q('#jb-channel-summary');if(!box)return;
 const eligible=rows.filter(a=>a.application_kind!=='direct_contact'&&!qaCandidate(entryJob.id,a));
 box.hidden=!eligible.length;
 if(!eligible.length)return;
 const stats={verified:0,pending:0,expired:0,unconfirmed:0};
 for(const a of eligible)stats[tgStage(a)]++;
 box.replaceChildren();
 const heading=document.createElement('strong');heading.textContent='Telegram · '+stats.verified+' / '+eligible.length+' ใบสมัครยืนยันแล้ว';box.append(heading);
 for(const [key,label] of [['pending','รอกด Start'],['expired','ลิงก์หมดอายุ'],['unconfirmed','ยังไม่พบการยืนยัน']]){
   const part=document.createElement('span');part.textContent=label+' '+stats[key];box.append(part);
 }
}
function telegramContact(el,application){const contact=application.notification_contact?.telegram;const note=document.createElement('p');note.className='jb-telegram-contact';note.dataset.stage=tgStage(application);if(contact?.verified===true){note.textContent='Telegram ยืนยันแล้ว · ช่องทางรับแจ้งผล';if(/^[A-Za-z0-9_]{5,32}$/.test(contact.telegram_username||'')){const link=document.createElement('a');link.href='https://t.me/'+encodeURIComponent(contact.telegram_username);link.target='_blank';link.rel='noopener noreferrer';link.textContent=' @'+contact.telegram_username;note.append(link)}}else{note.textContent=note.dataset.stage==='pending'?'Telegram · ขอลิงก์แล้ว รอกด Start ในแชตบอต':note.dataset.stage==='expired'?'Telegram · ลิงก์หมดอายุ ให้ขอลิงก์ใหม่จากหน้าใบสมัครเดิม':'ยังไม่พบการยืนยัน Telegram'}el.append(note);
 const line=document.createElement('p');line.className='jb-line-readiness';
 line.textContent=application.identity?.verified_model_record_id?'LINE · ตรวจบัญชีที่ผูกกับ Model ก่อนส่ง':application.applicant?.line_id?'LINE ID ที่ฝากไว้ · ติดต่อเองเท่านั้น':'LINE · ยังไม่มีบัญชีที่ยืนยันสำหรับส่งอัตโนมัติ';
 el.append(line)
}
function noticeActions(el,a,job_id){
 if(qaCandidate(job_id,a)||a.application_kind==='direct_contact'||a.submission_status!=='submitted'||a.owner_screening?.excluded||!/^JOB-[0-9]{8}-[A-F0-9]{12}$/.test(job_id))return;
 const verified=tgStage(a)==='verified',info=a.curated_job_status,application_ref=a.application_ref;
 const final=info&&['selected','released'].includes(info.kind)&&info.event_id;
 if(verified&&!final)return;
 const wrap=document.createElement('div'),output=document.createElement('p'),button=document.createElement('button');
 wrap.className='jb-attachment';output.setAttribute('role','status');button.type='button';
 const model=a.identity?.verified_model_record_id;
 const automatic=!!model&&(['VERIFIED_LINE_MODEL','APPROVED_LINKED_MODEL'].includes(a.identity.identity_class)||a.identity.binding_source==='owner_decision'&&a.owner_decision?.decision==='bind_to_existing_model');
 const action=verified?'resend_final':'invite_telegram',label=verified?'ส่งผลคัดเลือกอีกครั้งทาง Telegram':'ส่งคำเชิญเชื่อม Telegram ผ่าน LINE';
 button.textContent=label;button.disabled=!verified&&!automatic;wrap.append(button);
 if(!verified){
   const copy=document.createElement('button');copy.type='button';copy.textContent='คัดลอกคำเชิญสำหรับ LINE';
   const message='MMD · เชื่อม Telegram เพื่อรับผลคัดเลือกครับ\\nเปิดลิงก์ในเบราว์เซอร์เดิมที่ส่งใบสมัคร กด “ยืนยัน Telegram” แล้วกด Start ในแชตบอตภายใน 15 นาที ไม่ต้องสมัครใหม่ครับ\\nhttps://mmdbkk.com/j/'+job_id.slice(-12);
   copy.onclick=async()=>{try{await navigator.clipboard.writeText(message);output.textContent='คัดลอกแล้ว · วางในแชต LINE ของผู้สมัครคนนี้'}catch{output.textContent=message}};
   wrap.append(copy);
   if(!automatic)output.textContent='ยังไม่ผูกบัญชี LINE ที่ยืนยันแล้ว · คัดลอกไปส่งในแชตเดิมได้';
 }
 button.onclick=async()=>{
   if(button.disabled)return;
   const name=a.applicant?.nickname||application_ref;
   if(!window.confirm(label+' ให้ '+name+' เท่านั้น'+(verified?' · '+(info.kind==='selected'?'ลูกค้าเลือกแล้ว ยังไม่ยืนยันงาน':'ไม่ได้รับเลือกและคืนคิว'):'')+'?'))return;
   button.disabled=true;output.textContent='กำลังตรวจบัญชีและสถานะล่าสุด…';
   try{
     const body={action,job_id,application_ref,operation_id:crypto.randomUUID(),...(verified?{kind:info.kind,event_id:info.event_id}:{})};
     const response=await fetch(base+'/candidate-notice',{method:'POST',credentials:'same-origin',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
     const data=await response.json();
     output.textContent=response.ok&&data.ok&&data.state==='accepted'?(verified?'Telegram':'LINE')+' รับคำขอส่งแล้ว · ยังไม่ยืนยันว่าอ่านแล้ว':
       data.state==='refresh_required'?'ส่งไม่ได้ · ตรวจผลล่าสุดหรือเปิดงานใหม่อีกครั้ง':'ยังยืนยันการส่งไม่ได้ · ตรวจแชตก่อนลองอีกครั้ง';
   }catch{output.textContent='ยังยืนยันการส่งไม่ได้ · ตรวจแชตก่อนลองอีกครั้ง'}
 };
 wrap.append(output);el.append(wrap);
}
function selectionNotice(el,application){
 const info=application.curated_job_status;if(!info)return;
 const box=document.createElement('div');box.className='jb-attachment';
 const title=document.createElement('strong'),notes=document.createElement('p'),delivery=document.createElement('p');
 const expired=info.kind==='tbc'&&Date.parse(info.expires_at)<=Date.now();
 title.textContent=info.kind==='selected'?'ลูกค้าเลือกแล้ว · รอยืนยันงาน':info.kind==='released'?'ไม่ได้รับเลือก · คืนคิว':expired?'TBC · หมดช่วงตรวจคิว':'TBC · ขอเช็กคิว';
 notes.textContent=info.available===true?'Model แจ้งว่าง':info.available===false?'Model แจ้งไม่สะดวก':expired?'ไม่ได้รับคำตอบในเวลาที่กำหนด':info.kind==='tbc'?'รอคำตอบ Model':'ยังไม่ใช่การยืนยันงาน';
 const labels={sent:'ส่งแล้ว',pending:'รอผล',contact_unverified:'ยังไม่ยืนยันผู้รับ',line_runtime_unavailable:'ช่องทางไม่พร้อม',not_attempted:'ไม่ได้ส่ง',manual_review:'ตรวจสอบการส่ง',telegram_uncertain:'ยังยืนยันการส่งไม่ได้',telegram_not_configured:'ช่องทางไม่พร้อม',link_unavailable:'ลิงก์ไม่พร้อม'};
 const label=value=>labels[value]||(value?'ตรวจสอบการส่ง':'รอผล');
 const action=info.delivery==='manual_review'&&!expired?'ต้องตรวจสอบและติดต่อเอง · ':'';
 delivery.textContent=action+'LINE '+label(info.line_status)+' · Telegram Model '+label(info.model_telegram_status)+' · Telegram ทีมงาน '+label(info.telegram_status);
 if(info.line_status==='sent'||info.model_telegram_status==='sent')delivery.textContent+=' · สถานะการส่งไม่ใช่การยืนยันว่าอ่านแล้ว';
 box.append(title,notes,delivery);el.append(box)
}
function curatedStatus(el,application){const info=application.curated_application;if(!info)return;const box=document.createElement('div');box.className='jb-attachment';const label=document.createElement('strong');label.textContent=info.queue_state==='selected'?'อยู่ในตัวเลือกสุดท้าย · ไม่ส่งข้อความคืนคิว':'คืนคิวงานนี้แล้ว · Curated Application'+(info.admission_round==='R2'?' · R2':'');const note=document.createElement('p');const delivery={sent:'แจ้ง LINE แล้ว',pending:'กำลังส่งแจ้งเตือน',contact_unverified:'รอติดต่อเอง: ยังไม่มี LINE ที่ยืนยันสำหรับส่งอัตโนมัติ',selected_in_final:'อยู่ในตัวเลือกสุดท้าย',manual_review:'ต้องติดต่อต่อเอง: การส่งอัตโนมัติยังไม่สำเร็จ'};note.textContent=(info.model_id?'Model ID: '+info.model_id:'กำลังเตรียม Model ID')+(application.curated_job_status?'':' · '+(delivery[info.delivery]||'กำลังตรวจสถานะแจ้งเตือน'));const progress=document.createElement('p');progress.textContent=info.completion==='completed'?'รับทราบแล้ว · ให้ช่วยดูงานอื่นต่อ':info.completion==='declined'?'ยังไม่ต้องการให้ช่วยดูงานเพิ่ม':'ข้อมูลและรูปเดิมผ่านคัดแล้ว · รอรับทราบ';box.append(label,note,progress);if(info.extras){const extra=document.createElement('p');extra.style.whiteSpace='pre-wrap';extra.textContent=[info.extras.occupation&&'อาชีพ: '+info.extras.occupation,info.extras.work_scope&&'งานที่สะดวก: '+info.extras.work_scope,info.extras.available_at&&'เวลาที่สะดวก: '+info.extras.available_at,info.extras.note&&'เพิ่มเติม: '+info.extras.note].filter(Boolean).join(' · ');box.append(extra)}if(info.queue_state==='selected'){el.append(box);return}try{const url=new URL(info.continuation_url);if(url.origin==='https://sigil.mmdbkk.com'&&url.pathname.startsWith('/public/api/jobs/curated/')&&/^jbc_[a-f0-9]{32}$/.test(url.pathname.slice('/public/api/jobs/curated/'.length))&&url.hash.startsWith('#t=')){const link=document.createElement('a');link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';link.textContent=application.curated_job_status?'เปิดหน้ารับทราบ':'เปิดใบสมัครต่อ';const copy=document.createElement('button');copy.type='button';copy.textContent='คัดลอกลิงก์ให้ผู้สมัครคนนี้';copy.onclick=async()=>{try{await navigator.clipboard.writeText(url.href);copy.textContent='คัดลอกแล้ว'}catch{copy.textContent='เปิดหน้ารับทราบแล้วคัดลอกลิงก์'}};box.append(link,copy)}}catch{}el.append(box)}
function addScreeningButton(el,job,a){
 const excluded=a.owner_screening?.excluded===true;
 if(a.application_kind==='direct_contact'||a.application_ref.startsWith('APP-CONTACT-')||(!excluded&&(a.curated_job_status||a.curated_application)))return;
 const button=document.createElement('button');button.type='button';button.dataset.jbScreening=a.application_ref;button.textContent=excluded?'กู้คืนผู้สมัคร':'✕ คัดออก';button.style.borderColor='#c07780';button.style.color='#f5b8be';button.style.minHeight='44px';
 const note=document.createElement('small');note.setAttribute('role','status');note.textContent=excluded?'คัดออกจากการเตรียมชุดใหม่ · ข้อมูลและรูปยังอยู่':'คัดออกเฉพาะงานนี้ · ถ้าอยู่ใน Presentation เดิม ให้แก้ชุดนั้นด้วย';
 button.onclick=async()=>{const sequence=loadSequence;button.disabled=true;note.textContent='กำลังบันทึก…';try{
  const res=await fetch(base+'/'+encodeURIComponent(job.id)+'/candidates/'+encodeURIComponent(a.application_ref)+'/screening',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify({excluded:!excluded,expected_revision:a.owner_screening?.revision??null})});
  const data=await res.json();
  if(!res.ok||data.ok!==true||data.job_id!==job.id||data.application_ref!==a.application_ref||data.owner_screening?.excluded!==!excluded||!data.owner_screening.revision)throw Error(data.error||'screening_unconfirmed');
  if(sequence===loadSequence){await load();if(q('#jb-id').value.trim()===job.id)q('#jb-status').textContent+=excluded?' · กู้คืนแล้ว':' · คัดออกแล้ว';}
 }catch(error){if(sequence===loadSequence){note.textContent=error.message==='owner_screening_locked'?'ผู้สมัครมีสถานะงานแล้ว · เปิดงานใหม่เพื่อตรวจสอบ':'ยังยืนยันการบันทึกไม่ได้ · เปิดงานใหม่เพื่อตรวจสอบ';}}
 };el.append(button,note);
}
async function load(){const id=q('#jb-id').value.trim(),sequence=++loadSequence;showEntry(null);detailMode(id);const box=q('#jb-results');box.replaceChildren();if(q('#jb-channel-summary'))q('#jb-channel-summary').hidden=true;if(!id){q('#jb-status').textContent='เลือกงานเพื่อดูผู้สนใจ';return}q('#jb-status').textContent='กำลังโหลดผู้สนใจ…';try{const d=await readAllCandidates(id,sequence);if(!d||sequence!==loadSequence)return;showEntry(d.job);const submitted=d.candidates.filter(a=>a.submission_status==='submitted');const cards=[],people=[],excludedCards=[];if(q('#jb-overview')){boardRows.set(id,d.job);boardCounts.set(id,countRows(id,d.candidates));q('#jb-detail-heading').textContent=(d.job.public?.title||id)+' · '+intakeLabel(d.job);renderOwnerReview(d.job);};q('#jb-status').textContent='งาน '+(d.job.public?.title||id)+' · '+id+' · '+countLabel(countRows(id,d.candidates))+' · ตรวจครบทุกหน้า';channelSummary(submitted);for(const a of submitted){const el=document.createElement('article');const linked=a.identity?.verified_model_record_id;el.innerHTML='<h3>'+esc(a.applicant?.nickname||'ไม่ระบุชื่อ')+'</h3><p class="jb-contact-line">LINE: '+esc(a.applicant?.line_id||'—')+' · เบอร์: '+esc(a.applicant?.phone||'—')+'</p><p class="jb-contact-line">งานต้นทาง: '+esc(d.job.public?.title||id)+' · '+esc(id)+'</p><p class="jb-contact-line">รายการ: '+esc(a.application_ref)+'</p><p class="jb-contact-line">'+(linked?'ผูก Model แล้ว: '+esc(linked):'ยังไม่ผูก Model')+' · '+esc(a.workflow_status)+' · '+esc(a.identity?.identity_class)+'</p><div class="jb-media"></div>';const profile=a.applicant||{},hidden=a.owner_screening?.excluded===true&&!a.curated_job_status&&!a.curated_application;if(!hidden)people.push({element:el,application:a});if(qaCandidate(id,a)){const qa=document.createElement('strong');qa.textContent='QA · ใบสมัครทดสอบ ไม่ใช่ผู้สมัครจริง';el.append(qa);}
if(a.application_kind==='direct_contact'){const label=document.createElement('strong');label.textContent='ขอติดต่อส่วนตัว · ไม่ใช่ใบสมัคร';const message=document.createElement('p');message.textContent=profile.direct_contact_message||'—';message.style.whiteSpace='pre-wrap';const note=document.createElement('p');note.textContent='สำหรับติดต่อกลับเท่านั้น · ห้ามใช้เพื่อเสนอโปรไฟล์แก่ลูกค้า';const notification=document.createElement('p');const states={sent:'ส่ง Telegram แล้ว',pending:'รอส่ง Telegram',not_configured:'Telegram ยังไม่ได้ตั้งค่า',not_sent:'แจ้งเตือนไม่สำเร็จ',unconfirmed:'ยังยืนยันการส่ง Telegram ไม่ได้'};notification.textContent='Telegram: '+(states[a.owner_notification?.state]||'ไม่ทราบสถานะ');const media=el.querySelector('.jb-media');contactAttachments(media,id,a);el.append(label,message,note,media,notification);box.append(el);continue;}
const facts=[profile.age&&'อายุ '+profile.age+' ปี',profile.height_cm&&'สูง '+profile.height_cm+' ซม.',profile.weight_kg&&'หนัก '+profile.weight_kg+' กก.',profile.area&&'ย่าน '+profile.area,profile.available_at&&'พร้อม '+profile.available_at.replace('T',' ').replace('+07:00',' เวลาไทย'),profile.work_scope&&'ขอบเขตงาน '+profile.work_scope,profile.referral&&'ผู้แนะนำ '+profile.referral,profile.share_profile_consent===true?'ยินยอมให้เสนอโปรไฟล์แล้ว':'ตรวจความยินยอมก่อนเสนอโปรไฟล์'].filter(Boolean);
const readiness=document.createElement('p');readiness.className='jb-facts';readiness.textContent=facts.join(' · ');el.append(readiness);
if(typeof profile.customer_message==='string'&&profile.customer_message.trim()){const message=document.createElement('section');message.className='jb-customer-message';const label=document.createElement('strong');label.textContent='ข้อความถึงลูกค้า';const text=document.createElement('p');text.textContent=profile.customer_message;text.style.whiteSpace='pre-wrap';message.append(label,text);el.append(message)}
telegramContact(el,a);selectionNotice(el,a);noticeActions(el,a,id);curatedStatus(el,a);
const media=el.querySelector('.jb-media');for(const u of a.uploads||[]){const slot=Number(u.slot);if(!Number.isInteger(slot)||slot<1||slot>10)continue;const url=base+'/'+encodeURIComponent(id)+'/candidates/'+encodeURIComponent(a.application_ref)+'/media/'+slot;const caption=u.kind==='clip'?'คลิป':u.kind==='compcard'?'คอมการ์ด':'รูป '+slot;const previewUrl=u.kind!=='clip'&&(slot<=8||slot===10)&&['image/heic','image/heif'].includes(u.content_type)?'/v1/admin/model-selections/curated/job-board-preview/'+encodeURIComponent(id)+'/'+encodeURIComponent(a.application_ref)+'/'+slot:url;const figure=document.createElement('figure'),label=document.createElement('figcaption');label.textContent=caption;const node=document.createElement(u.kind==='clip'?'video':'img');if(u.kind==='clip'){node.controls=true;node.preload='none'}else{node.alt=caption;node.loading='lazy';node.decoding='async'}node.src=previewUrl;const retry=document.createElement('button');retry.type='button';retry.className='jb-media-retry';retry.textContent='โหลด '+caption+' อีกครั้ง';retry.hidden=true;retry.onclick=()=>{retry.hidden=true;label.textContent=caption+' · กำลังโหลด…';node.removeAttribute('src');node.src=previewUrl};node.addEventListener('load',()=>{label.textContent=caption;retry.hidden=true});node.addEventListener('error',()=>{label.textContent=caption+' · เปิดไฟล์ไม่ได้';retry.hidden=false});const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener';link.textContent='เปิด'+caption+'ขนาดเต็ม';figure.append(node,label,retry,link);media.append(figure)}addScreeningButton(el,d.job,a);if(hidden)excludedCards.push(el);else box.append(el);cards.push({element:el,application:a})}if(excludedCards.length){const tray=document.createElement('details'),summary=document.createElement('summary');tray.className='jb-attachment';tray.dataset.jbExcluded='true';summary.textContent='คัดออกแล้ว · '+excludedCards.length+' คน';tray.append(summary,...excludedCards);box.append(tray)}peopleNav(people);root.dispatchEvent?.(new CustomEvent('mmd-job-board-candidates-ready',{detail:{job:d.job,cards}}));if(!submitted.length)box.textContent='ยังไม่มีผู้ส่งข้อมูลสำหรับงานนี้'}catch(e){if(sequence===loadSequence)q('#jb-status').textContent=e.message}}
if(q('#jb-brief-form'))q('#jb-brief-form').onsubmit=saveBrief;
if(q('#jb-close'))q('#jb-close').onclick=closeJob;
if(q('#jb-entry-mode'))q('#jb-entry-mode').onchange=entryHint;if(q('#jb-entry-save'))q('#jb-entry-save').onclick=saveEntry;
if(q('#jb-overview')){q('#jb-review-save').onclick=saveReview;q('#jb-board-query').oninput=q('#jb-board-filter').onchange=()=>{boardLimit=12;renderBoard()};q('#jb-board-next').onclick=()=>{boardLimit+=12;renderBoard()};q('#jb-back').onclick=()=>{q('#jb-id').value='';q('#jb-select').value='';load();if(boardRows.size)renderBoard();else jobs()};
// Keep the optional owner panel independent of the standalone entry release.
q('#jb-results').before(q('#jb-person-anchor'),q('#jb-person-nav'),q('#jb-thumbnail-panel'));
q('#jb-detail-top').after(q('#jb-flow'));
for(const button of q('#jb-flow').querySelectorAll('button'))button.onclick=()=>{
  flowView(button.dataset.jbFlow,true);
  if(button.dataset.jbFlow==='presentation'&&q('#jb-curated-list')?.hidden&&!q('#jb-shortlist')?.hidden)q('#jb-presentation-open')?.click();
};
q('#jb-person-query').oninput=applyPersonFilter;q('#jb-person-filter').onchange=applyPersonFilter;
root.addEventListener('mmd-job-board-flow',e=>{if(e.detail?.stage)flowView(e.detail.stage,true)});
root.addEventListener('mmd-job-board-presentation-state',e=>{
 const detail=e.detail;if(detail?.job!==entryJob?.id)return;
 if(volumeReview){
   volumeReview=!!detail.context;reviseSummary(detail.context);
   if(!volumeReview)q('#jb-person-filter').value='all';
 }
 presentedRefs=new Set(detail.refs||[]);q('#jb-person-filter').options[1].disabled=false;refreshPeople();
});
root.addEventListener('mmd-job-board-volume-review',e=>{
 if(e.detail?.job!==entryJob?.id)return;
 volumeReview=true;root.dataset.personMode='grid';reviseSummary(e.detail.context);q('#jb-person-query').value='';q('#jb-person-filter').value='new';flowView('review',true);applyPersonFilter();
});
const topbar=document.querySelector?.('#mmd-job-board-workspace .mmdop__topbar');
if(topbar&&typeof ResizeObserver==='function'){
  const alignReview=()=>{root.style.setProperty('--jb-top-offset',getComputedStyle(topbar).position==='sticky'?topbar.offsetHeight+'px':'0px');root.style.setProperty('--jb-flow-height',(q('#jb-flow').offsetHeight||60)+'px')};
  alignReview();const reviewObserver=new ResizeObserver(alignReview);reviewObserver.observe(topbar);reviewObserver.observe(q('#jb-flow'));
}
q('#jb-person-select').onchange=()=>visitPerson(personIndex());
q('#jb-person-prev').onclick=()=>{const i=adjacentPerson(personIndex(),-1);if(i>=0)visitPerson(i)};
q('#jb-person-next').onclick=()=>{const i=adjacentPerson(personIndex(),1);if(i>=0)visitPerson(i)};
q('#jb-start-review').onclick=showThumbnailGrid;
q('#jb-person-grid-back').onclick=showThumbnailGrid;
q('#jb-thumb-prev').onclick=()=>{if(thumbPage>0){thumbPage--;renderThumbnails()}};
q('#jb-thumb-next').onclick=()=>{if(!q('#jb-thumb-next').disabled){thumbPage++;renderThumbnails()}};
q('#jb-person-add').onclick=event=>{if(event.detail<=1)addPerson()};
q('#jb-person-draft').onclick=()=>{flowView('presentation');const draft=q('#jb-shortlist');draft.scrollIntoView?.({block:'start'});draft.tabIndex=-1;draft.focus({preventScroll:true})};
root.addEventListener('mmd-job-board-shortlist-changed',()=>refreshPeople());
}q('#jb-jobs').onclick=()=>jobs();q('#jb-more').onclick=()=>jobs(true);q('#jb-select').onchange=()=>{q('#jb-id').value=q('#jb-select').value;load()};q('#jb-search').onsubmit=e=>{e.preventDefault();load()};
const checks=new Map();
for(const button of root.querySelectorAll?.('[data-test-channel]') || [])button.onclick=async()=>{
 const name=q('#jb-test-name').value.trim(),model_record_id=q('#jb-test-record').value.trim(),channel=button.dataset.testChannel;
 const output=q('#jb-test-output'),label=channel==='line'?'LINE':'Telegram';
 if(!name||!/^rec[A-Za-z0-9]{14,24}$/.test(model_record_id)){output.textContent='ตรวจชื่อและรหัสระเบียน Models ให้ครบ';return}
 const key=model_record_id+':'+channel;
 if(checks.get(key)==='done'){output.textContent='ส่งคำขอไปแล้ว กรุณาตรวจแชตก่อนส่งซ้ำ';return}
 if(!window.confirm('ส่งข้อความทดสอบจริงทาง '+label+' ถึง '+name+' เพียงคนเดียว?'))return;
 const operation_id=checks.get(key)||crypto.randomUUID();checks.set(key,operation_id);
 const controls=q('#jb-test-channels').querySelectorAll('input,button');
 controls.forEach(b=>b.disabled=true);
 output.textContent='กำลังตรวจผู้รับ…';
 try{
   const response=await fetch(base+'/channel-check',{method:'POST',credentials:'same-origin',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify({name,model_record_id,operation_id,channel})});
   const data=await response.json();
   if(response.ok&&data.ok===true&&data.state==='accepted'){
     checks.set(key,'done');output.textContent=name+' · '+label+' รับคำขอส่งแล้ว รอผู้รับตอบยืนยันในแชต';
   }else output.textContent=({mismatch:'ชื่อและรหัสไม่ตรงกับบัญชีที่ใช้งาน',contact_unverified:'ยังไม่ได้ยืนยัน '+label+' ใน Models',already_attempted:'มีคำขอเดิม กรุณาตรวจแชตก่อน',owner_required:'เฉพาะเจ้าของระบบ'})[data.state]||'ยังยืนยันการส่งไม่ได้ กรุณาตรวจแชตก่อน';
 }catch{output.textContent='ยังยืนยันการส่งไม่ได้ กรุณาตรวจแชตก่อน'}
 finally{controls.forEach(b=>b.disabled=false)}
};
const deepLinkJob=new URLSearchParams(location.search).get('job_id');if(deepLinkJob&&/^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/.test(deepLinkJob)){q('#jb-id').value=deepLinkJob;load();}else if(q('#jb-overview'))jobs();
})();</script>`;
}
