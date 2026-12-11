// Same-origin, read-only customer projection of the Console's canonical Session.
import { travelClientBundle, travelClientCss } from '../../shared/model-travel-client-source.mjs';
export function myMmdSessionPanel() {
  return `<style>${travelClientCss}</style><section id="mmd-session-panel" hidden style="margin:16px;padding:18px;border:1px solid #e6ddd0;border-radius:18px;background:#fffaf3;color:#2b2723;font-family:system-ui,sans-serif">
<h2 style="font-size:18px;margin:0 0 10px">งานของคุณ</h2><p data-session-status></p><p data-session-summary></p><p data-session-eta></p><a data-session-login hidden>เข้าสู่ MY MMD ผ่าน LINE</a><a data-session-aftercare hidden></a>
</section><script id="mmd-session-panel-runtime">
(() => {
  ${travelClientBundle()}
  const panel = document.getElementById("mmd-session-panel");
  if (!panel) return;
  const status = panel.querySelector("[data-session-status]");
  const summary = panel.querySelector("[data-session-summary]");
  const eta = panel.querySelector("[data-session-eta]");
  const login = panel.querySelector("[data-session-login]");
  const aftercare = panel.querySelector("[data-session-aftercare]");
  const refs = new URLSearchParams(location.search).getAll("session_id");
  const selected = refs.length === 1 ? refs[0] : null;
  if (refs.length && (selected === null || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(selected))) {
    status.textContent = "ลิงก์งานไม่ถูกต้อง กรุณาเปิดลิงก์จาก MMD อีกครั้ง";
    panel.hidden = false;
    return;
  }
  const endpoint = "/api/member/app/session/current?include=sigil-aftercare" + (selected ? "&session_id=" + encodeURIComponent(selected) : "");
  const labels = {pending_confirmation:"รอยืนยันงาน",confirmed:"ยืนยันงานแล้ว",preparing:"กำลังเตรียมตัว",en_route:"กำลังเดินทาง",nearby:"ใกล้ถึงแล้ว",arrived:"ถึงแล้ว",met_customer:"พบกันแล้ว",final_payment_pending:"กำลังตรวจสอบการชำระเงิน",final_payment_confirmed:"ยืนยันการชำระเงินแล้ว",work_started:"เริ่มงานแล้ว",in_progress:"กำลังทำงาน",work_finished:"งานเสร็จแล้ว",separated:"รอคุณยืนยันจบงาน",completed:"จบงานแล้ว",cancelled:"ยกเลิกงานแล้ว"};
  (async () => {
    try {
      const response = await fetch(endpoint, {credentials:"same-origin",cache:"no-store",headers:{accept:"application/json"}});
      if (response.status === 204 && !selected) return;
      if (response.status === 401) {
        if (!selected) return;
        status.textContent = "เข้าสู่ LINE ของเจ้าของงานเพื่อดูรายละเอียด";
        login.href = "/member/liff?intent=status&session_id=" + encodeURIComponent(selected);
        login.hidden = false;
        panel.hidden = false;
        return;
      }
      const session = await response.json().catch(() => null);
      if (!response.ok || !session || (selected && session.sessionId !== selected)) throw new Error("session_unavailable");
      const completion = session.completion?.status;
      if (session.missionReady === true && (completion || labels[session.lifecycle])) {
        const model = session.model?.displayAllowed === true ? session.model.displayName : "";
        summary.textContent = [model,session.jobDate,session.jobTimeLabel,session.locationDisplay].filter(value => typeof value === "string" && value).join(" · ");
      }
      if (completion === "awaiting_separation") {
        status.textContent = "งานเสร็จแล้ว · รอยืนยันว่าแยกย้ายแล้ว";
      } else if (["awaiting_customer", "confirmed", "checking"].includes(completion)) {
        status.textContent = {
          awaiting_customer: "รอคุณยืนยันจบงาน",
          confirmed: "ยืนยันจบงานแล้ว",
          checking: "กำลังตรวจสอบสถานะจบงาน"
        }[completion];
        aftercare.href = "/api/member/app/session/current?view=sigil-aftercare&session_id=" + encodeURIComponent(session.sessionId);
        aftercare.textContent = completion === "awaiting_customer" ? "ยืนยันจบงานและเปิด Aftercare" : "รีวิวและ Aftercare";
        aftercare.hidden = false;
      } else if (session.missionReady !== true || !labels[session.lifecycle]) {
        if (!selected) return;
        status.textContent = "งานนี้ยังอยู่ระหว่างการตรวจสอบโดย MMD";
      } else {
        status.textContent = labels[session.lifecycle];
        eta.hidden = true;
        const language = new URLSearchParams(location.search).get('lang') || 'th';
        mountTravelPanel(panel, { role:'customer', sessionId:session.sessionId, state:session.lifecycle, locale:language });
      }
      panel.hidden = false;
    } catch {
      status.textContent = "ยังอ่านงานนี้ไม่ได้ กรุณาเปิด MY MMD อีกครั้ง";
      panel.hidden = false;
    }
  })();
})();
</script>`;
}
