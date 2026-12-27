export function jobBoardTelegramMarkup(applicationRef = "") {
  const ref = /^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/.test(applicationRef) ? applicationRef : "";
  return `<section class="job-telegram" data-job-telegram-contact data-telegram-application="${ref}"${ref ? "" : " hidden"} aria-label="รับแจ้งผลทาง Telegram">
  <h2>รับแจ้งผลทาง Telegram</h2><p>ยืนยันเพื่อรับผลคัดเลือกและคำขอเช็กคิวทางแชตส่วนตัว แม้มี LINE แล้วก็รับทาง Telegram ได้</p>
  <div class="job-telegram-actions"><button type="button" data-telegram-start>ยืนยัน Telegram เพื่อรับแจ้งผล</button><a data-telegram-open target="_blank" rel="noopener noreferrer" hidden>เปิด Telegram แล้วกด Start</a><button type="button" data-telegram-check hidden>ตรวจสถานะ</button></div>
  <p data-telegram-next hidden>บอตจะแจ้งผลของงานนี้ในแชตส่วนตัวเมื่อมีผล ไม่ต้องส่งโปรไฟล์ซ้ำ</p>
  <p data-telegram-status role="status" aria-live="polite"></p>
  <style>.job-telegram[hidden],.job-telegram [hidden]{display:none!important}.job-telegram{margin-top:20px;padding-top:18px;border-top:1px solid var(--line,#d7ccbd)}.job-telegram h2{font-size:20px;line-height:1.5;margin:0 0 8px;color:inherit}.job-telegram p{font-size:15px;line-height:1.7}.job-telegram-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px}.job-telegram-actions :is(button,a){font:inherit;font-size:15px;line-height:1.6;min-height:46px;max-width:100%;border:1px solid var(--line,#d7ccbd);border-radius:10px;background:var(--soft,#ece3d5);color:var(--ink,#382a21);padding:10px 14px;text-align:center;text-decoration:none;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;overflow-wrap:anywhere}.job-telegram-actions a{background:var(--ink,#382a21);color:var(--card,#fffdf8)}.job-telegram-actions :is(button,a):focus-visible{outline:3px solid var(--brown,#704b30);outline-offset:3px}.job-telegram-actions button:disabled{opacity:.6;cursor:default}</style>
  </section>`;
}

