import { PARTNER_JOB_SALES_JS, PARTNER_JOB_SALES_CSS } from "./partner-job-sales-ui";
import { PARTNER_ANNOUNCEMENTS_JS, PARTNER_ANNOUNCEMENTS_CSS } from "./partner-announcements-ui";
import { PARTNER_LVMAX_JS, PARTNER_LVMAX_CSS } from "./partner-lvmax";
import { PARTNER_HERO_JS } from "./partner-dashboard-skin";
import { PARTNER_OPERATIONS_JS, PARTNER_OPERATIONS_CSS } from "./partner-operations";

export const PARTNER_CONTROL_ROOM_JS = String.raw`
(function () {
  "use strict";
  var params = new URLSearchParams(window.location.search);
  var token = params.get("t") || "";
  var root = document.querySelector("[data-partner-control-room]");
  if (!root || !token) return;

  var state = { data:null, model:null, vault:null, vaultEnvelope:null, vaultPin:"", vaultRevision:null, vaultReady:false, vaultQueue:Promise.resolve(), vaultConflict:false, authBlocked:false, view:"home" };
  var $ = function (selector, parent) { return (parent || document).querySelector(selector); };
  var $$ = function (selector, parent) { return Array.prototype.slice.call((parent || document).querySelectorAll(selector)); };
  var esc = function (value) { return String(value == null ? "" : value).replace(/[&<>\"']/g, function (c) { return ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"})[c]; }); };
  var money = function (value) { return value == null || value === "" || !Number.isFinite(Number(value)) ? "ยังไม่ยืนยันยอด" : Number(value).toLocaleString("th-TH") + " THB"; };
  var dateTime = function (value) { if (!value) return "—"; var d = new Date(value); return isNaN(d.getTime()) ? esc(value) : d.toLocaleString("th-TH", { dateStyle:"medium", timeStyle:"short", timeZone:"Asia/Bangkok" }); };
  var uid = function (prefix) { var bytes = new Uint8Array(10); crypto.getRandomValues(bytes); return prefix + Array.prototype.map.call(bytes, function (b) { return b.toString(16).padStart(2,"0"); }).join(""); };
  var signInMessage = "เข้าสู่ระบบด้วย LINE อีกครั้งเพื่อเปิดพื้นที่พาร์ทเนอร์";
  var loginUrl = "/sigil/model/dashboard/partner-login";

  function blockPartnerAccess() {
    state.authBlocked = true;
    state.data = null; state.model = null; state.vault = null;
    state.vaultPin = ""; state.vaultSalt = null; state.vaultEnvelope = null;
    state.vaultReady = false; state.vaultConflict = true;
    $(".pcr-shell", root).hidden = true;
    var board = $("[data-ann-home]",root);
    if(board) board.remove();
    var announcementDialog = $("[data-ann-dialog]",root);
    if(announcementDialog) announcementDialog.replaceChildren();
    $$("dialog", root).forEach(function (dialog) { dialog.close(); });
    $$("form", root).forEach(function (form) { form.reset(); });
    $$('[data-vault-pin],[data-general-note],[data-private-travel],[name^="private_"]', root).forEach(function (field) { field.value = ""; });
    $$('[data-jobs],[data-models],[data-home-models],[data-earnings],[data-private-events],[data-model-history],[data-model-contacts],[data-activity],[data-console-history],[data-agreements],[data-performance]', root).forEach(function (el) { el.replaceChildren(); });
    window.location.replace(loginUrl);
  }

  function api(path, options) {
    if (state.authBlocked) return Promise.reject(new Error(signInMessage));
    var joiner = path.indexOf("?") === -1 ? "?" : "&";
    return fetch(path + joiner + "t=" + encodeURIComponent(token), Object.assign({}, options || {}, {referrerPolicy:"no-referrer",cache:"no-store",credentials:"omit"})).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (payload) {
        if (response.status === 401 || (response.status === 403 && ["partner_not_active","partner_not_recognized"].includes(payload.error&&payload.error.code))) blockPartnerAccess();
        if (state.authBlocked) throw new Error(signInMessage);
        if (!response.ok || !payload.ok) {
          var code = payload.error && typeof payload.error === "object" ? payload.error.code : payload.error;
          var messages = {job_detail_changed:"รายละเอียดงานเปลี่ยน กรุณาโหลดข้อมูลล่าสุด",rate_required:"กรอกเรททั้งสองช่องก่อนส่ง",partner_model_scope_forbidden:"โมเดลนี้ไม่อยู่ในสังกัดที่บัญชีนี้จัดการได้",partner_session_scope_forbidden:"บัญชีนี้ไม่มีสิทธิ์ดูงานนี้",roster_order_conflict:"ลำดับถูกแก้จากอีกอุปกรณ์ กรุณาโหลดลำดับล่าสุดก่อนบันทึก",vault_conflict:"ข้อมูลถูกแก้จากอีกอุปกรณ์ กรุณาสำรองแล้วโหลด Vault ใหม่ก่อนบันทึก",vault_revision_required:"กรุณาโหลด Vault ใหม่ก่อนบันทึก",job_already_closed:"งานนี้สรุปผลแล้ว",explicit_share_required:"กรุณายืนยัน Share with MMD",official_verify_required:"งานอยู่ในขั้น Official Verify · ระบบจะเปิดการยืนยันเมื่อการตรวจเสร็จ",partner_confirmation_already_final:"คำตอบของงานนี้ถูกบันทึกแล้ว · รีเฟรชเพื่อดูสถานะล่าสุด",partner_not_active:"สถานะพาร์ทเนอร์กำลังอยู่ในขั้นตรวจสอบ",partner_not_recognized:"Partner Review ของ Boss Per กำลังดำเนินการ",telegram_connect_required:"เชื่อม Telegram เพื่อรับแจ้งงาน · Dashboard ใช้งานได้ตามปกติ",telegram_binding_conflict:"กรุณาติดต่อ MMD เพื่อตรวจสอบบัญชี Telegram"};
          throw new Error((code === "announcement_error" && payload.error.message) || messages[code] || "กรุณาลองอีกครั้ง หรือติดต่อ MMD เพื่อตรวจสอบรายการ");
        }
        return payload;
      });
    });
  }

  function setFlash(message, tone) {
    if (state.authBlocked) { message = signInMessage; tone = "error"; }
    var flash = $("[data-flash]", root);
    if (!flash) return;
    flash.textContent = message || "";
    flash.dataset.tone = tone || "neutral";
    flash.hidden = !message;
    var dialog = $('dialog[open]',root);
    if(dialog){var feedback=$('[data-dialog-feedback]',dialog);if(!feedback){feedback=document.createElement('p');feedback.dataset.dialogFeedback='';feedback.setAttribute('role','status');feedback.className='lv-dialog-feedback';$('.pcr-dialog-head',dialog).after(feedback);}feedback.textContent=message||'';feedback.hidden=!message;}
  }

  ${PARTNER_HERO_JS}

  function showView(name) {
    updatePartnerHero(name);
    state.view = name;
    $$('[data-view-panel]', root).forEach(function (panel) { panel.hidden = panel.dataset.viewPanel !== name; });
    $$('[data-view]', root).forEach(function (button) { button.setAttribute("aria-current", button.dataset.view === name ? "page" : "false"); });
  }

  function renderMetrics(data) {
    var summary = data.summary || {};
    var metrics = $("[data-metrics]", root);
    metrics.innerHTML = [
      ["โมเดลในสังกัด", summary.activeModels || 0],
      ["งานที่ต้องดู", summary.upcomingJobs || 0],
      ["รอจ่าย", money(summary.pendingAmount)],
      ["จ่ายแล้ว", money(summary.paidAmount)]
    ].map(function (item) { return '<article><span>' + esc(item[0]) + '</span><strong>' + esc(item[1]) + '</strong></article>'; }).join("");
  }

  function detailedJobCard(job) {
    var note = state.vault && state.vault.travel_notes ? (state.vault.travel_notes[job.session_record_id] || "") : "";
    var finalLabel = job.status === "confirmed" ? "ยืนยันงานแล้ว" : job.status === "declined" ? "บันทึกการปฏิเสธแล้ว" : "";
    var modelLink = job.status === "confirmed" && job.agreement_system !== "bridge"
      ? '<div class="pcr-model-link"><label><span>ราคาที่โมเดลจะได้รับ (บาท)</span><input type="number" inputmode="numeric" min="1" step="1" data-model-pay placeholder="เช่น 12000"></label><button type="button" class="ghost" data-model-link>ออกลิงก์ให้โมเดล</button><small>ไม่บังคับ · ใช้เมื่อไม่สะดวกประสานงานเอง ลิงก์ไม่แสดงว่ามาจาก MMD</small><output data-model-link-out hidden></output></div>'
      : '';
    var actions = finalLabel ? '<div class="pcr-job-locked" role="status"><b>' + finalLabel + '</b></div>' + modelLink
      : !job.working_system ? '<div class="pcr-job-locked" role="status"><b>รอ MMD ตรวจข้อตกลงงานนี้</b><span>ยังไม่เปิดให้ยืนยัน</span></div>'
      : job.confirmation_allowed === true
      ? '<div class="pcr-actions"><button type="button" data-job-action="confirm">' + (job.agreement_system === "bridge" ? "ยืนยัน: โมเดลรับทราบวัน เวลา และเรทแล้ว" : "ยืนยันงาน") + '</button><button type="button" data-job-action="changes" class="ghost">ขอแก้ไข</button><button type="button" data-job-action="decline" class="danger">ปฏิเสธ</button></div>'
      : '<div class="pcr-job-locked" role="status"><b>กำลังเตรียมงาน</b><span>MMD กำลังตรวจข้อมูลก่อนเปิดให้ตอบรับงาน</span></div>';
    var budget = Number(job.partner_source_rate_thb);
    var budgetRow = Number.isFinite(budget) && budget > 0 ? '<div><dt>งบถึงตัว</dt><dd><b>' + esc(money(budget)) + '</b></dd></div>' : '';
    var modelTravel = Number(job.model_travel_fee_thb);
    var travelRow = Number.isFinite(modelTravel) && modelTravel > 0 ? '<div><dt>ค่าเดินทางโมเดล</dt><dd>' + esc(money(modelTravel)) + '</dd></div>' : '';
    var ps = job.profit_share;
    var profitRows = '';
    if (job.working_system === "profit_share" && ps) {
      profitRows = ps.status === "approved"
        ? '<div><dt>รายได้</dt><dd>' + esc(money(ps.revenue_thb)) + '</dd></div><div><dt>ต้นทุนที่ตกลง</dt><dd>' + esc(money(ps.costs_thb)) + '</dd></div><div><dt>กำไรที่แบ่งได้</dt><dd>' + esc(money(ps.distributable_thb)) + '</dd></div><div><dt>ส่วนแบ่ง Partner (' + esc(ps.partner_share_percent) + '%)</dt><dd><b>' + esc(money(ps.partner_amount_thb)) + '</b></dd></div>'
        : '<div><dt>ส่วนแบ่ง Partner</dt><dd>' + esc(ps.partner_share_percent == null ? "—" : ps.partner_share_percent + "%") + ' <small>· ตัวเลขจริงแสดงหลัง MMD สรุปยอด</small></dd></div>';
    }
    var changeAlert = job.notification_status === "pending_change"
      ? '<div class="pcr-job-change-alert" role="status"><b>รายละเอียดงานมีการเปลี่ยนแปลง</b><span>ตรวจวัน เวลา และสถานที่ล่าสุดก่อนยืนยันอีกครั้ง</span></div>'
      : '';
    var modelRate = Number(job.model_rate_thb);
    var modelRateRow = job.agreement_system === "bridge" && Number.isFinite(modelRate) && modelRate > 0 ? '<div><dt>เรทถึงโมเดล</dt><dd><b>' + esc(money(modelRate)) + '</b></dd></div>' : '';
    var bridgePct = Number(job.bridge_commission_percent);
    var bridgeRow = job.agreement_system === "bridge"
      ? '<div><dt>ระบบงาน</dt><dd>Bridge' + (Number.isFinite(bridgePct) && bridgePct > 0 ? ' · ค่าแนะนำ ' + esc(bridgePct) + '% <small>· คิดจากยอดที่ชำระจริง</small>' : '') + '</dd></div>'
      : '';
    var locationNote = job.location_status === "pending_customer_confirmation" ? ' <small>· รอลูกค้ายืนยัน</small>' : '';
    return '<article class="pcr-job" data-job="' + esc(job.session_record_id) + '">' +
      '<div class="pcr-job-main"><div><span class="pcr-status">' + esc(job.status || "pending") + '</span><h3>' + esc(job.model_name) + '</h3></div><strong>' + dateTime(job.start_at || job.date) + '</strong></div>' +
      changeAlert +
      '<dl><div><dt>งาน</dt><dd>' + esc(job.work_type || job.work_lane || "MMD assignment") + '</dd></div>' + budgetRow + travelRow + '<div><dt>สถานที่</dt><dd>' + esc(job.location) + locationNote + '</dd></div><div><dt>ลูกค้า</dt><dd>' + esc(job.client_alias) + '</dd></div>' + bridgeRow + modelRateRow + profitRows + '</dl>' +
      actions + '<div class="lv-live-job"><button type="button" class="ghost" data-load-job-detail>MY CO MODEL · สถานะหน้างาน / ETA</button><div data-live-job role="status"></div><details class="lv-history"><summary>ต้องการให้ช่วยประสานงาน</summary><div class="pcr-actions"><button type="button" class="ghost" data-coordinate="issue">ติดปัญหา</button><button type="button" class="ghost" data-coordinate="wrong_place">ไปผิดจุด</button><button type="button" class="ghost" data-coordinate="cancel">ขอพิจารณายกเลิก</button></div></details></div>' +
      '<label class="pcr-private-field"><span>Private travel note · Partner-only encrypted</span><textarea data-private-travel placeholder="เช่น เดินทางถึงกรุงเทพฯ วันที่…" ' + (state.vault ? "" : "disabled") + '>' + esc(note) + '</textarea></label>' +
      '</article>';
  }

  function renderJobs(data) { renderMissionJobs(data.jobs || []); }

  function modelCard(model) { return lvModelCard(model); }
  function renderModels(data) { renderLvModels(data); }

  function renderEarnings(data) {
    var finance = data.finance || {};
    var summary = finance.summary || {};
    var profile = finance.payout_profile || {};
    var reconciliation = finance.reconciliation || {};
    var rows = finance.rows || data.commissions || [];
    var payout = '<article class="pcr-finance-card"><div><small>PAYOUT PROFILE</small><h3>' + esc(profile.configured ? (profile.method || "Configured") : "เพิ่มช่องทางรับเงินเพื่อเตรียม Payout") + '</h3><p>' + esc(profile.configured ? ((profile.account_name || "—") + " · " + (profile.account_ref_masked || "—")) : "ข้อมูลนี้เป็นข้อมูลที่ Partner เลือกแชร์กับ MMD เพื่อการจ่ายเงินเท่านั้น") + '</p></div><span class="pcr-finance-state">' + (profile.configured ? "READY" : "SETUP") + '</span></article>';
    var cards = '<div class="pcr-finance-metrics">' + [
      ["รอดำเนินการ", summary.pending_amount],
      ["อนุมัติแล้ว", summary.approved_amount],
      ["พักการจ่าย", summary.held_amount],
      ["จ่ายแล้ว", summary.paid_amount]
    ].map(function(item){return '<article><span>'+esc(item[0])+'</span><strong>'+esc(money(item[1]))+'</strong></article>';}).join("") + '</div>';
    var warning = reconciliation.required ? '<div class="pcr-finance-warning" role="status"><b>มีรายการเก่าที่ต้อง Reconcile ก่อนรวมยอด</b><p>พบ Commission ID ซ้ำ ' + esc((reconciliation.duplicate_commission_ids || []).join(", ")) + ' · ระบบกันรายการเหล่านี้ออกจากยอดรวมเพื่อป้องกันการนับหรือจ่ายซ้ำ</p></div>' : '';
    var table = rows.length ? '<div class="pcr-table"><table><thead><tr><th>Job</th><th>Model</th><th>System</th><th>Commission</th><th>Payout</th><th>Timeline</th></tr></thead><tbody>' + rows.map(function (row) {
      var reason = row.held_reason || row.void_reason || "";
      var integrity = row.integrity_state === "reconciliation_required" ? '<span class="pcr-audit-flag">RECONCILE</span>' : "";
      var ref = row.payout_reference ? '<small>Ref · ' + esc(row.payout_reference) + '</small>' : '';
      return '<tr data-finance-row="' + esc(row.commission_record_id) + '"><td>' + esc(row.jobId) + '</td><td>' + esc(row.model) + '</td><td>' + esc(row.commission_type || "—") + '</td><td><b>' + esc(money(row.commission)) + '</b><small>ฐาน ' + esc(money(row.basisAmount)) + '</small></td><td><b>' + esc(row.statusLabel || row.payout_status || row.status) + '</b>' + (reason ? '<small>' + esc(reason) + '</small>' : '') + ref + integrity + '</td><td><small>Earned · ' + dateTime(row.earnedAt) + '</small><small>Approved · ' + dateTime(row.approvedAt) + '</small><small>Paid · ' + dateTime(row.paidAt) + '</small></td></tr>';
    }).join("") + '</tbody></table></div>' : '<div class="pcr-empty">รายการรายได้จากงานจริงจะปรากฏที่นี่</div>';
    $("[data-earnings]", root).innerHTML = payout + cards + warning + table;
  }

  function renderTelegram(data) {
    var partner = data.partner || {};
    var target = $("[data-telegram]", root);
    target.dataset.state = partner.telegram_connected ? "connected" : "optional";
    target.innerHTML = partner.telegram_connected
      ? '<div><small>OPTIONAL NOTIFICATION CHANNEL</small><b>Telegram connected</b><span>' + esc(partner.telegram_username ? "@" + String(partner.telegram_username).replace(/^@/,"") : "Verified · พร้อมรับการแจ้งเตือน") + '</span></div><i aria-hidden="true">✓</i>'
      : '<div><small>LINE READY · TELEGRAM OPTIONAL</small><b>Telegram เชื่อมภายหลังได้</b><span>Dashboard ใช้งานได้ด้วย LINE แล้ว · เชื่อม Telegram เมื่อต้องการรับการแจ้งเตือนเพิ่มเติม</span></div><button type="button" data-connect-telegram>Connect Telegram later</button>';
  }

  function prepareMissionHome() {
    var home = $('[data-view-panel="home"]', root);
    if (!home || $("[data-home-models]", home)) return;
    var jobs = $("[data-jobs]", home).parentElement;
    var title = $(".pcr-section-head h3", jobs);
    title.textContent = "Our Mission";
    var roster = document.createElement("section");
    roster.className = "pcr-section pcr-mission-roster";
    roster.innerHTML = '<div class="pcr-section-head"><h3>MY Co MODELS</h3></div><div class="pcr-models" data-home-models></div>';
    var overview = document.createElement("details");
    overview.className = "pcr-mission-extra";
    var summary = document.createElement("summary");
    summary.textContent = "ภาพรวมบัญชีและ Telegram";
    overview.append(summary, $("[data-metrics]", home), $("[data-telegram]", home));
    home.append(jobs, roster, overview);
  }

  function hydrate(data) {
    if (state.authBlocked) return;
    var firstLoad = !state.data;
    if (firstLoad) setFlash("");
    state.data = data;
    $(".pcr-shell", root).hidden = false;
    $("[data-loading]", root).textContent = "";
    $("[data-partner-name]", root).textContent = (data.partner && data.partner.name) || "SĪGIL Partner";
    prepareMissionHome(); prepareLvHome();
    $(".pcr-mission-roster",root).before($("[data-ann-home]",root));
    if(firstLoad && ann.detail && $("[data-ann-dialog]",root).open) {
      annRenderDetail($("[data-ann-body]",root),ann.detail);
    } renderMetrics(data); renderJobs(data); renderModels(data); renderEarnings(data); renderTelegram(data);
    bindDynamic(); renderOperations(data); renderLvAttention(data);
  }

  function bindDynamic() {
    $$('[data-edit-model]', root).forEach(function (button) { button.onclick = function () { openModelEditor(button.closest('[data-model]').dataset.model); setLvEditorMode(button.dataset.editModel === "photo" ? "media" : button.dataset.editModel === "visibility" ? "sales" : button.dataset.editModel === "selling" ? "selling" : "profile"); var form = $("[data-model-form]",root); if (button.dataset.editModel === "photo") form.elements.model_file.focus(); if (button.dataset.editModel === "visibility") form.elements.sales_visibility.focus(); }; });
    $$('[data-job-action]', root).forEach(function (button) { button.onclick = function () { submitJobAction(button); }; });
    $$('[data-model-link]', root).forEach(function (button) { button.onclick = function () { issueModelLink(button); }; });
    bindLvActions();
    var connect = $("[data-connect-telegram]", root);
    if (connect) connect.onclick = connectTelegram;
    $$('[data-private-travel]', root).forEach(function (field) { field.onchange = function () { if (!state.vault) return; var id = field.closest('[data-job]').dataset.job; state.vault.travel_notes[id] = field.value; saveVault().catch(function(error){setFlash(error.message,"error");}); }; });
  }

  function connectTelegram(event) {
    var button = event.currentTarget; button.disabled = true;
    api("/v1/partner/telegram/connect", { method:"POST", headers:{"content-type":"application/json"}, body:"{}" }).then(function (payload) {
      if (payload.telegram_connected) return load();
      if (!payload.connect_url) throw new Error("Telegram link unavailable");
      var target = new URL(payload.connect_url);
      if (target.protocol !== "https:" || target.hostname !== "t.me" || target.username || target.password || !target.searchParams.get("start")) throw new Error("กรุณาลองเชื่อม Telegram อีกครั้ง");
      window.location.href = target.href;
    }).catch(function (error) { button.disabled = false; setFlash(error.message,"error"); });
  }

  function issueModelLink(button) {
    var card = button.closest('[data-job]');
    var box = button.closest('.pcr-model-link');
    var pay = Math.floor(Number($('[data-model-pay]', box).value));
    var out = $('[data-model-link-out]', box);
    if (!(pay > 0)) return setFlash("กรอกราคาที่โมเดลจะได้รับก่อน","error");
    button.disabled = true;
    api("/v1/partner/jobs/model-link", { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({session_record_id:card.dataset.job,pay_model_thb:pay}) }).then(function (payload) {
      var url = new URL(payload.model_confirmation_url);
      if (url.protocol !== "https:") throw new Error("ลิงก์ไม่ถูกต้อง");
      out.hidden = false; out.textContent = url.href;
      button.disabled = false; button.textContent = "คัดลอกลิงก์อีกครั้ง";
      button.onclick = function () { if (navigator.clipboard) navigator.clipboard.writeText(url.href); setFlash("คัดลอกลิงก์แล้ว","success"); };
      if (navigator.clipboard) navigator.clipboard.writeText(url.href).then(function () { setFlash("ออกลิงก์และคัดลอกแล้ว ส่งให้โมเดลได้เลย","success"); }, function () { setFlash("ออกลิงก์แล้ว","success"); });
    }).catch(function (error) { button.disabled = false; setFlash(error.message,"error"); });
  }

  function submitJobAction(button) {
    var card = button.closest('[data-job]');
    var job = (state.data.jobs || []).find(function (item) { return item.session_record_id === card.dataset.job; });
    if (!job || job.confirmation_allowed !== true) return setFlash("งานนี้อยู่ในขั้น Official Verify · ระบบจะเปิดการยืนยันเมื่อการตรวจเสร็จ","error");
    var action = button.dataset.jobAction;
    if(action === "confirm" && state.vaultEnvelope && !state.vault)return ensurePrivate();
    if(action === "confirm" && conflictFor(job).length)return setFlash("คิวชนกับรายการอื่น กรุณาจัดการคิวก่อนยืนยันงาน","error");
    var note = action === "confirm" ? "" : window.prompt(action === "changes" ? "ต้องการแก้ไขอะไร (ข้อความนี้แชร์กับ MMD)" : "เหตุผลที่ปฏิเสธ (ข้อความนี้แชร์กับ MMD)", "");
    if (note === null) return;
    button.disabled = true;
    api("/v1/partner/jobs/action", { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({session_record_id:card.dataset.job,action:action,note:note}) }).then(function () {
      setFlash("อัปเดตสถานะงานแล้ว","success"); return load();
    }).catch(function (error) { button.disabled = false; setFlash(error.message,"error"); });
  }

  function openModelEditor(modelId) {
    var model = (state.data.models || []).find(function (item) { return item.model_record_id === modelId; });
    if (!model) return;
    state.model = model;
    var dialog = $("[data-model-dialog]", root);
    var form = $("[data-model-form]", dialog);
    form.reset();
    form.elements.display_name.value = model.display_name || "";
    form.elements.age.value = model.age || "";
    form.elements.height_cm.value = model.height_cm || "";
    form.elements.weight_kg.value = model.weight_kg || "";
    form.elements.profile_summary.value = model.profile_summary || "";
    form.elements.skills_summary.value = model.skills_summary || "";
    form.elements.experience_summary.value = model.experience_summary || "";
    form.elements.sales_copy.value = model.sales_copy || "";
    var urls = model.portfolio_urls || [];
    form.elements.portfolio_url_1.value = urls[0] || ""; form.elements.portfolio_url_2.value = urls[1] || ""; form.elements.portfolio_url_3.value = urls[2] || "";
    var proposal = model.sales_control && (model.sales_control.proposal || model.sales_control.approved_policy) || {};
    form.elements.partner_source_rate_thb.value = proposal.partner_source_rate_thb || "";
    form.elements.customer_sell_rate_thb.value = proposal.customer_sell_rate_thb || "";
    form.elements.sales_visibility.value = proposal.sales_visibility || "off";
    form.elements.offer_type.value=proposal.offer_type||"default";
    var audiences = proposal.audience_scope || [];
    $$('[name="audience_scope"]', form).forEach(function (input) { input.checked = audiences.indexOf(input.value) !== -1; });
    form.elements.private_note.value = state.vault && state.vault.model_notes ? (state.vault.model_notes[modelId] || "") : "";
    form.elements.private_note.disabled = !state.vault;
    openOperationsModel(model, form);
    setLvEditorMode("profile");
    loadModelSalesSettings(form,model);
    dialog.showModal();
  }

  function profilePayload(form, action) {
    return { action:action, model_record_id:state.model && state.model.model_record_id, display_name:form.elements.display_name.value, age:form.elements.age.value, height_cm:form.elements.height_cm.value, weight_kg:form.elements.weight_kg.value, profile_summary:form.elements.profile_summary.value, skills_summary:form.elements.skills_summary.value, experience_summary:form.elements.experience_summary.value, sales_copy:form.elements.sales_copy.value, portfolio_urls:[form.elements.portfolio_url_1.value,form.elements.portfolio_url_2.value,form.elements.portfolio_url_3.value].filter(Boolean), availability_note:form.elements.availability_note.value, share_with_mmd:form.elements.share_with_mmd.checked };
  }

  function submitProfile(event) {
    event.preventDefault(); var form = event.currentTarget;
    if (form.dataset.editorMode === "selling") return;
    if (!form.elements.share_with_mmd.checked) return setFlash("ยืนยัน Share with MMD เพื่อดำเนินการกับข้อมูลโปรไฟล์ชุดนี้","error");
    var button = form.querySelector('[data-save-profile]'); if(button.disabled)return; button.disabled = true;
    api("/v1/partner/models/change", { method:"POST", headers:{"content-type":"application/json","Idempotency-Key":uid("profile_")}, body:JSON.stringify(profilePayload(form,"update_profile")) }).then(function () {
      if (state.vault) { state.vault.model_notes[state.model.model_record_id] = form.elements.private_note.value; return saveVault(); }
    }).then(function () { setFlash("บันทึกโปรไฟล์และส่งให้ MMD ตรวจแล้ว","success"); $("[data-model-dialog]",root).close(); return load(); }).catch(function (error) { setFlash(error.message,"error"); }).finally(function () { button.disabled=false; });
  }

  var pendingSubmissionKeys=new Map();
  function stableSubmissionKey(path,payload){var identity=path+JSON.stringify(payload);if(!pendingSubmissionKeys.has(identity))pendingSubmissionKeys.set(identity,uid("request_"));return pendingSubmissionKeys.get(identity);}
  function completedSubmission(path,payload){pendingSubmissionKeys.delete(path+JSON.stringify(payload));}
  function submitSales() {
    var button=$("[data-save-sales]",root);if(button.disabled)return;
    var form = $("[data-model-form]",root); if(!form.elements.share_with_mmd.checked)return setFlash("กรุณายืนยัน Share with MMD","error"); var audiences = $$('[name="audience_scope"]:checked',form).map(function (input) { return input.value; });
    if (!audiences.length) return setFlash("เลือกกลุ่มลูกค้าที่ต้องการให้มองเห็นอย่างน้อยหนึ่งกลุ่ม","error");
    button.disabled=true;
    var payload={model_record_id:state.model.model_record_id,offer_type:form.elements.offer_type.value,partner_source_rate_thb:form.elements.partner_source_rate_thb.value,customer_sell_rate_thb:form.elements.customer_sell_rate_thb.value,sales_visibility:form.elements.sales_visibility.value,audience_scope:audiences,share_with_mmd:true,schedule_type:form.elements.schedule_type.value,effective_from_at:bangkokIso(form.elements.effective_from_at.value),effective_until_at:bangkokIso(form.elements.effective_until_at.value),change_reason:"Partner Dashboard control-room proposal"};
    api("/v1/partner/sales/proposal", { method:"POST", headers:{"content-type":"application/json","Idempotency-Key":stableSubmissionKey("sales",payload)}, body:JSON.stringify(payload) }).then(function () { completedSubmission("sales",payload); setFlash("ส่ง Sales Control ให้ Boss Per ตรวจแล้ว","success"); return load(); }).catch(function (error) { setFlash(error.message,"error"); }).finally(function(){button.disabled=false;});
  }

  function uploadModelFile() {
    var button=$("[data-upload-model]",root);if(button.disabled)return;
    var form = $("[data-model-form]",root); var file = form.elements.model_file.files[0];
    if (!file) return setFlash("เลือกไฟล์เพื่ออัปโหลด","error");
    if (!form.elements.share_with_mmd.checked) return setFlash("ยืนยัน Share with MMD เพื่อส่งไฟล์โปรไฟล์","error");
    var data = new FormData(); data.append("model_record_id",state.model.model_record_id); data.append("share_with_mmd","true"); data.append("file_category","photo"); data.append("file",file);
    button.disabled=true;
    api("/v1/partner/models/upload", {method:"POST",body:data}).then(function () { setFlash("อัปโหลดแล้วและรอ MMD ตรวจ","success"); form.elements.model_file.value="";loadAssets(state.model.model_record_id); }).catch(function (error) { setFlash(error.message,"error"); }).finally(function(){button.disabled=false;});
  }

  function removeModel() {
    if (!window.confirm("ส่งคำขอถอดโมเดลนี้ออกจากสังกัด? Canonical Model จะยังคงอยู่ในระบบ")) return;
    api("/v1/partner/models/change", {method:"POST",headers:{"content-type":"application/json","Idempotency-Key":uid("remove_")},body:JSON.stringify({action:"remove_model",model_record_id:state.model.model_record_id,reason:"Partner requested roster removal",share_with_mmd:true})}).then(function () { setFlash("ส่งคำขอถอดโมเดลแล้ว","success"); $("[data-model-dialog]",root).close(); return load(); }).catch(function (error) { setFlash(error.message,"error"); });
  }

  function addModel(event) {
    event.preventDefault(); var form=event.currentTarget;
    if (!form.elements.share_with_mmd.checked) return setFlash("ยืนยัน Share with MMD เพื่อดำเนินการต่อ","error");
    var payload={action:"add_model",display_name:form.elements.display_name.value,age:form.elements.age.value,height_cm:form.elements.height_cm.value,weight_kg:form.elements.weight_kg.value,profile_summary:form.elements.profile_summary.value,skills_summary:form.elements.skills_summary.value,experience_summary:form.elements.experience_summary.value,sales_copy:form.elements.sales_copy.value,portfolio_urls:[form.elements.portfolio_url_1.value,form.elements.portfolio_url_2.value,form.elements.portfolio_url_3.value].filter(Boolean),share_with_mmd:true};
    api("/v1/partner/models/change",{method:"POST",headers:{"content-type":"application/json","Idempotency-Key":uid("add_")},body:JSON.stringify(payload)}).then(function(){setFlash("เพิ่มโมเดลเข้าสู่การตรวจแล้ว","success");form.reset();$("[data-add-dialog]",root).close();return load();}).catch(function(error){setFlash(error.message,"error");});
  }

  function b64(bytes) { var binary=""; bytes.forEach(function(b){binary+=String.fromCharCode(b);}); return btoa(binary).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,""); }
  function unb64(value) { var base=value.replace(/-/g,"+").replace(/_/g,"/"); while(base.length%4)base+="="; var binary=atob(base); return Uint8Array.from(binary,function(c){return c.charCodeAt(0);}); }
  function vaultKey(pin,salt) { return crypto.subtle.importKey("raw",new TextEncoder().encode(pin),"PBKDF2",false,["deriveKey"]).then(function(key){return crypto.subtle.deriveKey({name:"PBKDF2",salt:salt,iterations:310000,hash:"SHA-256"},key,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);}); }
  function loadVaultEnvelope() { return api("/v1/partner/private-vault").then(function(payload){state.vaultEnvelope=payload.envelope||null;state.vaultRevision=payload.revision||null;state.vaultReady=true;return payload;}); }
  function unlockVault() {
    if(!state.vaultReady)return loadVaultEnvelope().then(unlockVault).catch(function(){setFlash("ยังโหลด Vault ไม่สำเร็จ กรุณาลองใหม่","error");});
    var pin=$("[data-vault-pin]",root).value; if(pin.length<8)return setFlash("Vault PIN ต้องมีอย่างน้อย 8 ตัวอักษร","error");
    var envelope=state.vaultEnvelope; var salt=envelope?unb64(envelope.salt):crypto.getRandomValues(new Uint8Array(16));
    vaultKey(pin,salt).then(function(key){ if(!envelope)return {travel_notes:{},model_notes:{},general_note:""}; return crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(envelope.iv)},key,unb64(envelope.ciphertext)).then(function(plain){return JSON.parse(new TextDecoder().decode(plain));}); }).then(function(data){if(state.authBlocked)return;state.vault=data;state.vault._partner_record_id=state.data.partner.id;state.vaultPin=pin;state.vaultSalt=salt;state.vaultConflict=false;$("[data-vault-pin]",root).value=""; if(!state.vault.travel_notes)state.vault.travel_notes={};if(!state.vault.model_notes)state.vault.model_notes={};$("[data-vault-locked]",root).hidden=true;$("[data-vault-open]",root).hidden=false;$("[data-general-note]",root).value=state.vault.general_note||"";setFlash("Private Vault ปลดล็อกใน browser นี้แล้ว","success");hydrate(state.data);}).catch(function(){setFlash("Vault PIN ไม่ถูกต้อง หรือข้อมูลเสียหาย","error");});
  }
  function saveVault() {
    if(!state.vault||!state.vaultPin)return Promise.reject(new Error("ปลดล็อก Private Vault ก่อนบันทึก"));
    if(state.vaultConflict)return Promise.reject(new Error("Vault ถูกแก้จากอีกอุปกรณ์ กรุณาโหลดใหม่ก่อนบันทึก"));
    state.vault.general_note=$("[data-general-note]",root).value;
    var snapshot=JSON.stringify(state.vault),pin=state.vaultPin,salt=state.vaultSalt||crypto.getRandomValues(new Uint8Array(16));
    var save=state.vaultQueue.catch(function(){}).then(function(){
      if(state.authBlocked)throw new Error("เข้าสู่ระบบอีกครั้ง");
      if(state.vaultConflict)throw new Error("Vault ถูกแก้จากอีกอุปกรณ์ กรุณาโหลดใหม่ก่อนบันทึก");
      var iv=crypto.getRandomValues(new Uint8Array(12));
      return vaultKey(pin,salt).then(function(key){return crypto.subtle.encrypt({name:"AES-GCM",iv:iv},key,new TextEncoder().encode(snapshot));}).then(function(cipher){
        var envelope={version:1,salt:b64(salt),iv:b64(iv),ciphertext:b64(new Uint8Array(cipher))};
        if(state.authBlocked)throw new Error("เข้าสู่ระบบอีกครั้ง");
        return api("/v1/partner/private-vault",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({revision:state.vaultRevision,envelope:envelope})}).then(function(payload){state.vaultEnvelope=envelope;state.vaultRevision=payload.revision;state.vaultSalt=salt;setFlash("บันทึก Private Vault แล้ว · Partner-only encryption active","success");});
      }).catch(function(error){state.vaultConflict=true;setFlash("ยังไม่บันทึก Vault: "+error.message+" · สำรองข้อมูลที่แก้ไว้ก่อนล็อกและโหลดใหม่","error");throw error;});
    });state.vaultQueue=save;return save;
  }

  function load() { return api("/v1/partner/dashboard").then(function(data){state.stale=false;hydrate(data);}).catch(function(error){if(state.authBlocked)return;state.stale=true;var loading=$("[data-loading]",root);if(loading)loading.textContent=state.data ? "อัปเดตไม่ได้ · ข้อมูลที่เห็นเป็นข้อมูลครั้งก่อน" : error.message;setFlash(error.message,"error");if(state.data){$$('[data-job-action],[data-edit-model],[data-model-link],[data-order-move]',root).forEach(function(b){b.disabled=true;});} }); }

  ${PARTNER_OPERATIONS_JS}
  ${PARTNER_JOB_SALES_JS}
  ${PARTNER_LVMAX_JS}
  ${PARTNER_ANNOUNCEMENTS_JS}

  $$('[data-view]',root).forEach(function(button){button.onclick=function(){showView(button.dataset.view);};});
  $("[data-open-add]",root).onclick=function(){$("[data-add-dialog]",root).showModal();};
  $$('[data-close-dialog]',root).forEach(function(button){button.onclick=function(){button.closest("dialog").close();};});
  $("[data-model-form]",root).onsubmit=submitProfile;
  $("[data-save-sales]",root).onclick=submitSales;
  $("[data-upload-model]",root).onclick=uploadModelFile;
  $("[data-remove-model]",root).onclick=removeModel;
  $("[data-add-form]",root).onsubmit=addModel;
  $("[data-unlock-vault]",root).onclick=unlockVault;
  $("[data-save-vault]",root).onclick=function(){saveVault().catch(function(error){setFlash(error.message,"error");});};
  function refreshTelegram(){if(state.data && !state.authBlocked && !document.hidden)load();}
  window.addEventListener("focus", refreshTelegram);
  document.addEventListener("visibilitychange", refreshTelegram);
  $(".pcr-shell",root).hidden=true;
  setFlash("กำลังโหลดข้อมูล Partner…");
  prepareAnnouncementBoard();
  load();
  loadRosterOrder();
  loadVaultEnvelope().catch(function(){setFlash("Private Vault พร้อมให้ลองเปิดอีกครั้ง ตารางงานยังใช้งานได้","error");});
})();
`;

