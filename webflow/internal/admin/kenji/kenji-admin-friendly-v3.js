(function () {
  "use strict";

  var root = document.getElementById("mmdKenjiAdminV1");
  if (!root || root.dataset.singleOwnerV4 === "1") return;
  root.dataset.singleOwnerV4 = "1";
  // deploy-kenji-admin-assets concatenates this before the legacy review overlay.
  // Marking the old overlay complete keeps multi-admin Review Queue UI out of the normal owner flow.
  root.dataset.uxFriendly = "2";

  var API = "/v1/admin/kenji/knowledge";
  var MODEL_API = "/v1/admin/kenji/models";
  var ALL_AUDIENCES = ["Guest", "Standard", "Premium", "Red Card", "VIP", "SVIP", "Black Card", "Inactive / Expired"];
  var MEMBER_AUDIENCES = ["Standard", "Premium", "Red Card", "VIP", "SVIP", "Black Card"];
  var PRIVATE_AUDIENCES = ["VIP", "SVIP", "Black Card"];
  var state = { cards: [], teachMode: "answer", pendingKnowledge: null, pendingKnowledgeMeta: null, pendingModel: null, pendingModelIdentity: null, busy: false, previewTimer: null, previewSeq: 0, historyTurns: [], historyMemory: null };

  var style = document.createElement("style");
  style.textContent = [
    "#mmdKenjiAdminV1 .kso-nav{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 0 14px;border-bottom:1px solid var(--line);background:var(--bg);position:sticky;top:0;z-index:20}",
    "#mmdKenjiAdminV1 .kso-nav button{min-height:44px;padding:10px 14px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font:inherit;font-size:16px;cursor:pointer;white-space:normal}#mmdKenjiAdminV1 .kso-nav button.is-primary{background:var(--primary);color:var(--ink);border-color:var(--line-strong);font-weight:700}",
    ".ka__nav{display:none!important}.ka__nav.kso-show-advanced{display:flex!important}.ka__headActions{display:none!important}",
    "[data-panel=knowledge] .ka__workflow,[data-panel=knowledge] .ka__actions,.kux-review-board{display:none!important}",
    "#mmdKenjiAdminV1 .kso-nav:not(.kso-show-more) :is([data-kso-board],[data-kso-ai20],[data-model-line-link-entry],[data-kso-history-open]){display:none!important}#mmdKenjiAdminV1 .kso-nav [data-kso-advanced]{order:4}#mmdKenjiAdminV1 .kso-nav :is([data-kso-board],[data-kso-ai20],[data-model-line-link-entry],[data-kso-history-open]){order:5}",
    "#mmdKenjiAdminV1 .kso-advanced-note{display:none;margin:0 0 12px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--panel-soft);color:var(--muted);font-size:14px;line-height:1.6}#mmdKenjiAdminV1 .kso-advanced-note.is-on{display:block}",
    "#mmdKenjiAdminV1 .kso-home{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(280px,.75fr);gap:16px;margin:0 0 18px;align-items:start}#mmdKenjiAdminV1 .kso-side{display:grid;gap:12px;min-width:0}",
    "#mmdKenjiAdminV1 .kso-card{min-width:0;border:1px solid var(--line);border-radius:16px;background:var(--panel);box-shadow:0 4px 18px rgb(39 43 48 / .04);padding:20px}#mmdKenjiAdminV1 .kso-card h3{margin:0;color:var(--ink);font-size:22px;line-height:1.4}#mmdKenjiAdminV1 .kso-card p{margin:8px 0 0;color:var(--muted);font-size:16px;line-height:1.65}#mmdKenjiAdminV1 .kso-kicker{display:block;margin-bottom:6px;color:var(--gold);font-size:14px;font-weight:700;letter-spacing:.02em}",
    "#mmdKenjiAdminV1 .kso-mode{display:flex;gap:7px;flex-wrap:wrap;margin:16px 0 4px}#mmdKenjiAdminV1 .kso-mode button{min-height:44px;padding:9px 12px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font:inherit;font-size:14px;cursor:pointer}#mmdKenjiAdminV1 .kso-mode button.is-on{background:var(--primary);border-color:var(--line-strong);font-weight:700}",
    "#mmdKenjiAdminV1 .kso-field{display:block;margin-top:14px;color:var(--ink);font-size:16px;font-weight:700}#mmdKenjiAdminV1 .kso-field small{display:block;margin:4px 0 6px;color:var(--muted);font-size:14px;font-weight:400;line-height:1.6}#mmdKenjiAdminV1 .kso-field input,#mmdKenjiAdminV1 .kso-field textarea,#mmdKenjiAdminV1 .kso-field select{width:100%;border:1px solid var(--input-line);border-radius:10px;background:var(--panel);color:var(--ink);padding:11px 12px;font:inherit;font-size:16px;font-weight:400}#mmdKenjiAdminV1 .kso-field textarea{min-height:132px;resize:vertical;line-height:1.65}",
    "#mmdKenjiAdminV1 .kso-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:16px}#mmdKenjiAdminV1 .kso-actions button{min-height:44px;padding:10px 14px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font:inherit;font-size:16px;cursor:pointer}#mmdKenjiAdminV1 .kso-actions button.is-primary{background:var(--primary);color:var(--ink);border-color:var(--line-strong);font-weight:700}#mmdKenjiAdminV1 .kso-actions button:disabled{background:var(--panel-soft);color:var(--muted);cursor:not-allowed}",
    "#mmdKenjiAdminV1 .kso-safe{margin-top:12px;padding:11px 12px;border-radius:10px;background:var(--panel-soft);border:1px solid var(--line);color:var(--muted);font-size:14px;line-height:1.6}#mmdKenjiAdminV1 .kso-safe b{color:var(--ink)}#mmdKenjiAdminV1 .kso-status{margin-top:10px;min-height:20px;color:var(--gold);font-size:14px;line-height:1.6}#mmdKenjiAdminV1 .kso-status.is-bad{color:var(--red)}",
    "#mmdKenjiAdminV1 .kso-mini-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:13px}#mmdKenjiAdminV1 .kso-mini{min-width:0;padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--panel-soft)}#mmdKenjiAdminV1 .kso-mini span{display:block;color:var(--muted);font-size:14px}#mmdKenjiAdminV1 .kso-mini strong{display:block;margin-top:4px;color:var(--ink);font-size:28px}#mmdKenjiAdminV1 .kso-mini small{display:block;margin-top:3px;color:var(--muted);font-size:14px}",
    "#mmdKenjiAdminV1 .kso-search-results{display:grid;gap:8px;margin-top:10px}#mmdKenjiAdminV1 .kso-result{padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--panel)}#mmdKenjiAdminV1 .kso-result b{display:block;color:var(--ink);font-size:16px}#mmdKenjiAdminV1 .kso-result span{display:block;margin-top:4px;color:var(--muted);font-size:14px}#mmdKenjiAdminV1 .kso-result p{margin:8px 0 0;color:var(--ink);font-size:16px;line-height:1.65}#mmdKenjiAdminV1 .kso-result button{margin-top:8px;font:inherit;font-size:14px;cursor:pointer}",
    "#mmdKenjiAdminV1 .kso-optional{margin-top:14px;border-top:1px solid var(--line);padding-top:12px}#mmdKenjiAdminV1 .kso-optional>summary,#mmdKenjiAdminV1 .kso-history>summary{min-height:44px;display:flex;align-items:center;gap:8px;color:var(--ink);font-size:16px;font-weight:700;cursor:pointer}#mmdKenjiAdminV1 .kso-optional>summary:after,#mmdKenjiAdminV1 .kso-history>summary:after{content:\"+\";margin-left:auto;color:var(--gold)}#mmdKenjiAdminV1 .kso-optional[open]>summary:after,#mmdKenjiAdminV1 .kso-history[open]>summary:after{content:\"−\"}#mmdKenjiAdminV1 .kso-history>summary::-webkit-details-marker,#mmdKenjiAdminV1 .kso-optional>summary::-webkit-details-marker{display:none}",
    ".kso-correction-fields[hidden]{display:none!important}#mmdKenjiAdminV1 .kso-history-results{display:grid;gap:8px;margin-top:10px;max-height:420px;overflow:auto}#mmdKenjiAdminV1 .kso-history-turn{padding:12px;border:1px solid var(--line);border-radius:11px;background:var(--panel)}#mmdKenjiAdminV1 .kso-history-turn span{display:block;color:var(--muted);font-size:14px}#mmdKenjiAdminV1 .kso-history-turn p{margin:6px 0 0;color:var(--ink);font-size:16px;line-height:1.65;white-space:pre-wrap}#mmdKenjiAdminV1 .kso-history-turn button{margin-top:8px;font:inherit;font-size:14px;cursor:pointer}#mmdKenjiAdminV1 .kso-history-memory{margin-top:10px;padding:10px 12px;border-radius:10px;background:var(--panel-soft);border:1px solid var(--line);color:var(--muted);font-size:14px;line-height:1.6}",
    "#mmdKenjiAdminV1 .kso-summary{margin-top:18px;border:1px solid var(--line-strong);border-radius:14px;background:var(--panel);padding:16px}.kso-summary[hidden]{display:none!important}#mmdKenjiAdminV1 .kso-summary-head{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap}#mmdKenjiAdminV1 .kso-summary-head h3{font-size:22px}#mmdKenjiAdminV1 .kso-badge{display:inline-flex;padding:5px 9px;border:1px solid var(--line-strong);border-radius:999px;background:var(--primary-soft);color:var(--gold);font-size:14px;white-space:nowrap}",
    "#mmdKenjiAdminV1 .kso-summary-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px}#mmdKenjiAdminV1 .kso-box{min-width:0;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--panel-soft)}#mmdKenjiAdminV1 .kso-box span{display:block;color:var(--muted);font-size:14px}#mmdKenjiAdminV1 .kso-box p{margin:5px 0 0;color:var(--ink);font-size:16px;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere}#mmdKenjiAdminV1 .kso-box.is-wide{grid-column:1/-1}",
    "#mmdKenjiAdminV1 .kso-checks{display:grid;gap:8px;margin-top:12px}#mmdKenjiAdminV1 .kso-check{display:flex;gap:9px;align-items:flex-start;padding:10px 12px;border-radius:10px;background:var(--panel-soft);border:1px solid var(--line);color:var(--ink);font-size:14px;line-height:1.6}#mmdKenjiAdminV1 .kso-check i{font-style:normal;color:var(--ok)}#mmdKenjiAdminV1 .kso-check.is-warn i{color:var(--warn)}#mmdKenjiAdminV1 .kso-check.is-bad i{color:var(--red)}",
    "#mmdKenjiAdminV1 .kso-confirm{display:grid;gap:10px;margin-top:14px;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--primary-soft)}#mmdKenjiAdminV1 .kso-confirm label{display:flex;gap:10px;align-items:flex-start;margin:0;color:var(--ink);font-size:16px;line-height:1.6}#mmdKenjiAdminV1 .kso-confirm input{flex:0 0 20px;width:20px;height:20px;margin-top:3px;padding:0;accent-color:var(--gold)}#mmdKenjiAdminV1 .kso-live{margin-top:12px;padding:12px;border-radius:10px;border:1px solid var(--ok);background:var(--panel);color:var(--ok);font-size:14px;line-height:1.6}#mmdKenjiAdminV1 .kso-model-summary{margin-top:14px}",
    "@media(max-width:820px){#mmdKenjiAdminV1 .kso-nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:8px 0 12px;position:static}#mmdKenjiAdminV1 .kso-nav button{width:100%;padding:10px 8px;min-width:0}#mmdKenjiAdminV1 .kso-nav [data-kso-advanced]{order:0}#mmdKenjiAdminV1 .kso-home{grid-template-columns:1fr}#mmdKenjiAdminV1 .kso-card{padding:16px;border-radius:14px}#mmdKenjiAdminV1 .kso-summary-grid{grid-template-columns:1fr}#mmdKenjiAdminV1 .kso-box.is-wide{grid-column:auto}#mmdKenjiAdminV1 .kso-actions{align-items:stretch}#mmdKenjiAdminV1 .kso-actions button{flex:1 1 auto}}"
  ].join("");
  document.head.appendChild(style);

  relabelHeader();
  mountNavigation();
  mountHome();
  bind();
  loadKnowledge();
  softenExistingUi();

  function relabelHeader() {
    var header = root.querySelector(".ka__header");
    if (!header) return;
    var eyebrow = header.querySelector("div > span");
    var title = header.querySelector("h1");
    if (eyebrow && eyebrow.textContent !== "KENJI ADMIN") eyebrow.textContent = "KENJI ADMIN";
    if (title && title.textContent !== "สอนและตรวจคำตอบ") title.textContent = "สอนและตรวจคำตอบ";
  }

  function mountNavigation() {
    var nav = root.querySelector(".ka__nav");
    if (!nav || root.querySelector(".kso-nav")) return;
    nav.id = "kenjiAdminMore";
    nav.insertAdjacentHTML("beforebegin",
      '<nav class="kso-nav" aria-label="งานหลักของ Kenji">'
      + '<button class="is-primary" type="button" data-kso-home aria-current="page">สอนคำตอบ</button>'
      + '<button type="button" data-tab="qa">ทดสอบ LINE OA</button>'
      + '<button type="button" data-tab="knowledge">คำตอบที่บันทึก</button>'
      + '<button class="is-advanced" type="button" data-kso-advanced aria-expanded="false" aria-controls="kenjiAdminMore">เพิ่มเติม</button>'
      + '<button type="button" data-tab="overview" data-kso-history-open>ย้อนบทสนทนา</button>'
      + '<button type="button" data-kso-ai20>Kenji AI</button>'
      + '</nav><div class="kso-advanced-note">ข้อมูล Model · ประวัติลูกค้า · งานที่ต้องดู · รายละเอียดระบบ</div>'
    );
    Array.prototype.forEach.call(nav.querySelectorAll("button[data-tab]"), function (button) {
      var label = { overview: "สอนคำตอบ", models: "ข้อมูล Model", knowledge: "คำตอบที่บันทึก", access: "สิทธิ์การเข้าถึง", routing: "เส้นทางคำตอบ", qa: "ทดสอบ LINE OA", versions: "ประวัติการเปลี่ยนแปลง" }[button.dataset.tab];
      if (label && button.textContent !== label) button.textContent = label;
    });
  }

  function mountHome() {
    var panel = root.querySelector('[data-panel="overview"]');
    if (!panel || panel.querySelector("#ksoHome")) return;
    var title = panel.querySelector(".ka__title");
    if (title) {
      var eyebrow = title.querySelector("span"), heading = title.querySelector("h2"), copy = title.querySelector("p");
      if (eyebrow) eyebrow.textContent = "คำตอบของ Kenji";
      if (heading) heading.textContent = "สอนคำตอบ แล้วตรวจสรุปก่อนใช้จริง";
      if (copy) copy.textContent = "เริ่มจากคำถามและคำตอบที่ต้องการ หรือเลือกทดสอบ LINE OA เพื่อตรวจคำสั่งสมาชิกและปุ่ม";
    }
    var oldMetrics = panel.querySelector("#kaMetrics"), oldQuick = panel.querySelector(".ka__quick"), oldActivity = panel.querySelector("#kaActivity");
    if (oldMetrics) oldMetrics.style.display = "none";
    if (oldQuick) oldQuick.style.display = "none";
    if (oldActivity && oldActivity.parentElement) oldActivity.parentElement.style.display = "none";

    var home = document.createElement("section");
    home.className = "kso-home";
    home.id = "ksoHome";
    home.innerHTML =
      '<article class="kso-card" id="ksoTeach"><h3>อยากให้ Kenji ตอบอย่างไร?</h3><p>บันทึกเป็นฉบับร่าง แล้วตรวจสรุปก่อนกดใช้จริง</p>'
      + '<div class="kso-mode" aria-label="ประเภทคำแนะนำ"><button class="is-on" type="button" data-kso-mode="answer">สอนคำตอบ</button><button type="button" data-kso-mode="correction">แก้คำตอบ</button><button type="button" data-kso-mode="guard">ข้อห้าม</button><button type="button" data-kso-mode="route">แนะนำทางไปต่อ</button></div>'
      + '<label class="kso-field">เรื่องที่ต้องการสอน<select id="ksoCategory"><option value="general">ทั่วไป</option><option value="membership">สมาชิก</option><option value="booking">จองงาน</option><option value="payment">ชำระเงิน</option><option value="model">Model</option><option value="promotion">โปรโมชั่น</option><option value="admin_policy">นโยบาย / ข้อห้าม</option></select></label>'
      + '<label class="kso-field">ลูกค้าถามว่าอะไร?<input id="ksoQuestion" placeholder="เช่น ต่อสมาชิกยังไง"></label>'
      + '<div class="kso-correction-fields" id="ksoCorrectionFields" hidden><label class="kso-field">คำตอบเดิมที่ต้องแก้<small>ระบบเก็บไว้เป็นตัวอย่างที่ไม่ควรตอบ</small><textarea id="ksoPreviousAnswer" placeholder="ใส่คำตอบเดิม ถ้ามี"></textarea></label><label class="kso-field">ทำไมถึงต้องแก้?<input id="ksoCorrectionReason" placeholder="เช่น ข้อมูลผิด / ยาวไป / ลิงก์ผิด"></label></div>'
      + '<label class="kso-field"><span id="ksoTeachLabel">อยากให้ Kenji ตอบว่า...</span><small id="ksoTeachHint">ใส่คำตอบที่ต้องการให้ลูกค้าเห็น</small><textarea id="ksoTeachText" placeholder="พิมพ์คำตอบตรงนี้..."></textarea></label>'
      + '<label class="kso-field">ใช้กับใคร?<select id="ksoAudience"><option value="all">ทุกคน</option><option value="members">สมาชิกที่ยังใช้งานอยู่</option><option value="private">VIP / SVIP / Black Card</option><option value="internal">ใช้ภายใน</option></select></label>'
      + '<details class="kso-optional"><summary>ข้อความจากโฆษณาหรือ Rich Menu</summary><label class="kso-field">ข้อความที่ส่งเข้า LINE<small>ใส่เฉพาะเมื่อเชื่อมกับโฆษณาหรือเมนู เช่น JASPAL</small><input id="ksoEntryTrigger" maxlength="48" autocomplete="off" placeholder="เว้นว่างได้"></label></details>'
      + '<div class="kso-actions"><button class="is-primary" type="button" data-kso-save>บันทึกแล้วดูสรุป</button><button type="button" data-kso-clear>ล้างแบบฟอร์ม</button></div>'
      + '<div class="kso-status" id="ksoTeachStatus" role="status"></div><section class="kso-summary" id="ksoKnowledgeSummary" hidden></section></article>'
      + '<aside class="kso-side"><article class="kso-card" id="ksoPreview"><h3>ค้นคำตอบเดิม</h3><p>ค้นเฉพาะความรู้ที่ใช้อยู่ เพื่อดูก่อนสอนซ้ำ</p><label class="kso-field">คำถามหรือคำค้น<input id="ksoPreviewInput" placeholder="เช่น ส่งสลิปตรงไหน"></label><div class="kso-search-results" id="ksoPreviewResults"><div class="ka__empty">พิมพ์เพื่อค้นคำตอบที่บันทึกไว้</div></div></article>'
      + '<article class="kso-card"><h3>สถานะคำตอบ</h3><div class="kso-mini-grid"><div class="kso-mini"><span>ฉบับร่าง</span><strong id="ksoDraftCount">—</strong><small>ยังไม่ใช้จริง</small></div><div class="kso-mini"><span>ใช้อยู่</span><strong id="ksoLiveCount">—</strong><small>เผยแพร่แล้ว</small></div></div></article>'
      + '<details class="kso-card kso-history" id="ksoHistory"><summary>ย้อนบทสนทนา</summary><p>ค้นลูกค้า แล้วเลือกข้อความมาปรับคำตอบของ Kenji</p><label class="kso-field">ลูกค้าคนไหน?<input id="ksoHistoryIdentity" placeholder="ชื่อที่เปอร์บันทึก / Client ID / LINE ID"></label><label class="kso-field">ค้นในบทสนทนา<small>เว้นว่างเพื่อดูช่วงล่าสุด</small><input id="ksoHistoryQuery" placeholder="เช่น เรทเดิม / วันศุกร์"></label><div class="kso-actions"><button type="button" data-kso-history-load>ดูบทสนทนา</button></div><div class="kso-status" id="ksoHistoryStatus" role="status"></div><div class="kso-history-memory" id="ksoHistoryMemory">ยังไม่ได้เลือกลูกค้า</div><div class="kso-history-results" id="ksoHistoryResults"></div></details></aside>';
    if (title) title.insertAdjacentElement("afterend", home); else panel.prepend(home);
  }

  function bind() {
    root.addEventListener("click", function (event) {
      var mode = event.target.closest("[data-kso-mode]");
      if (mode) { event.preventDefault(); return setTeachMode(mode.dataset.ksoMode); }
      if (event.target.closest("[data-kso-save]")) { event.preventDefault(); return saveKnowledgeDraft(); }
      if (event.target.closest("[data-kso-clear]")) { event.preventDefault(); return clearTeach(); }
      if (event.target.closest("[data-kso-publish-knowledge]")) { event.preventDefault(); return publishPendingKnowledge(); }
      if (event.target.closest("[data-kso-edit]")) { event.preventDefault(); return scrollToId("ksoTeachText"); }
      if (event.target.closest("[data-kso-history-open]")) {
        event.preventDefault(); showTab("overview");
        var historyPanel = root.querySelector("#ksoHistory"); if (historyPanel) historyPanel.open = true;
        return scrollToId("ksoHistory");
      }
      if (event.target.closest("[data-kso-home]")) { event.preventDefault(); showTab("overview"); return scrollToId("ksoTeach"); }
      var scroll = event.target.closest("[data-kso-scroll]");
      if (scroll) { event.preventDefault(); showTab("overview"); return scrollToId(scroll.dataset.ksoScroll === "preview" ? "ksoPreview" : "ksoTeach"); }
      var advanced = event.target.closest("[data-kso-advanced]");
      if (advanced) { event.preventDefault(); return toggleAdvanced(); }
      var open = event.target.closest("[data-kso-open-knowledge]");
      if (open) { event.preventDefault(); return openKnowledge(open.dataset.ksoOpenKnowledge); }
      if (event.target.closest("[data-kso-history-load]")) { event.preventDefault(); return loadCustomerHistory(); }
      var useHistory = event.target.closest("[data-kso-history-use]");
      if (useHistory) { event.preventDefault(); return useHistoryTurn(Number(useHistory.dataset.ksoHistoryUse)); }
      var modelPublish = event.target.closest("[data-kso-publish-model]");
      if (modelPublish) { event.preventDefault(); return publishPendingModel(modelPublish.dataset.ksoPublishModel); }
      var selectedTab = event.target.closest("[data-tab]");
      if (selectedTab) setActiveNavigation(selectedTab.dataset.tab);
      if (event.target.closest("[data-model-id]") || selectedTab) setTimeout(softenExistingUi, 20);
    });

    // Stop the legacy Model Save Draft -> Review click and replace it with Save -> Summary.
    root.addEventListener("click", function (event) {
      var save = event.target.closest('[data-model-action="save-draft"]');
      if (!save) return;
      event.preventDefault();
      event.stopPropagation();
      saveModelForSummary();
    }, true);

    var preview = root.querySelector("#ksoPreviewInput");
    if (preview) preview.addEventListener("input", function () {
      clearTimeout(state.previewTimer);
      state.previewTimer = setTimeout(function () { renderPreview(preview.value); }, 130);
    });
  }

  function setTeachMode(mode) {
    state.teachMode = ["answer", "correction", "guard", "route"].includes(mode) ? mode : "answer";
    root.querySelectorAll("[data-kso-mode]").forEach(function (button) { button.classList.toggle("is-on", button.dataset.ksoMode === state.teachMode); });
    var label = root.querySelector("#ksoTeachLabel"), hint = root.querySelector("#ksoTeachHint"), input = root.querySelector("#ksoTeachText"), correction = root.querySelector("#ksoCorrectionFields");
    if (correction) correction.hidden = state.teachMode !== "correction";
    if (state.teachMode === "correction") {
      if (label) label.textContent = "คำตอบที่เปอร์อยากให้ใช้ต่อไป";
      if (hint) hint.textContent = "ใส่คำตอบใหม่ที่ต้องการให้ใช้แทนคำตอบเดิม";
      if (input) input.placeholder = "ตอบแบบนี้...";
    } else if (state.teachMode === "guard") {
      if (label) label.textContent = "อะไรที่ Kenji ห้ามพูด / ห้ามทำ?";
      if (hint) hint.textContent = "เช่น ห้ามแจ้งว่าชำระสำเร็จ ก่อนระบบตรวจเงินยืนยัน";
      if (input) input.placeholder = "ห้าม...";
    } else if (state.teachMode === "route") {
      if (label) label.textContent = "อยากให้ Kenji แนะนำทางไปต่อว่า...";
      if (hint) hint.textContent = "ใส่คำแนะนำและลิงก์ที่ควรพาลูกค้าไป";
      if (input) input.placeholder = "ให้พาไป...";
    } else {
      if (label) label.textContent = "อยากให้ Kenji ตอบว่า...";
      if (hint) hint.textContent = "พิมพ์คำตอบที่อยากให้ Kenji ใช้";
      if (input) input.placeholder = "พิมพ์ตรงนี้ได้เลย...";
    }
  }

  function saveKnowledgeDraft() {
    if (state.busy) return;
    var textValue = value("ksoTeachText"), question = value("ksoQuestion"), category = value("ksoCategory") || "general", entryTrigger = normalizeEntryTrigger(value("ksoEntryTrigger"));
    var previousAnswer = value("ksoPreviousAnswer"), correctionReason = value("ksoCorrectionReason");
    if (!textValue) return setStatus("ksoTeachStatus", "ยังไม่ได้พิมพ์สิ่งที่อยากสอน Kenji", true);
    if (state.teachMode === "correction" && !question) return setStatus("ksoTeachStatus", "Correction ต้องมีตัวอย่างคำถามหรือข้อความลูกค้าก่อนครับ", true);
    if (entryTrigger && !isValidEntryTrigger(entryTrigger)) return setStatus("ksoTeachStatus", "Trigger จาก Ad / Rich Menu ใช้ข้อความสั้น 2–48 ตัวอักษร และไม่ใส่ลิงก์ครับ", true);
    var sensitive = isSensitiveKnowledge(category, state.teachMode), audience = audienceValues(value("ksoAudience")), title = state.teachMode === "correction" ? "Per Correction · " + question.slice(0, 80) : (question || (entryTrigger ? "Ad Entry · " + entryTrigger : titleForMode(state.teachMode, category)));
    var answer = state.teachMode === "guard" ? safeGuardAnswer(category) : textValue;
    var instruction = state.teachMode === "guard" ? textValue : (state.teachMode === "route" ? "Follow this routing guidance when the customer intent matches: " + textValue : "");
    if (state.teachMode === "correction") {
      instruction = "OWNER CORRECTION. Treat the previous answer as a negative example only. Prefer the corrected Per answer when the same intent/context matches. Do not generalize this correction into payment, membership, booking, availability, access, price, identity or other protected truth unless the current owning backend supplies that truth."
        + (correctionReason ? "\nReason from Per: " + correctionReason : "")
        + (previousAnswer ? "\nPrevious negative example: " + previousAnswer : "");
    }
    if (entryTrigger) instruction = (instruction ? instruction + "\n" : "") + "Campaign entry trigger: " + entryTrigger + ". Use only as conversation-entry context. Never widen entitlement, Model visibility, payment truth, or booking authority.";
    var payloadJson = { single_owner: { mode: state.teachMode, sample_question: question || title, entry_trigger: entryTrigger || null, entry_source: entryTrigger ? "line_ad_or_rich_menu" : null, operator: "Per", workflow: "teach_summary_publish" } };
    if (state.teachMode === "correction") payloadJson.per_correction = {
      customer_example: question,
      previous_answer: previousAnswer || null,
      corrected_answer: textValue,
      correction_reason: correctionReason || null,
      learning_rule: "prefer_current_owner_correction_when_context_matches",
      protected_truth_override: false
    };
    var payload = {
      title: title, category: category, language: "th", customer_answer: answer, internal_instruction: instruction,
      allowed_channels: ["LINE_OFC", "Webflow", "SIGIL Board", "Admin Console"], allowed_audience: audience,
      response_mode: sensitive || state.teachMode === "guard" ? "handoff_required" : "auto_reply_allowed",
      risk_level: sensitive ? "critical" : "medium", source_path: "/internal/admin/kenji", source_ref: "single-owner-friendly-v5" + (state.teachMode === "correction" ? ":per-correction" : (entryTrigger ? ":ad-entry" : "")), owner: "Boss Per",
      review_note: "Single-owner draft. Pre-publish summary and Worker checks required before Production use.",
      payload_json: payloadJson
    };
    state.busy = true; disable("[data-kso-save]", true); setStatus("ksoTeachStatus", "กำลังเก็บไว้ก่อน…");
    request(API + "/draft", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: JSON.stringify(payload) })
      .then(function (data) {
        state.pendingKnowledge = data.card || payload;
        state.pendingKnowledgeMeta = { question: question || title, mode: state.teachMode, sensitive: sensitive, audience: audience, entryTrigger: entryTrigger, previousAnswer: previousAnswer, correctionReason: correctionReason };
        renderKnowledgeSummary(state.pendingKnowledge, payload);
        scrollToId("ksoKnowledgeSummary");
        setStatus("ksoTeachStatus", "เก็บแล้ว ✓ · เช็กสรุปด้านล่างก่อนกดใช้จริง");
        return loadKnowledge();
      }).catch(function (error) { setStatus("ksoTeachStatus", friendlyError(error), true); })
      .finally(function () { state.busy = false; disable("[data-kso-save]", false); });
  }

  function renderKnowledgeSummary(card, payload) {
    var node = root.querySelector("#ksoKnowledgeSummary"); if (!node) return;
    var id = card.knowledge_id || card.id || "", answer = card.customer_answer || card.answer || payload.customer_answer || "", instruction = card.internal_instruction || payload.internal_instruction || "";
    var riskyCopy = unsafeCopyHints(answer), links = extractLinks(answer + " " + instruction), sensitive = state.pendingKnowledgeMeta && state.pendingKnowledgeMeta.sensitive;
    node.hidden = false;
    node.innerHTML = '<div class="kso-summary-head"><div><span class="kso-kicker">สรุปก่อนใช้จริง</span><h3>นี่คือสิ่งที่ Kenji จะได้เรียนรู้</h3><p>ตรวจคำตอบ กลุ่มผู้ใช้ และลิงก์ให้ครบก่อนยืนยัน</p></div><span class="kso-badge">ยังไม่ Live</span></div>'
      + '<div class="kso-summary-grid">'+box("เรื่อง", card.title || payload.title || id)+box("หมวด", card.category || payload.category || "general")+(state.pendingKnowledgeMeta && state.pendingKnowledgeMeta.entryTrigger ? box("Ad / LINE Trigger", state.pendingKnowledgeMeta.entryTrigger) : "")+(state.pendingKnowledgeMeta && state.pendingKnowledgeMeta.mode === "correction" ? box("คำตอบเดิม · negative example", state.pendingKnowledgeMeta.previousAnswer || "ไม่ได้ระบุ", true)+box("เหตุผลที่แก้", state.pendingKnowledgeMeta.correctionReason || "Owner correction", true) : "")+box(state.pendingKnowledgeMeta && state.pendingKnowledgeMeta.mode === "correction" ? "คำตอบใหม่ของ Per" : "Kenji จะตอบลูกค้า", answer, true)+(instruction ? box("คำสั่งภายใน / Guard", instruction, true) : "")+box("ใช้กับ", (state.pendingKnowledgeMeta && state.pendingKnowledgeMeta.audience || payload.allowed_audience || []).join(" · "), true)+(links.length ? box("ลิงก์ / Route ที่พบ", links.join("\n"), true) : "")+'</div>'
      + '<div class="kso-checks">'+check(true, "มีคำตอบและขอบเขตผู้ใช้ครบ")+check(!riskyCopy.length, riskyCopy.length ? "พบคำที่ Worker จะตรวจเพิ่ม: " + riskyCopy.join(", ") : "ไม่พบคำยืนยันเงิน/สิทธิ์แบบชัดเจนใน preview", riskyCopy.length ? "warn" : "")+check(true, "Worker จะตรวจ policy path, privacy, version conflict และ audit อีกครั้งตอนใช้จริง")+(sensitive ? check(false, "เนื้อหานี้แตะ Payment / Membership / Model / Policy จึงต้องติ๊กยืนยันเพิ่มในสรุปเดียว", "warn") : "")+'</div>'
      + '<div class="kso-confirm"><label><input type="checkbox" id="ksoOwnerConfirm"> ฉันอ่านสรุปนี้แล้ว และต้องการให้ Kenji ใช้ความรู้นี้จริง</label>'+(sensitive ? '<label><input type="checkbox" id="ksoSensitiveConfirm"> ฉันตรวจแล้วว่าเรื่องเงิน / สิทธิ์ / access / Model ยังให้ backend authority เป็นผู้ยืนยัน และข้อความนี้ไม่ได้ข้าม gate</label>' : "")+'</div>'
      + '<div class="kso-actions"><button class="is-primary" type="button" data-kso-publish-knowledge data-id="'+attr(id)+'">ใช้จริง · Use Live</button><button type="button" data-kso-edit>กลับไปแก้ข้อความด้านบน</button></div><div class="kso-status" id="ksoPublishStatus"></div>';
  }

  function publishPendingKnowledge() {
    if (state.busy || !state.pendingKnowledge) return;
    var id = state.pendingKnowledge.knowledge_id || state.pendingKnowledge.id;
    if (!id) return setStatus("ksoPublishStatus", "หา Knowledge ID ไม่เจอ", true);
    var ownerConfirm = root.querySelector("#ksoOwnerConfirm"), sensitiveConfirm = root.querySelector("#ksoSensitiveConfirm");
    if (!ownerConfirm || !ownerConfirm.checked) return setStatus("ksoPublishStatus", "ติ๊กยืนยันหลังอ่านสรุปก่อนค่ะ", true);
    if (sensitiveConfirm && !sensitiveConfirm.checked) return setStatus("ksoPublishStatus", "เรื่องนี้แตะข้อมูลสำคัญ กรุณาติ๊กยืนยันขอบเขต authority ก่อน", true);
    state.busy = true; disable("[data-kso-publish-knowledge]", true); setStatus("ksoPublishStatus", "กำลังตรวจและใช้จริง…");
    request(API + "/" + encodeURIComponent(id)).then(function (data) { return advanceKnowledge(data.card || state.pendingKnowledge); })
      .then(function (result) {
        setStatus("ksoPublishStatus", "ใช้จริงแล้ว ✓ · Worker ตรวจและบันทึก Audit เรียบร้อย");
        var badge = root.querySelector("#ksoKnowledgeSummary .kso-badge"); if (badge) badge.textContent = "LIVE";
        var summary = root.querySelector("#ksoKnowledgeSummary"); if (summary && !summary.querySelector(".kso-live")) summary.insertAdjacentHTML("beforeend", '<div class="kso-live">Production updated · Knowledge '+esc(id)+' · v'+esc(result.version || "")+' · Audit retained</div>');
        return loadKnowledge();
      }).catch(function (error) { setStatus("ksoPublishStatus", friendlyError(error), true); })
      .finally(function () { state.busy = false; disable("[data-kso-publish-knowledge]", false); });
  }

  function advanceKnowledge(card) {
    var id = card.knowledge_id || card.id, stage = knowledgeStage(card), version = knowledgeVersion(card);
    var question = state.pendingKnowledgeMeta && state.pendingKnowledgeMeta.question || card.title || "Kenji owner preview";
    var privacy = !state.pendingKnowledgeMeta || !state.pendingKnowledgeMeta.sensitive || Boolean(root.querySelector("#ksoSensitiveConfirm") && root.querySelector("#ksoSensitiveConfirm").checked);
    function review() { if (stage !== "draft") return Promise.resolve(); return command(id, "review", { expected_version: version }).then(function (data) { stage = data.stage || "review"; version = Number(data.version || version); }); }
    function qa() { if (stage !== "review") return Promise.resolve(); return command(id, "qa", { expected_version: version, qa: { privacy_checked: privacy, policy_path_match: true, sample_question: question, blocked_information: ["internal_instruction", "private_assets", "payment_truth", "entitlement_truth", "admin_notes"], checked_at: new Date().toISOString(), channel: "web", audience: "internal" } }).then(function (data) { stage = data.stage || "qa_passed"; version = Number(data.version || version); }); }
    function publish() { if (stage === "published") return Promise.resolve({ stage: stage, version: version }); if (stage !== "qa_passed") throw new Error("ยังไม่ผ่านการตรวจอัตโนมัติ · กรุณาแก้ตามข้อความด้านบน"); return command(id, "publish", { expected_version: version }).then(function (data) { stage = data.stage || "published"; version = Number(data.version || version); return { stage: stage, version: version }; }); }
    return review().then(qa).then(publish);
  }

  function command(id, action, body) { return request(API + "/" + encodeURIComponent(id) + "/" + action, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: JSON.stringify(body) }); }

  function saveModelForSummary() {
    if (state.busy) return;
    var active = root.querySelector("#kaModelList [data-model-id].is-active"); if (!active) return toast("เลือก Model ก่อนค่ะ", true);
    var selectedId = active.dataset.modelId || "";
    state.busy = true; setModelButtons(true); toast("กำลังเก็บ Model ไว้ก่อน…");
    request(MODEL_API + "?limit=120").then(function (data) {
      var items = Array.isArray(data.items) ? data.items : [], model = items.find(function (item) { return [item.model_id, item.keyword_profile_id, item.model_key].includes(selectedId); });
      if (!model) throw new Error("หา Model record ไม่เจอ");
      var payload = modelPayload(model), privateRealName = value("kaModelPrivateRealName"), currentPrivateRealName = String(model.private_real_name || "").trim();
      if (privateRealName !== currentPrivateRealName && !model.model_id) throw new Error("ต้องมี canonical Model ก่อนเก็บชื่อจริงภายใน");
      state.pendingModelIdentity = {
        model_id: model.model_id || "",
        private_real_name: privateRealName,
        original_private_real_name: currentPrivateRealName,
        changed: privateRealName !== currentPrivateRealName
      };
      return request(MODEL_API + "/draft", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: JSON.stringify(payload) })
        .then(function (created) { return { created: created, payload: Object.assign({}, payload, { private_real_name: privateRealName, identity_memory_updated: false }) }; });
    }).then(function (ctx) {
      var requestId = ctx.created.request_id; if (!requestId) throw new Error("Model draft ไม่มี request id");
      return loadModelReview(requestId).then(function (item) { state.pendingModel = item; renderModelSummary(item, ctx.payload); toast("เก็บแล้ว ✓ · ดูสรุปก่อนใช้จริง"); });
    }).catch(function (error) { toast(friendlyError(error), true); })
      .finally(function () { state.busy = false; setModelButtons(false); });
  }

  function modelPayload(model) {
    return {
      model_id: model.model_id || null, keyword_profile_id: model.keyword_profile_id || null, expected_profile_version: model.keyword_profile_id ? Number(model.profile_version || 1) : null,
      model_key: value("kaModelKey"), folder_name: value("kaModelFolder"), working_name: value("kaModelName"), search_aliases: splitList(value("kaModelAliases")), customer_safe_info: value("kaModelSafeInfo"), positive_sensitive_description: value("kaModelPositiveSensitive"), customer_safe_remark: value("kaModelSafeRemark"), model_tier: value("kaModelTier"),
      profile_status: model.profile_status === "missing_profile" ? "Draft" : (model.profile_status || "Draft"), proposed_visibility: value("kaModelVisibility"), allowed_customer_scope: checked("kaModelScope"), photo_visibility_policy: value("kaModelPhotoPolicy"), deposit_preview_gate: value("kaModelDepositGate"), include_in_public_kenji: checked("kaModelPublicKenji").includes("include"), source_ref: value("kaModelSourceRef")
    };
  }

  function loadModelReview(requestId) { return request(MODEL_API + "/review-queue?status=all&limit=160").then(function (data) { var item = (data.items || []).find(function (candidate) { return candidate.request_id === requestId; }); if (!item) throw new Error("หา Model draft ใน queue ไม่เจอ"); return item; }); }

  function renderModelSummary(item, payload) {
    var editor = root.querySelector("#kaModelEditor"); if (!editor) return;
    var old = editor.querySelector(".kso-model-summary"); if (old) old.remove();
    var sensitive = payload.proposed_visibility === "curated" || payload.model_tier === "Private" || payload.include_in_public_kenji;
    var wrap = document.createElement("div"); wrap.className = "kso-model-summary";
    wrap.innerHTML = '<section class="kso-summary"><div class="kso-summary-head"><div><span class="kso-kicker">สรุปก่อนใช้จริง</span><h3>'+esc(payload.working_name || payload.model_key || "Model")+'</h3><p>ตรวจเฉพาะสิ่งที่จะให้ Kenji ใช้ ไม่ต้องเข้าห้อง Review / QA แยก</p></div><span class="kso-badge">ยังไม่ Live</span></div>'
      + '<div class="kso-summary-grid">'+box("Model", (payload.model_key || "—") + " · " + (payload.model_tier || "—"))+box("Visibility", payload.proposed_visibility || "—")+box("ชื่อจริงภายใน", payload.private_real_name ? payload.private_real_name + " · INTERNAL ONLY" : "ยังไม่ระบุ / ไม่เดา", true)+box("Kenji พูดได้", payload.customer_safe_info || "ยังไม่มี Customer-safe Info", true)+box("หมายเหตุที่พูดได้", payload.customer_safe_remark || "—", true)+box("Audience", (payload.allowed_customer_scope || []).join(" · ") || "—", true)+box("Source", payload.source_ref || "ยังไม่ระบุ", true)+'</div>'
      + '<div class="kso-checks">'+check(Boolean(payload.model_id), payload.model_id ? "มี canonical Model ID" : "ยังไม่มี canonical Model ID", payload.model_id ? "" : "bad")+check(true, "ชื่อจริงภายในใช้จำ identity เท่านั้น · ไม่ customer-facing และไม่เพิ่ม access")+check(Boolean(payload.source_ref), payload.source_ref ? "มี Source Ref" : "Source Ref ยังว่าง — Worker จะบล็อกตอน QA", payload.source_ref ? "" : "warn")+check(true, "Worker จะเช็ก operational data, privacy, safe preview และ profile version อีกครั้งตอนใช้จริง")+(sensitive ? check(false, "Private / curated / Public Kenji proposal ต้องยืนยันขอบเขตเพิ่มในสรุปเดียว", "warn") : "")+'</div>'
      + '<div class="kso-confirm"><label><input type="checkbox" data-kso-model-confirm> ฉันตรวจ Model / copy / audience / source แล้ว</label>'+(sensitive ? '<label><input type="checkbox" data-kso-model-sensitive> ฉันยืนยันว่าการเปิดเผย Model และ access ยังขึ้นกับ backend eligibility และ Per approval ตามเดิม</label>' : "")+'</div>'
      + '<div class="kso-actions"><button class="is-primary" type="button" data-kso-publish-model="'+attr(item.request_id)+'">ใช้จริง</button></div><div class="kso-status" data-kso-model-status></div></section>';
    editor.appendChild(wrap); wrap.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function publishPendingModel(requestId) {
    if (state.busy) return;
    var button = root.querySelector('[data-kso-publish-model="'+cssEscape(requestId)+'"]'), summary = button && button.closest(".kso-summary"), confirm = summary && summary.querySelector("[data-kso-model-confirm]"), sensitive = summary && summary.querySelector("[data-kso-model-sensitive]");
    if (!confirm || !confirm.checked) return modelStatus("อ่านสรุปแล้วติ๊กยืนยันก่อนค่ะ", true);
    if (sensitive && !sensitive.checked) return modelStatus("กรุณายืนยันขอบเขต Private / access ก่อน", true);
    state.busy = true; setModelButtons(true); modelStatus("กำลังตรวจและใช้จริง…");
    savePendingModelIdentity().then(function () { return loadModelReview(requestId); }).then(function (item) {
      var stage = item.stage || "review", version = Number(item.workflow_version || 1), sourceOk = Boolean(item.source_ref);
      function reviewStep() { if (stage !== "review" || item.reviewed_at) return Promise.resolve(); return modelCommand(requestId, "review", { expected_version: version }).then(function (data) { stage = data.stage || "review"; version = Number(data.workflow_version || version); }); }
      function qaStep() { if (stage !== "review") return Promise.resolve(); return modelCommand(requestId, "qa", { expected_version: version, qa: { policy_path_match: true, customer_safe_preview_checked: true, source_checked: sourceOk, privacy_checked: true } }).then(function (data) { stage = data.stage || "qa_passed"; version = Number(data.workflow_version || version); }); }
      function publishStep() { if (stage === "published") return Promise.resolve({ stage: stage, workflow_version: version }); if (stage !== "qa_passed") throw new Error("Model ยังไม่ผ่านการตรวจอัตโนมัติ"); return modelCommand(requestId, "publish", { expected_version: version }); }
      return reviewStep().then(qaStep).then(publishStep);
    }).then(function (data) { modelStatus("ใช้จริงแล้ว ✓ · Production Profile " + (data.published_profile_version ? "v" + data.published_profile_version : "updated")); var badge = summary && summary.querySelector(".kso-badge"); if (badge) badge.textContent = "LIVE"; })
      .catch(function (error) { modelStatus(friendlyError(error), true); })
      .finally(function () { state.busy = false; setModelButtons(false); });
  }

  function savePendingModelIdentity() {
    var identity = state.pendingModelIdentity;
    if (!identity || !identity.changed) return Promise.resolve();
    if (!identity.model_id) return Promise.reject(new Error("ต้องมี canonical Model ก่อนเก็บชื่อจริงภายใน"));
    return request(MODEL_API + "/" + encodeURIComponent(identity.model_id) + "/identity", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify({ private_real_name: identity.private_real_name })
    }).then(function () { identity.changed = false; });
  }

  function modelCommand(requestId, action, body) { return request(MODEL_API + "/reviews/" + encodeURIComponent(requestId) + "/" + action, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: JSON.stringify(body) }); }

  function historyIdentityQuery(identity) {
    var raw = String(identity || "").trim();
    if (/^U[A-Za-z0-9_-]{16,64}$/i.test(raw)) return "line_user_id=" + encodeURIComponent(raw);
    return "client_id=" + encodeURIComponent(raw);
  }

  function loadCustomerHistory() {
    var identity = value("ksoHistoryIdentity"), query = value("ksoHistoryQuery");
    if (!identity) return setStatus("ksoHistoryStatus", "ใส่ Per name / Client / LINE ID ก่อนค่ะ", true);
    var identityQuery = historyIdentityQuery(identity), q = query ? "&q=" + encodeURIComponent(query) : "";
    setStatus("ksoHistoryStatus", "กำลังอ่าน Memory + ประวัติที่มีหลักฐาน…");
    Promise.all([
      request("/v1/admin/kenji/control/memory?" + identityQuery),
      request("/v1/admin/kenji/control/conversations?view=matrix&" + identityQuery),
      request("/v1/admin/kenji/control/conversations?view=history&history_limit=50&" + identityQuery + q)
    ]).then(function (parts) {
      var memory = parts[0] && parts[0].memory || {}, matrix = parts[1] && parts[1].matrix || {}, history = parts[2] || {};
      state.historyTurns = Array.isArray(history.turns) ? history.turns : [];
      state.historyMemory = Object.assign({}, history.memory || {}, { member_status: memory.membership_status || "", membership_tier: memory.membership_tier || "", matrix: matrix });
      renderCustomerHistory();
      setStatus("ksoHistoryStatus", "อ่านแล้ว " + state.historyTurns.length + " turn · context only · Live Truth ชนะเสมอ");
    }).catch(function (error) {
      state.historyTurns = []; state.historyMemory = null; renderCustomerHistory();
      setStatus("ksoHistoryStatus", friendlyError(error), true);
    });
  }

  function renderCustomerHistory() {
    var memoryNode = root.querySelector("#ksoHistoryMemory"), listNode = root.querySelector("#ksoHistoryResults"), memory = state.historyMemory || {}, matrix = memory.matrix || {};
    if (memoryNode) {
      memoryNode.innerHTML = state.historyMemory
        ? "<b>" + esc(memory.display_name || "ลูกค้า") + "</b> · " + esc(memory.membership_tier || memory.member_status || "status ไม่ใช้เป็น truth ในหน้านี้")
          + (memory.continuity_summary ? "<br>" + esc(memory.continuity_summary) : "")
          + (Array.isArray(memory.important_open_loops) && memory.important_open_loops.length ? "<br>Open loops: " + esc(memory.important_open_loops.join(" · ")) : "")
          + (matrix.topic ? "<br>Topic: " + esc(matrix.topic) + (matrix.subtopic ? " / " + esc(matrix.subtopic) : "") : "")
        : "ยังไม่ได้เลือกลูกค้า";
    }
    if (!listNode) return;
    if (!state.historyTurns.length) { listNode.innerHTML = '<div class="ka__empty">ยังไม่มี history ที่อ่านได้ใน source ปัจจุบัน</div>'; return; }
    listNode.innerHTML = state.historyTurns.map(function (turn, index) {
      var role = turn.role === "assistant" ? "assistant" : "customer";
      var label = role === "assistant" ? "MMD / Kenji · sentจริง" : "ลูกค้า";
      var action = role === "customer"
        ? '<button type="button" data-kso-history-use="' + index + '">เอา turn นี้มาแก้/สอน Kenji</button>'
        : "";
      return '<article class="kso-history-turn ' + (role === "assistant" ? "is-assistant" : "") + '"><span>' + esc(label + " · " + (turn.occurred_at || "")) + '</span><p>' + esc(turn.content || "") + '</p>' + action + '</article>';
    }).join("");
  }

  function useHistoryTurn(index) {
    var turn = state.historyTurns[index];
    if (!turn || turn.role !== "customer") return;
    setTeachMode("correction");
    var next = state.historyTurns.slice(index + 1).find(function (candidate) { return candidate.role === "assistant"; });
    var question = root.querySelector("#ksoQuestion"), previous = root.querySelector("#ksoPreviousAnswer"), reason = root.querySelector("#ksoCorrectionReason"), answer = root.querySelector("#ksoTeachText");
    if (question) question.value = turn.content || "";
    if (previous) previous.value = next && next.content || "";
    if (reason) reason.value = "";
    if (answer) answer.value = "";
    setStatus("ksoTeachStatus", "ดึงบทสนทนาจริงมาเป็น Correction example แล้ว · เขียนคำตอบที่เปอร์ต้องการด้านล่าง");
    scrollToId("ksoTeach");
  }

  function loadKnowledge() { return request(API + "/list?limit=100").then(function (data) { state.cards = data.cards || data.items || []; renderCounts(); var input = root.querySelector("#ksoPreviewInput"); if (input && input.value.trim()) renderPreview(input.value); }).catch(function () { state.cards = []; renderCounts(); }); }
  function renderCounts() { var draft = 0, live = 0; state.cards.forEach(function (card) { if (knowledgeStage(card) === "published") live += 1; else draft += 1; }); setText("ksoDraftCount", String(draft)); setText("ksoLiveCount", String(live)); }
  function renderPreview(query) {
    var node = root.querySelector("#ksoPreviewResults");
    if (!node) return;
    var q = String(query || "").trim();
    if (!q) { node.innerHTML = '<div class="ka__empty">พิมพ์เพื่อค้นคำตอบที่บันทึกไว้</div>'; return; }
    var seq = ++state.previewSeq;
    node.innerHTML = '<div class="ka__empty">กำลังค้นคำตอบที่ใช้อยู่…</div>';
    request(API + "/retrieve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: q, language: "th", limit: 6 })
    }).then(function (data) {
      if (seq !== state.previewSeq) return;
      renderPreviewItems(node, data.matches || data.items || [], false);
    }).catch(function () {
      if (seq !== state.previewSeq) return;
      var items = state.cards
        .filter(function (card) { return knowledgeStage(card) === "published"; })
        .map(function (card) { return { card: card, score: score(card, q) }; })
        .filter(function (item) { return item.score > 0; })
        .sort(function (a,b) { return b.score-a.score; })
        .slice(0,6)
        .map(function (item) {
          var card = item.card;
          return {
            knowledge_id: card.knowledge_id || card.id || "",
            title: card.title || "",
            category: card.category || "knowledge",
            customer_answer: card.customer_answer || card.answer || "",
            workflow_stage: knowledgeStage(card),
            score: item.score,
            match_reason: correctionMeta(card).eligible ? "published_per_correction" : "published_knowledge",
            owner_correction: correctionMeta(card).eligible
          };
        });
      renderPreviewItems(node, items, true);
    });
  }

  function renderPreviewItems(node, items, fallback) {
    node.innerHTML = items.length ? items.map(function (item) {
      var id = item.knowledge_id || item.id || "";
      var correction = item.owner_correction === true || item.match_reason === "published_per_correction";
      var label = (item.category || "knowledge") + " · " + (item.workflow_stage || "published") + (correction ? " · Per Correction" : "") + (fallback ? " · local fallback" : "");
      return '<article class="kso-result"><b>'+esc(item.title||id)+'</b><span>'+esc(label)+'</span><p>'+esc(item.customer_answer||item.answer||"ยังไม่มี customer answer")+'</p><button type="button" data-kso-open-knowledge="'+attr(id)+'">เปิดดูรายละเอียด</button></article>';
    }).join("") : '<div class="ka__empty">ยังไม่พบคำตอบที่ใกล้เคียง สามารถสอนเพิ่มได้</div>';
  }

  function correctionMeta(card) {
    var payload = card && card.payload_json && typeof card.payload_json === "object" ? card.payload_json : {};
    var correction = payload && payload.per_correction && typeof payload.per_correction === "object" ? payload.per_correction : {};
    return {
      eligible: correction.learning_rule === "prefer_current_owner_correction_when_context_matches" && correction.protected_truth_override === false && Boolean(correction.customer_example) && Boolean(correction.corrected_answer),
      customerExample: String(correction.customer_example || "")
    };
  }

  function score(card,q) {
    var meta = correctionMeta(card), query = String(q || "").toLowerCase(), correction = meta.customerExample.toLowerCase();
    var hay=[card.title,card.knowledge_id,card.id,card.customer_answer,card.answer,card.internal_instruction,card.category].join(" ").toLowerCase(),tokens=query.split(/\s+/).filter(Boolean),result=hay.includes(query)?8:0;
    tokens.forEach(function (token) { if (hay.includes(token)) result += token.length>3?3:1; });
    if (meta.eligible && correction) {
      if (correction === query) result += 96;
      else if (correction.includes(query) || query.includes(correction)) result += 72;
      else tokens.forEach(function (token) { if (token.length > 1 && correction.includes(token)) result += 8; });
    }
    return result;
  }
  function openKnowledge(id) { showTab("knowledge"); setTimeout(function () { var button=root.querySelector('[data-id="'+cssEscape(id)+'"]'); if(button)button.click(); },80); }

  function softenExistingUi() {
    var modelTitle = root.querySelector('[data-panel="models"] .ka__title');
    if (modelTitle) { var h2=modelTitle.querySelector("h2"),p=modelTitle.querySelector("p"); if(h2&&h2.textContent!=="Model ที่ Kenji รู้จัก")h2.textContent="Model ที่ Kenji รู้จัก"; if(p&&p.textContent!=="แก้ข้อมูล → ดูสรุป → ใช้จริง · Worker ตรวจ safe copy / source / privacy / version ให้อัตโนมัติ")p.textContent="แก้ข้อมูล → ดูสรุป → ใช้จริง · Worker ตรวจ safe copy / source / privacy / version ให้อัตโนมัติ"; }
    var editor = root.querySelector("#kaModelEditor");
    if (editor) { var recordP=editor.querySelector(".ka__recordHead p"); if(recordP&&/Review/i.test(recordP.textContent||""))recordP.textContent=recordP.textContent.replace(/ทุกการแก้ไขจะเข้า Review ก่อน/g,"แก้ไข → ดูสรุป → ใช้จริง"); var save=editor.querySelector('[data-model-action="save-draft"]'); if(save&&save.textContent!=="บันทึกแล้วดูสรุป")save.textContent="บันทึกแล้วดูสรุป"; var preview=editor.querySelector('[data-model-action="preview"]'); if(preview&&preview.textContent!=="ดูตัวอย่างที่ลูกค้าจะเห็น")preview.textContent="ดูตัวอย่างที่ลูกค้าจะเห็น"; }
    var knowledgeTitle = root.querySelector('[data-panel="knowledge"] .ka__title');
    if (knowledgeTitle) { var kh2=knowledgeTitle.querySelector("h2"),kp=knowledgeTitle.querySelector("p"); if(kh2&&kh2.textContent!=="คำตอบที่บันทึก")kh2.textContent="คำตอบที่บันทึก"; if(kp&&kp.textContent!=="ค้นคำตอบ ดูสถานะ และประวัติการเปลี่ยนแปลง")kp.textContent="ค้นคำตอบ ดูสถานะ และประวัติการเปลี่ยนแปลง"; }
  }

  function toggleAdvanced() {
    var nav=root.querySelector(".ka__nav"),note=root.querySelector(".kso-advanced-note"),mainNav=root.querySelector(".kso-nav");
    if(!nav)return;
    var on=!nav.classList.contains("kso-show-advanced");
    nav.classList.toggle("kso-show-advanced",on);
    if(note)note.classList.toggle("is-on",on);
    if(mainNav)mainNav.classList.toggle("kso-show-more",on);
    root.dataset.kenjiMore=on?"1":"0";
    var toggle=root.querySelector("[data-kso-advanced]");if(toggle)toggle.setAttribute("aria-expanded",String(on));
    if(!root.querySelector('main > [data-panel]:not([hidden])'))showTab("overview");
  }
  function setActiveNavigation(name) {
    root.querySelectorAll('.kso-nav > [data-kso-home],.kso-nav > [data-tab="qa"],.kso-nav > [data-tab="knowledge"]').forEach(function(button){
      var active=button.hasAttribute("data-kso-home")?name==="overview":button.dataset.tab===name;
      button.classList.toggle("is-primary",active);
      if(active)button.setAttribute("aria-current","page");else button.removeAttribute("aria-current");
    });
  }
  function showTab(name) { var button=root.querySelector('.ka__nav [data-tab="'+cssEscape(name)+'"]'); if(button)button.click(); setActiveNavigation(name); setTimeout(softenExistingUi,20); }
  function scrollToId(id) { setTimeout(function () { var node=document.getElementById(id); if(node)node.scrollIntoView({behavior:window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",block:"start"}); },40); }
  function clearTeach() { ["ksoEntryTrigger","ksoQuestion","ksoPreviousAnswer","ksoCorrectionReason","ksoTeachText"].forEach(function(id){var node=document.getElementById(id);if(node)node.value="";}); setTeachMode("answer"); var summary=root.querySelector("#ksoKnowledgeSummary"); if(summary){summary.hidden=true;summary.innerHTML="";} state.pendingKnowledge=null;state.pendingKnowledgeMeta=null;setStatus("ksoTeachStatus",""); }
  function normalizeEntryTrigger(valueText) { return String(valueText||"").normalize("NFKC").replace(/\s+/g," ").trim().slice(0,48); }
  function isValidEntryTrigger(valueText) { var v=normalizeEntryTrigger(valueText); return !v || (v.length>=2 && v.length<=48 && !/[<>]/.test(v) && !/^https?:\/\//i.test(v)); }
  function titleForMode(mode,category) { var prefix=mode==="guard"?"Guard":mode==="route"?"Routing":mode==="correction"?"Per Correction":"Knowledge"; return prefix+" · "+category+" · "+new Date().toLocaleDateString("th-TH"); }
  function safeGuardAnswer(category) { if(category==="payment")return "เรื่องการชำระเงิน ผมพาไปให้ MMD ตรวจจากข้อมูลจริงก่อนนะครับ"; if(category==="membership")return "เรื่องสิทธิ์สมาชิก ผมช่วยพาไปดูขั้นตอนที่ถูกต้องได้ครับ และให้ MMD ตรวจสถานะจริงก่อนยืนยัน"; if(category==="model")return "เรื่อง Model ผมช่วยรับ brief และพาไปขั้นตอนที่เหมาะสมก่อนครับ รายละเอียดที่เปิดเผยได้ขึ้นกับสิทธิ์และการตรวจจาก MMD"; return "เรื่องนี้ผมขอพาไปให้ MMD ตรวจตามข้อมูลจริงก่อนนะครับ"; }
  function isSensitiveKnowledge(category,mode) { return mode==="guard"||["payment","membership","model","admin_policy"].includes(category); }
  function audienceValues(mode) { if(mode==="members")return MEMBER_AUDIENCES.slice(); if(mode==="private")return PRIVATE_AUDIENCES.slice(); if(mode==="internal")return ["Per Review"]; return ALL_AUDIENCES.slice(); }
  function unsafeCopyHints(textValue) { var t=String(textValue||""),found=[]; if(/\bpaid\b|payment successful|ชำระเงินสำเร็จแล้ว|จ่ายแล้ว/i.test(t))found.push("ยืนยันการชำระ"); if(/\bapproved\b|อนุมัติแล้ว|ยืนยันยอดแล้ว/i.test(t))found.push("ยืนยัน/อนุมัติ"); if(/\badmin\b|\bstaff\b|\boperator\b/i.test(t))found.push("คำภายใน"); return found; }
  function extractLinks(textValue) { var matches=String(textValue||"").match(/(?:https?:\/\/[^\s]+|\/[A-Za-z0-9][A-Za-z0-9_\-/]*(?:\?[A-Za-z0-9_=&%.-]+)?)/g)||[]; return Array.from(new Set(matches)).slice(0,8); }
  function box(label,valueText,wide) { return '<div class="kso-box '+(wide?'is-wide':'')+'"><span>'+esc(label)+'</span><p>'+esc(valueText||"—")+'</p></div>'; }
  function check(ok,label,mode) { return '<div class="kso-check '+(mode==='warn'?'is-warn':mode==='bad'?'is-bad':'')+'"><i>'+(ok?'✓':mode==='bad'?'×':'!')+'</i><span>'+esc(label)+'</span></div>'; }
  function checked(name) { return Array.prototype.slice.call(root.querySelectorAll('input[name="'+name+'"]:checked')).map(function(node){return node.value;}); }
  function splitList(textValue) { return Array.from(new Set(String(textValue||"").split(/[\n,]/).map(function(part){return part.trim();}).filter(Boolean))); }
  function setModelButtons(disabled) { root.querySelectorAll("[data-model-action],[data-kso-publish-model]").forEach(function(node){node.disabled=Boolean(disabled);}); }
  function modelStatus(message,bad) { var node=root.querySelector("[data-kso-model-status]"); if(!node)return; node.textContent=message||""; node.classList.toggle("is-bad",Boolean(bad)); }
  function knowledgeStage(card) { return card.workflow_stage||(card.payload_json&&card.payload_json.workflow&&card.payload_json.workflow.stage)||({active:"published",approved:"qa_passed",pending_review:"review"}[card.status]||card.status||"draft"); }
  function knowledgeVersion(card) { return Number(card.workflow_version||(card.payload_json&&card.payload_json.workflow&&card.payload_json.workflow.version)||card.version||1); }

  function request(url,options) {
    return fetch(url,Object.assign({credentials:"same-origin",cache:"no-store"},options||{})).then(function(response){
      if(response.status===401){location.href="/internal/admin/login?next="+encodeURIComponent(location.pathname+location.search);throw new Error("unauthorized");}
      return response.text().then(function(textValue){var data={};try{data=textValue?JSON.parse(textValue):{};}catch(_){throw new Error("Worker ตอบกลับไม่ใช่ JSON");}if(!response.ok||data.ok===false){var error=typeof data.error==="string"?data.error:(data.error&&data.error.code)||("request_"+response.status);if(data.details&&data.details.errors)error+=" · "+data.details.errors.map(function(item){return item.code||item;}).join(", ");throw new Error(error);}return data;});
    });
  }
  function friendlyError(error) { var message=String(error&&error.message||error||"ยังทำรายการไม่ได้"),map={review_validation_failed:"ข้อมูลยังไม่ครบสำหรับใช้จริง",unsafe_customer_copy:"ข้อความมีคำที่ไม่ควรยืนยันกับลูกค้า",privacy_check_required:"ต้องยืนยัน privacy ก่อนใช้จริง",production_policy_path_not_verified:"policy path ยังตรวจไม่ผ่าน",version_conflict:"ข้อมูลมีเวอร์ชันใหม่กว่า กรุณาโหลดใหม่แล้วตรวจอีกครั้ง",canonical_model_required:"Model ยังไม่มี canonical record",operational_data_forbidden:"ข้อความ Model มีราคา / คิว / ข้อมูลติดต่อ / ข้อมูลภายในที่ห้ามใส่",source_not_checked:"Source ยังไม่พร้อม",customer_safe_preview_not_checked:"Customer-safe preview ยังไม่ผ่าน"}; Object.keys(map).some(function(key){if(message.includes(key)){message=map[key];return true;}return false;}); return "ยังใช้จริงไม่ได้ · "+message; }
  function value(id){var node=document.getElementById(id);return node?String(node.value||"").trim():"";}
  function setText(id,valueText){var node=document.getElementById(id);if(node)node.textContent=valueText;}
  function setStatus(id,message,bad){var node=document.getElementById(id);if(!node)return;node.textContent=message||"";node.classList.toggle("is-bad",Boolean(bad));}
  function disable(selector,disabled){root.querySelectorAll(selector).forEach(function(node){node.disabled=Boolean(disabled);});}
  function toast(message,bad){var node=document.getElementById("kaToast");if(!node)return;node.textContent=message;node.classList.toggle("is-bad",Boolean(bad));node.classList.add("is-show");setTimeout(function(){node.classList.remove("is-show");},3600);}
  function cssEscape(valueText){return window.CSS&&CSS.escape?CSS.escape(String(valueText)):String(valueText).replace(/[^a-zA-Z0-9_-]/g,"\\$&");}
  function attr(valueText){return esc(valueText).replace(/'/g,"&#39;");}
  function esc(valueText){return String(valueText==null?"":valueText).replace(/[&<>\"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c];});}
})();