// Contact verification is optional and follows a completed application. It is
// separate from the application form and never opens an external app itself.
export function mountJobBoardTelegram(jobId) {
  const section = document.querySelector("[data-job-telegram-contact]");
  if (!section) return;
  const start = section.querySelector("[data-telegram-start]");
  const open = section.querySelector("[data-telegram-open]");
  const check = section.querySelector("[data-telegram-check]");
  const status = section.querySelector("[data-telegram-status]");
  const base = "/public/api/jobs/" + encodeURIComponent(jobId) + "/telegram/";
  const validRef = value => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/.test(value);
  let applicationRef = "", busy = false, verified = false, sequence = 0;

  function clearLink() { open.hidden = true; open.removeAttribute("href"); }
  function safeLink(value) {
    if (typeof value !== "string") return "";
    try {
      const url = new URL(value);
      if (url.protocol !== "https:" || url.hostname !== "t.me" || url.username || url.password || url.port || url.hash ||
          !/^\/[A-Za-z0-9_]{5,64}$/.test(url.pathname) || [...url.searchParams.keys()].join(",") !== "start" ||
          !/^jbt_[A-Za-z0-9_-]{43}$/.test(url.searchParams.get("start") || "")) return "";
      return url.href;
    } catch { return ""; }
  }
  function show(data) {
    if (data?.ok !== true || !["connect_required", "pending", "verified", "not_connected", "expired"].includes(data.state) ||
        typeof data.telegram_verified !== "boolean" || (data.state === "verified") !== data.telegram_verified) throw Error("telegram_status_unconfirmed");
    verified = data.telegram_verified;
    const next = section.querySelector("[data-telegram-next]");
    if (next) next.hidden = !verified;
    check.hidden = verified;
    start.hidden = verified;
    if (verified) {
      clearLink();
      const name = typeof data.telegram_username === "string" && /^[A-Za-z0-9_]{3,64}$/.test(data.telegram_username) ? " · @" + data.telegram_username : "";
      status.textContent = "ยืนยันช่องทาง Telegram แล้ว" + name;
      return;
    }
    if (data.connect_url) {
      const link = safeLink(data.connect_url);
      if (!link) throw Error("telegram_link_invalid");
      open.href = link; open.hidden = false;
    }
    if (data.state === "expired" || data.state === "not_connected") clearLink();
    if (data.state === "connect_required" || (data.state === "pending" && !open.hidden)) start.hidden = true;
    start.textContent = data.state === "expired" ? "สร้างลิงก์ยืนยัน Telegram ใหม่" : "ยืนยัน Telegram เพื่อรับแจ้งผล";
    status.textContent = data.state === "expired" ? "ลิงก์ยืนยันเดิมหมดอายุ กดสร้างลิงก์ใหม่ได้ ข้อมูลสมัครของคุณส่งแล้ว"
      : data.state === "pending" || data.state === "connect_required" ? "ยังไม่ยืนยัน · เปิดแชตบอตแล้วกด Start ภายใน 15 นาที จากนั้นกลับมาหน้าเว็บเดิมนี้เพื่อตรวจสถานะ"
      : "ยืนยัน Telegram ได้เมื่อพร้อม ข้อมูลสมัครของคุณส่งแล้ว";
  }
  async function request(startLink = false) {
    if (busy || verified || !applicationRef) return;
    busy = true; start.disabled = true; check.disabled = true;
    const requestSequence = ++sequence, ref = applicationRef;
    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 15000);
    status.textContent = startLink ? "กำลังเตรียมลิงก์ Telegram…" : "กำลังตรวจช่องทาง Telegram…";
    try {
      const response = await fetch(base + (startLink ? "start" : "status?application_ref=" + encodeURIComponent(ref)), {
        method: startLink ? "POST" : "GET", credentials: "same-origin", cache: "no-store", signal: controller.signal,
        headers: { accept: "application/json", ...(startLink ? { "content-type": "application/json" } : {}) },
        ...(startLink ? { body: JSON.stringify({ application_ref: ref }) } : {}),
      });
      const data = await response.json();
      if (requestSequence !== sequence || ref !== applicationRef) return;
      if (!response.ok) throw Error("telegram_unavailable");
      show(data);
    } catch {
      if (requestSequence === sequence && ref === applicationRef) {
        clearLink(); start.hidden = false; check.hidden = false;
        status.textContent = "ยังตรวจช่องทาง Telegram ไม่สำเร็จ ลองตรวจสถานะอีกครั้งได้ ข้อมูลสมัครของคุณส่งแล้ว";
      }
    } finally {
      clearTimeout(timeout);
      if (requestSequence === sequence) { busy = false; start.disabled = false; check.disabled = false; }
    }
  }
  function submitted(ref) {
    if (!validRef(ref)) return;
    if (applicationRef !== ref) { sequence++; busy = false; verified = false; clearLink(); const next=section.querySelector("[data-telegram-next]"); if(next) next.hidden=true; start.hidden=false; }
    applicationRef = ref; section.hidden = false;
    request();
  }
  start.addEventListener("click", () => request(true));
  check.addEventListener("click", () => request());
  section.addEventListener("job-interest-submitted", event => submitted(event.detail?.applicationRef));
  addEventListener("focus", () => { if (!section.hidden) request(); });
  document.addEventListener("visibilitychange", () => { if (!section.hidden && document.visibilityState === "visible") request(); });
  submitted(section.dataset.telegramApplication);
}

export function jobBoardTelegramScript(jobId) {
  return `<script>(()=>{const __name=(value)=>value;(${mountJobBoardTelegram.toString()})(${JSON.stringify(jobId)});})();</script>`;
}