export const PARTNER_CONTROL_ROOM_CSS = PARTNER_JOB_SALES_CSS + String.raw`
.pcr-mission-extra{margin-block:14px}.pcr-mission-extra summary{cursor:pointer;padding:12px;min-height:44px}.pcr-mission-roster .pcr-models{display:grid;grid-template-columns:minmax(0,1fr)}.pcr-mission-roster .pcr-model{grid-template-columns:64px minmax(0,1fr)}.pcr-mission-roster .pcr-model-image{min-height:64px;height:64px}.pcr-quick-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.pcr-quick-actions button{min-height:44px}
.pcr-finance-card{display:flex;justify-content:space-between;gap:18px;align-items:flex-start;padding:18px;margin:0 0 14px;border:1px solid var(--mmdp-line);border-radius:16px;background:linear-gradient(135deg,rgba(215,175,103,.10),rgba(49,16,21,.16))}.pcr-finance-card small,.pcr-table small{display:block;color:var(--mmdp-muted);margin-top:4px}.pcr-finance-card h3{margin:5px 0}.pcr-finance-state,.pcr-audit-flag{display:inline-flex;align-items:center;padding:5px 8px;border:1px solid var(--mmdp-line);border-radius:999px;color:var(--mmdp-gold-2);font-family:var(--mmdp-font-en);font-size:10px;font-weight:600;letter-spacing:.08em}.pcr-finance-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:0 0 14px}.pcr-finance-metrics article{padding:14px;border:1px solid var(--mmdp-line);border-radius:14px;background:rgba(255,255,255,.025)}.pcr-finance-metrics span{display:block;color:var(--mmdp-muted);font-size:12px}.pcr-finance-metrics strong{display:block;margin-top:5px;color:var(--mmdp-ivory);font-family:var(--mmdp-font-secondary);font-size:18px}.pcr-finance-warning{margin:0 0 14px;padding:14px;border:1px solid rgba(255,142,142,.42);border-radius:14px;background:rgba(105,32,32,.18);color:var(--mmdp-copy)}.pcr-finance-warning b{color:#ffd1d1}.pcr-table td b{display:block}.pcr-table td .pcr-audit-flag{margin-top:6px;color:#ffd1d1}@media(max-width:720px){.pcr-finance-metrics{grid-template-columns:1fr 1fr}.pcr-finance-card{flex-direction:column}.pcr-table{overflow-x:auto}}
.pcr-side small,.pcr-side button,.pcr-status,.pcr-meta span,.pcr-table th,.pcr-telegram small{font-family:var(--mmdp-font-en)}
.pcr-metrics strong{font-family:var(--mmdp-font-secondary)}
.pcr-shell,.pcr-main,.pcr-side,.pcr-section,.pcr-dialog,.pcr-form{font-family:var(--mmdp-font-th)}.pcr-top h2,.pcr-section h3,.pcr-job h3,.pcr-model h3,.pcr-dialog-head h2{font-family:var(--mmdp-font-th);font-weight:600;color:var(--mmdp-ivory);letter-spacing:-.035em}.pcr-top p,.pcr-model-copy p,.pcr-loading{color:var(--mmdp-muted)}
.pcr-job-locked{display:flex;flex-direction:column;gap:4px;padding:12px 14px;border:1px solid rgba(255,230,173,.2);border-radius:14px;background:rgba(230,189,114,.07)}.pcr-job-locked b{color:var(--mmdp-gold-2)}.pcr-job-locked span{color:var(--mmdp-muted);font-size:12px}.pcr-job-change-alert{display:flex;flex-direction:column;gap:4px;margin:12px 0;padding:12px 14px;border:1px solid rgba(255,198,114,.34);border-radius:14px;background:rgba(230,154,72,.10)}.pcr-job-change-alert b{color:var(--mmdp-gold-2)}.pcr-job-change-alert span{color:var(--mmdp-copy);font-size:12px}
.pcr-telegram[data-state=required]{border-color:rgba(255,230,173,.42);background:rgba(230,189,114,.08)}.pcr-telegram small{color:var(--mmdp-gold);font-size:10px;font-weight:600;letter-spacing:.12em}
.pcr-shell{display:grid;grid-template-columns:240px minmax(0,1fr);gap:24px;margin:0 0 48px}.pcr-side{position:sticky;top:92px;align-self:start;border:1px solid var(--mmdp-line);border-radius:26px;padding:18px;background:rgba(8,6,5,.88);backdrop-filter:blur(18px)}.pcr-side button{width:100%;min-height:46px;margin:3px 0;border:0;border-radius:14px;background:transparent;color:var(--mmdp-muted);text-align:left;font-weight:600;padding:0 14px;cursor:pointer}.pcr-side button[aria-current=page]{background:rgba(230,189,114,.14);color:var(--mmdp-ivory)}.pcr-side small{display:block;color:var(--mmdp-gold);font-weight:600;letter-spacing:.14em;text-transform:uppercase;margin:8px 12px 14px}.pcr-main{min-width:0}.pcr-top{display:flex;align-items:flex-end;justify-content:space-between;gap:18px;margin-bottom:18px}.pcr-top h2{margin:0;color:var(--mmdp-ivory);font-size:clamp(30px,5vw,52px);letter-spacing:-.055em}.pcr-top p{margin:8px 0 0}.pcr-top button,.pcr-actions button,.pcr-model button,.pcr-dialog button,.pcr-telegram button{min-height:44px;padding:0 17px;border:1px solid rgba(255,230,173,.42);border-radius:999px;background:linear-gradient(135deg,#f6e2ae 0%,#e7ca86 56%,#d4ae64 100%);color:var(--mmdp-ink);font-weight:700;cursor:pointer}.pcr-flash{position:sticky;top:78px;z-index:30;margin-bottom:14px;padding:13px 16px;border-radius:15px;background:#19140e;border:1px solid var(--mmdp-line);color:var(--mmdp-ivory)}.pcr-flash[data-tone=error]{border-color:#a74755;background:#271014}.pcr-flash[data-tone=success]{border-color:rgba(93,143,112,.58);background:rgba(46,74,57,.22)}.pcr-privacy{display:flex;gap:14px;align-items:flex-start;margin:0 0 18px;padding:16px 18px;border:1px solid var(--mmdp-line);border-radius:20px;background:rgba(215,175,103,.055)}.pcr-privacy b{display:block;color:var(--mmdp-gold-2)}.pcr-privacy p{margin:4px 0 0!important}.pcr-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:18px}.pcr-metrics article{padding:18px;border:1px solid var(--mmdp-line);border-radius:20px;background:rgba(255,255,255,.045)}.pcr-metrics span{display:block;color:var(--mmdp-muted);font-size:12px}.pcr-metrics strong{display:block;margin-top:8px;color:var(--mmdp-ivory);font-size:22px}.pcr-telegram{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:18px;padding:17px;border:1px solid var(--mmdp-line);border-radius:20px;background:rgba(255,255,255,.04)}.pcr-telegram div{display:flex;flex-direction:column;gap:4px}.pcr-telegram span{color:var(--mmdp-muted)}.pcr-telegram i{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:rgba(93,143,112,.24);border:1px solid rgba(93,143,112,.46);color:#cfe1d5}.pcr-section{border:1px solid rgba(255,255,255,.08);border-radius:26px;padding:22px;background:rgba(255,255,255,.035)}.pcr-section-head{display:flex;justify-content:space-between;align-items:center;gap:14px;margin-bottom:16px}.pcr-section h3{margin:0;color:var(--mmdp-ivory)}.pcr-jobs,.pcr-models{display:grid;gap:13px}.pcr-job,.pcr-model{border:1px solid rgba(255,255,255,.09);border-radius:22px;padding:18px;background:rgba(0,0,0,.2)}.pcr-job-main,.pcr-model-title{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.pcr-job h3,.pcr-model h3{margin:6px 0 0;color:var(--mmdp-ivory)}.pcr-job dl{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:16px 0}.pcr-job dl div{padding:12px;border-radius:14px;background:rgba(255,255,255,.04)}.pcr-job dt{color:var(--mmdp-muted);font-size:11px}.pcr-job dd{margin:5px 0 0;color:var(--mmdp-ivory)}.pcr-status,.pcr-meta span{display:inline-flex;padding:5px 9px;border:1px solid var(--mmdp-line);border-radius:999px;color:var(--mmdp-gold-2);font-size:11px;font-weight:600}.pcr-actions{display:flex;gap:8px;flex-wrap:wrap}.pcr-actions .ghost{background:rgba(255,255,255,.025);border-color:var(--mmdp-line);color:var(--mmdp-gold-2)}.pcr-actions .danger{background:rgba(160,45,60,.16);border-color:rgba(220,85,104,.38);color:#ffc8d0}.pcr-private-field{display:block;margin-top:14px}.pcr-private-field span{display:block;margin-bottom:7px;color:var(--mmdp-gold-2);font-size:12px}.pcr-private-field textarea,.pcr-dialog input,.pcr-dialog textarea,.pcr-dialog select,.pcr-vault input,.pcr-vault textarea{width:100%;border:1px solid rgba(255,255,255,.12);border-radius:13px;background:#090705;color:var(--mmdp-ivory);padding:12px}.pcr-model{display:grid;grid-template-columns:112px minmax(0,1fr);gap:17px}.pcr-model-image{aspect-ratio:4/5;border-radius:16px;overflow:hidden;background:linear-gradient(145deg,#332414,#0d0905);display:grid;place-items:center;color:var(--mmdp-gold);font-size:36px}.pcr-model-image img{width:100%;height:100%;object-fit:cover}.pcr-model-copy p{color:var(--mmdp-muted)}.pcr-meta{display:flex;gap:7px;flex-wrap:wrap;margin:12px 0}.pcr-switch{padding:6px 9px;border-radius:999px;background:#3c171b;color:#ffcbd1;font-size:11px;font-weight:700}.pcr-switch.is-on{background:rgba(93,143,112,.20);border:1px solid rgba(93,143,112,.38);color:#d7e6dc}.pcr-table{overflow:auto}.pcr-table table{width:100%;border-collapse:collapse;min-width:680px}.pcr-table th,.pcr-table td{padding:13px;border-bottom:1px solid rgba(255,255,255,.08);text-align:left}.pcr-table th{color:var(--mmdp-gold);font-size:11px;text-transform:uppercase}.pcr-empty{padding:34px;text-align:center;color:var(--mmdp-muted)}.pcr-dialog{width:min(760px,calc(100% - 24px));max-height:92vh;border:1px solid var(--mmdp-line);border-radius:25px;background:#0d0a07;color:var(--mmdp-ivory);padding:0;box-shadow:0 40px 120px #000}.pcr-dialog::backdrop{background:rgba(0,0,0,.76);backdrop-filter:blur(8px)}.pcr-dialog-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;padding:18px 22px;background:#0d0a07;border-bottom:1px solid rgba(255,255,255,.08)}.pcr-dialog-head h2{margin:0}.pcr-dialog-head button{width:38px;height:38px;padding:0;background:transparent;color:var(--mmdp-ivory)}.pcr-form{padding:22px}.pcr-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px}.pcr-form label{display:block}.pcr-form label>span{display:block;margin-bottom:7px;color:var(--mmdp-muted);font-size:12px}.pcr-form .wide{grid-column:1/-1}.pcr-form textarea{min-height:90px;resize:vertical}.pcr-form fieldset{grid-column:1/-1;border:1px solid rgba(255,255,255,.09);border-radius:17px;padding:15px}.pcr-form legend{color:var(--mmdp-gold);padding:0 6px}.pcr-checks{display:flex;flex-wrap:wrap;gap:10px}.pcr-checks label{display:flex;align-items:center;gap:7px}.pcr-form-actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:18px}.pcr-form-actions .ghost{background:rgba(255,255,255,.025);border-color:var(--mmdp-line);color:var(--mmdp-gold-2)}.pcr-form-actions .danger{margin-left:auto;background:#40151c;color:#ffd3d8}.pcr-consent{display:flex!important;align-items:flex-start;gap:9px;padding:14px;border:1px solid var(--mmdp-line);border-radius:15px;background:rgba(215,175,103,.055)}.pcr-consent input{width:auto;margin-top:4px}.pcr-vault{max-width:720px}.pcr-vault-card{padding:20px;border:1px solid var(--mmdp-line);border-radius:20px;background:linear-gradient(145deg,rgba(215,175,103,.07),rgba(49,16,21,.10))}.pcr-vault-card h3{color:var(--mmdp-gold-2)}.pcr-vault-actions{display:flex;gap:8px;margin-top:10px}.pcr-vault-open textarea{min-height:220px}.pcr-vault code{color:var(--mmdp-gold-2)}.pcr-nav-mobile{display:none}.pcr-loading{padding:20px;color:var(--mmdp-muted)}.pcr-model-link{display:grid;gap:9px;margin-top:14px;padding:14px;border:1px dashed var(--mmdp-line);border-radius:16px;background:rgba(215,175,103,.04)}.pcr-model-link label span{display:block;margin-bottom:6px;color:var(--mmdp-gold-2);font-size:12px}.pcr-model-link input{width:100%;border:1px solid rgba(255,255,255,.12);border-radius:13px;background:#090705;color:var(--mmdp-ivory);padding:12px}.pcr-model-link button{min-height:44px;padding:0 17px;border:1px solid var(--mmdp-line);border-radius:999px;background:rgba(255,255,255,.025);color:var(--mmdp-gold-2);font-weight:700;cursor:pointer}.pcr-model-link small{color:var(--mmdp-muted)}.pcr-model-link output{display:block;overflow-wrap:anywhere;font-size:12px;color:var(--mmdp-ivory)}
@media(max-width:860px){.pcr-shell{display:block}.pcr-side{position:sticky;top:0;z-index:25;display:flex;gap:5px;overflow:auto;margin:0 -16px 16px;border-radius:0;padding:9px 16px}.pcr-side small{display:none}.pcr-side button{width:auto;white-space:nowrap;padding:0 12px}.pcr-top{align-items:flex-start;flex-direction:column}.pcr-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.pcr-job dl{grid-template-columns:1fr}.pcr-model{grid-template-columns:84px minmax(0,1fr)}.pcr-model-image{border-radius:13px}.pcr-form-grid{grid-template-columns:1fr}.pcr-form .wide,.pcr-form fieldset{grid-column:auto}.pcr-form-actions .danger{margin-left:0}}
@media(max-width:520px){.pcr-metrics{grid-template-columns:1fr 1fr}.pcr-metrics article{padding:14px}.pcr-metrics strong{font-size:18px}.pcr-section{padding:14px;border-radius:20px}.pcr-job,.pcr-model{padding:14px}.pcr-model{grid-template-columns:66px minmax(0,1fr)}.pcr-model-copy>p{font-size:13px}.pcr-dialog{width:100%;max-height:100vh;height:100vh;border-radius:0}.pcr-form{padding:16px}}
${PARTNER_OPERATIONS_CSS}
${PARTNER_LVMAX_CSS}
${PARTNER_ANNOUNCEMENTS_CSS}
`;
