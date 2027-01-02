export const MMS_QUOTE_UI_MARKER = "data-mms-quote-ui-v1";

// Runs in the admin page. It shows figures from mms-worker and never calculates money itself.
function quoteClient() {
  "use strict";
  var API = "/v1/admin/mms/prebookings/";
  var MESSAGES = {
    THERAPIST_NOT_ACCEPTED: "รอ Therapist กดรับงานก่อน จึงจะตั้งราคาได้",
    THERAPIST_HAS_NO_COURSES: "Therapist คนนี้ยังไม่ได้ใส่คอร์สใน My Therapist",
    MMS_JOB_NOT_QUOTABLE: "งานนี้เริ่มหรือจบไปแล้ว จึงตั้งราคาใหม่ไม่ได้",
    QUOTE_LOCKED: "ออกรายการชำระแล้ว ต้องยกเลิกรายการเดิมก่อนแก้ราคา",
    QUOTE_COURSE_PRICE_OUT_OF_RANGE: "ราคาคอร์สต้องอยู่ระหว่าง 2,000–5,000 บาท ให้ Therapist แก้ใน My Therapist ก่อน",
    QUOTE_COURSE_CHANGED: "รายการคอร์สเพิ่งเปลี่ยน เปิดใหม่แล้วเลือกอีกครั้ง",
    QUOTE_GPS_REQUIRED: "ยังไม่มี GPS ล่าสุดของ Therapist ให้เขากดส่ง GPS ในหน้างาน หรือใส่ระยะทางเอง",
    QUOTE_DESTINATION_REQUIRED: "ใส่ที่อยู่ลูกค้าก่อน",
    QUOTE_DISTANCE_INVALID: "ระยะทางต้องอยู่ระหว่าง 0–300 กม.",
    QUOTE_TOTAL_CHANGED: "ยอดเปลี่ยนจากที่แสดงไว้ คำนวณใหม่ก่อนยืนยัน",
    QUOTE_VERSION_CONFLICT: "มีการตั้งราคาใหม่ไปแล้ว เปิดใหม่อีกครั้ง",
    GOOGLE_DISTANCE_UNAVAILABLE: "หาเส้นทางไม่เจอ ตรวจที่อยู่ หรือใส่ระยะทางเอง",
    GOOGLE_ROUTES_UNAVAILABLE: "คำนวณระยะทางไม่ได้ตอนนี้ ใส่ระยะทางเองได้",
    GOOGLE_ROUTES_TIMEOUT: "คำนวณระยะทางนานเกินไป ลองใหม่หรือใส่ระยะทางเอง",
    QUOTE_SAVE_FAILED: "บันทึกราคาไม่สำเร็จ เปิดใหม่เพื่อตรวจก่อนลองอีกครั้ง"
  };
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function baht(n) { return Number(n).toLocaleString("th-TH") + " บาท"; }
  function field(label, input) { var box = el("div", "field"); var id = "q" + Math.random().toString(36).slice(2); var l = el("label", "", label); l.htmlFor = id; input.id = id; box.append(l, input); return box; }
  async function api(id, body) {
    var res = await fetch(API + encodeURIComponent(id) + "/quote", body ? { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { credentials: "same-origin" });
    var out = await res.json().catch(function () { return {}; });
    if (!res.ok || !out.ok) { var code = out.error && out.error.code; throw new Error(MESSAGES[code] || "ทำรายการไม่สำเร็จ ลองอีกครั้ง"); }
    return out.data;
  }
  function summary(quote) {
    var a = quote.amounts, dl = el("dl", "mms-quote-sum");
    [["ค่าคอร์ส", baht(a.course_thb)], ["ค่าเดินทาง " + a.travel.distance_km + " กม. " + (a.travel.fee_thb > Math.ceil(Math.round(a.travel.distance_km * 10) * a.travel.rate_thb_per_km / 10) ? "(ขั้นต่ำ)" : "× " + a.travel.rate_thb_per_km), baht(a.travel.fee_thb)], ["ยอดรวม", baht(a.total_thb)], ["มัดจำ " + a.deposit_percent + "%", baht(a.deposit_thb)], ["ยอดคงเหลือ", baht(a.balance_thb)]]
      .forEach(function (row, i) { var line = el("div", i === 2 ? "total" : ""); line.append(el("dt", "", row[0]), el("dd", "", row[1])); dl.append(line); });
    return dl;
  }
  function render(body, id, data) {
    body.replaceChildren();
    if (data.current) { body.append(el("p", "field-help", "ราคาที่ยืนยันแล้ว · " + data.current.course.name), summary(data.current)); }
    if (data.blocker) { body.append(el("p", "notice", MESSAGES[data.blocker] || "ยังตั้งราคาไม่ได้")); return; }
    var course = el("select"); course.append(new Option("เลือกคอร์ส", ""));
    data.courses.forEach(function (c) {
      var o = new Option(c.name + " · " + c.duration_minutes + " นาที · " + baht(c.price_thb) + (c.price_in_range ? "" : " (ราคานอกช่วง)"), String(c.index)); o.disabled = !c.price_in_range; course.append(o);
    });
    var gps = el("p", data.gps_captured_at ? "notice" : "notice warn", data.gps_captured_at ? "ได้รับ GPS ของ Therapist แล้ว เมื่อ " + new Date(data.gps_captured_at).toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" }) + " น." : "รอ Therapist กดส่ง GPS ในหน้างาน"); var dest = el("textarea"); dest.rows = 2; dest.value = data.destination;
    var km = el("input"); km.type = "number"; km.min = "0"; km.max = "300"; km.step = "0.1"; km.placeholder = "เว้นว่างเพื่อให้ระบบคำนวณ";
    var grid = el("div", "editor-grid"); grid.append(field("คอร์สของ " + (data.therapist.display_name || "Therapist"), course), field("ที่อยู่ลูกค้า", dest), field("ระยะทาง (กม.) ถ้าต้องการใส่เอง", km));
    var warn = el("p", "field-help"), result = el("div"), notice = el("p", "notice"); notice.hidden = true; notice.setAttribute("role", "status");
    var calc = el("button", "btn", "คำนวณราคา"), confirm = el("button", "btn approve", "ยืนยันราคา"); calc.type = confirm.type = "button"; confirm.hidden = true;
    var actions = el("div", "actions"); actions.append(calc, confirm); body.append(gps, grid, warn, actions, result, notice);
    var shown = null;
    function say(text, bad) { notice.hidden = !text; notice.className = bad ? "notice error" : "notice"; notice.textContent = text || ""; }
    function reset() { shown = null; confirm.hidden = true; result.replaceChildren(); say(""); }
    function input(action) { var c = data.courses[Number(course.value)]; var out = { action: action, course_index: c.index, course_name: c.name, destination: dest.value }; if (km.value !== "") out.distance_km = Number(km.value); return out; }
    [dest, km].forEach(function (n) { n.addEventListener("input", reset); });
    course.addEventListener("change", function () { reset(); var c = course.value === "" ? null : data.courses[Number(course.value)]; warn.textContent = c && !c.duration_matches ? "ลูกค้าขอไว้ " + data.booked_duration_minutes + " นาที แต่คอร์สนี้ " + c.duration_minutes + " นาที ตกลงกับลูกค้าก่อนยืนยัน" : ""; });
    async function run(button, work) { calc.disabled = confirm.disabled = true; try { await work(); } catch (e) { say(e.message, true); } finally { calc.disabled = confirm.disabled = false; } }
    calc.addEventListener("click", function () { if (course.value === "") return say("เลือกคอร์สก่อน", true); run(calc, async function () { reset(); var out = await api(id, input("preview")); shown = out.quote; result.replaceChildren(summary(shown)); confirm.hidden = false; }); });
    confirm.addEventListener("click", function () {
      if (!shown) return;
      run(confirm, async function () {
        // mms-worker recalculates and refuses if the total differs from the one on screen.
        var send = input("confirm"); send.expected_total_thb = shown.amounts.total_thb; send.expected_version = shown.version - 1;
        await api(id, send); render(body, id, await api(id)); body.prepend(el("p", "notice", "ยืนยันราคาแล้ว"));
      });
    });
  }
  function decorate() {
    document.querySelectorAll("[data-pre-card]").forEach(function (card) {
      var editor = card.querySelector(".editor"); if (!editor || card.querySelector("[data-mms-quote]")) return;
      var id = card.getAttribute("data-pre-card"), box = el("details", "form-card mms-quote"); box.dataset.mmsQuote = id;
      var body = el("div"); box.append(el("summary", "", "ราคาและมัดจำ"), body); editor.append(box);
      box.addEventListener("toggle", async function () { if (!box.open) return; body.replaceChildren(el("p", "field-help", "กำลังอ่านข้อมูล…")); try { render(body, id, await api(id)); } catch (e) { body.replaceChildren(el("p", "notice error", e.message)); } });
    });
  }
  function init() { decorate(); var list = document.querySelector("#prebookingsList"); if (list) new MutationObserver(decorate).observe(list, { childList: true, subtree: true }); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true }); else init();
}

export function wireMmsQuoteUi(source = "") {
  const page = String(source || "");
  if (!page || page.includes(MMS_QUOTE_UI_MARKER)) return page;
  const style = `<style>.mms-quote{margin-top:12px}.mms-quote summary{min-height:44px;display:flex;align-items:center;cursor:pointer;font-weight:800;color:#003704}.mms-quote summary:after{content:"+";margin-left:auto}.mms-quote[open] summary:after{content:"–"}.mms-quote .btn.approve{background:#003704!important;border-color:#003704!important;color:#fff!important}.mms-quote textarea,.mms-quote select,.mms-quote input{width:100%;max-width:100%}.mms-quote-sum{margin:12px 0;padding:14px;border-radius:16px;background:#edf5ef;font-size:14px}.mms-quote-sum div{display:flex;justify-content:space-between;gap:16px;padding:5px 0}.mms-quote-sum dd{margin:0;font-weight:700;white-space:nowrap}.mms-quote-sum .total{margin:4px 0;padding:9px 0;border-block:1px solid #c7d8cc;font-size:16px}</style>`;
  return page.replace("</head>", () => `${style}</head>`).replace("</body>", () => `<script ${MMS_QUOTE_UI_MARKER}>(${quoteClient.toString()})();</script></body>`);
}
