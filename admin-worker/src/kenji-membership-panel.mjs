import { MEMBERSHIP_REVIEW } from "./kenji-membership-notice.mjs";

export function membershipNoticePanel() {
  return `<section id="owner-membership-notice" aria-labelledby="oa-review-title">
  <style>
    #owner-membership-notice{margin:16px;padding:clamp(14px,3vw,24px);background:#191b20;color:#faf8f2;border:1px solid #494b51;border-radius:14px;line-height:1.6}
    #owner-membership-notice h2{margin:0;font-size:1.15rem}
    #owner-membership-notice p{margin:6px 0 12px;overflow-wrap:anywhere;white-space:pre-line}
    #owner-membership-notice .oa-line{display:flex;flex-wrap:wrap;gap:10px;align-items:end}
    #owner-membership-notice .oa-line label{flex:1 1 250px;min-width:0}
    #owner-membership-notice :is(input[type=text],select,button){box-sizing:border-box;border:1px solid #797b80;border-radius:8px;padding:9px 12px;font:inherit;min-height:44px;background:#282a31;color:inherit}
    #owner-membership-notice :is(input[type=text],select){display:block;width:100%;max-width:100%}
    #owner-membership-notice button{background:#f4dfad;color:#241e10;cursor:pointer}
    #owner-membership-notice :disabled{opacity:.55;cursor:not-allowed}
    #owner-membership-notice fieldset{min-width:0;margin:16px 0 0;padding:12px;border:1px solid #53565d;border-radius:10px}
    #owner-membership-notice fieldset label{display:block;margin:8px 0}
    #owner-membership-notice [role=status]{color:#f4dfad}
  </style>
  <h2 id="oa-review-title">ตรวจหลักฐาน LINE OA · @mmdprive</h2>
  <p>สำหรับ Owner เท่านั้น · ปิดการส่ง LINE</p>
  <div class="oa-line">
    <label>รหัสรายการชำระเงิน<input type="text" autocomplete="off" spellcheck="false" maxlength="40" placeholder="payment_ref"></label>
    <button type="button">ตรวจรายการและสมุดบันทึก</button>
    <button type="button">ตรวจ OA สดอย่างเดียว</button>
  </div>
  <p>รหัส pay_qaonly_ ใช้ตรวจชุดทดสอบใน staging เท่านั้น ไม่ลงยอดหรือแก้สิทธิ์จริง</p>
  <p data-summary></p>
  <p role="status" aria-live="polite"></p>
  <fieldset hidden disabled>
    <legend>บันทึกการส่งมือที่เกิดขึ้นแล้ว</legend>
    <p>บันทึกครั้งเดียวเพื่อกันส่งซ้ำ แก้ผลจากหน้านี้ไม่ได้ และไม่ใช่หลักฐานว่าลูกค้าได้รับข้อความ</p>
    <label>ผลที่พบใน LINE OA<select>
      <option value="">เลือกผลที่ตรวจพบ</option>
      <option value="MANUAL_SENT">ผู้ดูแลส่งแล้ว</option>
      <option value="MANUAL_FAILED">ส่งไม่สำเร็จ</option>
      <option value="MANUAL_UNKNOWN">พยายามส่งแล้ว แต่ไม่ทราบผล</option>
    </select></label>
    <label><input type="checkbox"> ยืนยันว่าตรวจผู้รับและรายการนี้แล้ว ให้ระงับการส่งซ้ำ</label>
    <button type="button" disabled>บันทึกและกันส่งซ้ำ</button>
  </fieldset>
  </section>
  <script>(() => {
    const root = document.getElementById("owner-membership-notice");
    const [ref, consent] = root.querySelectorAll("input");
    const [inspect, live, save] = root.querySelectorAll("button");
    const form = root.querySelector("fieldset"), outcome = root.querySelector("select");
    const summary = root.querySelector("[data-summary]"), status = root.querySelector("[role=status]");
    const results = { MANUAL_SENT:"ผู้ดูแลรายงานว่าส่งแล้ว", MANUAL_FAILED:"ผู้ดูแลรายงานว่าส่งไม่สำเร็จ",
      MANUAL_UNKNOWN:"ผู้ดูแลไม่ทราบผล", RESERVED:"มีการจองส่ง", DELIVERY_UNKNOWN:"ระบบไม่ทราบผล",
      LINE_API_ACCEPTED:"LINE รับคำขอแล้ว ไม่ยืนยันการได้รับ", LINE_API_REJECTED:"LINE ปฏิเสธคำขอ" };
    let draft, busy = false;
    function reset() {
      draft = null;
      consent.checked = false;
      outcome.value = "";
      form.hidden = form.disabled = save.disabled = true;
      summary.textContent = status.textContent = "";
    }
    const time = ms => Number.isSafeInteger(ms) ? " · " +
      new Date(ms).toLocaleString("th-TH", { timeZone:"Asia/Bangkok" }) + " น. ไทย" : "";
    function evidenceLines(data) {
      const link = data.message_link, tags = link?.owner_tags;
      const lines = [];
      if (link?.state === "matched") {
        lines.push("ห้อง OA ตรงกับผู้รับจากรหัสข้อความเข้า " + link.matched + " รายการ · อ้างอิงย่อ " +
          link.references.join(", ") + " · ไม่ยืนยันยอด");
        lines.push("แท็กที่ Owner เห็น" + time(link.observed_at) + " (ไม่ใช่ผลสด): " +
          (tags?.seen.join(", ") || "ไม่มีแท็กที่แสดงได้") +
          (tags?.complete ? "" : " · หลักฐานไม่ครบ") + (tags?.exclusion ? " · พบแท็กห้ามส่ง" : ""));
      } else lines.push("รหัสข้อความเข้า: ยังผูกห้องกับผู้รับไม่ได้");
      lines.push("Kenji อัตโนมัติ: " + (Number.isInteger(link?.kenji_replies) ?
        "พบ " + link.kenji_replies + " คำตอบในชุดที่เทียบ" : "ยังตรวจไม่ได้") + " · ไม่นับเป็นการส่งมือ");
      const manual = data.manual_ledger;
      const reasons = { incomplete:"ประวัติไม่ครบ", unknown:"ไม่ทราบผล", prior_attempt:"มีการพยายามส่งแล้ว",
        outbox_hold:"มีรายการใน Outbox", ledger_unverified:"อ่านสมุดบันทึกไม่ได้", qa_only:"ตรวจ QA เท่านั้น" };
      lines.push("ประวัติส่งมือ: " + (manual?.history === "clear" ? "ตรวจครบ ไม่พบรายการ" :
        reasons[manual?.history] || "ยังตรวจไม่ครบ") + time(data.checks?.history_at));
      if (manual?.hold !== false) lines.push("ระงับการส่งซ้ำ: " + (reasons[manual?.reason] || "หลักฐานไม่ครบ"));
      return lines;
    }
    function renderQa(data) {
      if (data.mode !== "isolated-qa" || data.lock !== "SEND_LOCKED" || data.qa_fixture !== "matched" ||
          data.send_enabled !== false || data.review || data.until) {
        status.textContent = "ตรวจชุด QA ไม่สำเร็จ · ปิดการส่ง";
        return;
      }
      summary.textContent = [
        "QA เท่านั้น · พบรายการจำลองและสิทธิ์จำลองของบัญชีทดสอบใน R2",
        "ผู้รับจาก OA สด: " + (data.identity === "verified" ? "ยืนยันแล้ว" : "ยังยืนยันไม่ได้") + time(data.checks?.contact_at),
        "แท็กสด #block / #ban: " + (data.tags === "excluded" ? "พบแท็กห้ามส่ง" :
          data.tags === "clear" ? "ตรวจครบ ไม่พบ" : "ยังยืนยันไม่ได้") + time(data.checks?.tags_at),
        ...evidenceLines(data)
      ].join("\\n");
      status.textContent = "SEND_LOCKED · ไม่บันทึก ไม่ส่ง LINE และไม่เปลี่ยนสมาชิกจริง";
    }
    function render(data, payment_ref) {
      const row = data.ledger;
      const recorded = row.state === "owner_report" || row.state === "outbox";
      const entry = recorded ? (results[row.result] || "ไม่ทราบผล") + " · บันทึก " +
        new Date(row.recorded_at).toLocaleString("th-TH", { timeZone:"Asia/Bangkok" }) + " น. ไทย"
        : row.state === "empty" ? "ยังไม่มีบันทึกในระบบนี้ ไม่ยืนยันว่าไม่เคยส่ง" : "อ่านไม่ได้";
      if (data.payment !== "verified" || data.entitlement !== "current" || data.oa !== "@mmdprive") {
        status.textContent = "หลักฐานรายการไม่ครบ · ปิดการส่ง";
        return;
      }
      const inbox = data.inbox;
      summary.textContent = [
        "ยอดและสิทธิ์สมาชิก: ตรวจตรงกัน",
        "ผู้รับจาก OA สด: " + (data.identity === "verified" ? data.recipient : "ยังยืนยันไม่ได้") + time(data.checks?.contact_at),
        ...(inbox ? [Number.isInteger(inbox.direct)
          ? "Inbox รับเข้า: ส่วนตัว " + inbox.direct + " · กลุ่ม " + inbox.groups + " · ไม่ทราบประเภท " + inbox.unknown +
            (inbox.combined ? " · นับข้อความกลุ่มซ้ำครั้งเดียว " + inbox.combined + " คู่" : "") +
            (inbox.payment_link_observed ? " · พบลิงก์ยอดในแชตส่วนตัว" : " · ยังยืนยันลิงก์ยอดในแชตส่วนตัวไม่ได้")
          : inbox.reason === "duplicate_inbox_id" ? "Inbox: รหัสซ้ำที่ยังแยกไม่ได้"
          : inbox.reason === "context_unavailable" ? "Inbox: อ่านประเภทแชตไม่ได้" : "Inbox: ข้อมูลไม่ครบหรือไม่ตรงกัน"] : []),
        ...(data.inbox?.legacy_exclusion_hint ? ["คำเตือน: พบแท็กห้ามส่งในข้อมูลเก่า ไม่ใช่ผลตรวจสด"] : []),
        "แท็กสด #block / #ban: " + (data.tags === "clear" ? "ตรวจครบ ไม่พบ" : data.tags === "excluded" ? "พบแท็กห้ามส่ง" : "ยังยืนยันไม่ได้") + time(data.checks?.tags_at),
        ...evidenceLines(data),
        "สมุดบันทึก: " + entry
      ].join("\\n");
      status.textContent = recorded ? "ระงับการส่งซ้ำ" : data.reason === "live_oa_evidence_unavailable" ?
        "ยังอ่านหลักฐานสดจาก OA ไม่ได้ · ปิดการส่ง" : "ตรวจหลักฐานเท่านั้น · ปิดการส่ง";
      if (data.review && data.until > Date.now() && data.identity === "verified" && data.recipient && row.state === "empty") {
        draft = { payment_ref, review:data.review, until:data.until };
        form.hidden = form.disabled = false;
      }
    }
    const qaMode = () => ref.value.trim().startsWith("pay_qaonly_");
    ref.oninput = () => {
      reset();
      live.hidden = qaMode();
      inspect.textContent = qaMode() ? "ตรวจ QA ใน staging" : "ตรวจรายการและสมุดบันทึก";
    };
    outcome.onchange = () => { consent.checked = false; save.disabled = true; };
    consent.onchange = () => { save.disabled = !draft || !consent.checked || !outcome.value; };
    async function submit(record, liveOnly = false) {
      if (busy) return;
      const payment_ref = ref.value.trim();
      const qa = qaMode();
      if (!payment_ref || (record && qa) || record && (!draft || !consent.checked || !outcome.value ||
          draft.payment_ref !== payment_ref || Date.now() >= draft.until)) {
        reset();
        status.textContent = "กรุณาตรวจรายการอีกครั้ง";
        return;
      }
      const payload = record ? { ...draft, action:"record_manual", outcome:outcome.value, confirm:true }
        : { payment_ref, action:qa ? "inspect_qa" : liveOnly ? "inspect_oa" : "inspect" };
      reset();
      ref.disabled = inspect.disabled = live.disabled = busy = true;
      status.textContent = record ? "กำลังตรวจซ้ำและบันทึก…" : "กำลังตรวจหลักฐาน…";
      try {
        const r = await fetch("${MEMBERSHIP_REVIEW}", {
          method:"POST", credentials:"same-origin", cache:"no-store", redirect:"error",
          headers:{"Content-Type":"application/json","Idempotency-Key":crypto.randomUUID()},
          body:JSON.stringify(payload)
        });
        const data = await r.json();
        if (ref.value.trim() !== payment_ref) return;
        if (!r.ok || data.send_enabled !== false) {
          status.textContent = record ? "ยังยืนยันการบันทึกไม่ได้ กรุณาตรวจสมุดบันทึกอีกครั้ง" :
            "ตรวจรายการไม่ได้ · " + (data.error || "ข้อมูลไม่ครบ") + " · ไม่ส่ง";
        } else if (qa) renderQa(data);
        else if (!record) render(liveOnly ? { ...data, review:null } : data, payment_ref);
        else status.textContent = data.result === "MANUAL_HOLD_RECORDED" ?
          "บันทึกและกันส่งซ้ำแล้ว · ไม่มีการส่ง LINE" : "กรุณาตรวจสมุดบันทึกอีกครั้ง";
      } catch {
        reset();
        status.textContent = "ไม่ทราบผล กรุณาตรวจรายการอีกครั้ง · ไม่ส่ง LINE";
      } finally { ref.disabled = inspect.disabled = live.disabled = busy = false; }
    }
    inspect.onclick = () => submit(false);
    live.onclick = () => submit(false, true);
    save.onclick = () => submit(true);
  })();</script>`;
}
